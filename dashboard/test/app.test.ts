// Runs the production entry point against the real migrations, with Access's signing keys faked.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { before, beforeEach, test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { nextWeight } from "../public/plan.js";
import worker from "../src/index.ts";

const TEAM_DOMAIN = "https://team.example.com";
const POLICY_AUD = "dashboard-aud";
const TODAY = "2027-01-02";

let keys: CryptoKeyPair;
let otherKeys: CryptoKeyPair;
let jwt: string;
let env: any;
let sqlite: DatabaseSync; // for changing things behind the app's back, as Claude would

before(async () => {
  keys = (await generateKeyPair("RS256")) as CryptoKeyPair;
  otherKeys = (await generateKeyPair("RS256")) as CryptoKeyPair;
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "RS256" };
  globalThis.fetch = async (input) => {
    assert.equal(String(input), `${TEAM_DOMAIN}/cdn-cgi/access/certs`);
    return Response.json({ keys: [jwk] });
  };
  jwt = await token();
});

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of ["migrations/0001_tables.sql", "example.sql"]) {
    sqlite.exec(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
  }
  const statement = (sql: string, args: any[] = []): any => ({
    bind: (...values: any[]) => statement(sql, values),
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
    now: () =>
      /^\s*SELECT/.test(sql)
        ? { results: sqlite.prepare(sql).all(...args) }
        : { results: [], meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } },
  });
  env = {
    DB: {
      prepare: (sql: string) => statement(sql),
      // All or nothing, like D1.
      batch: async (statements: any[]) => {
        sqlite.exec("BEGIN");
        try {
          const results = statements.map((each) => each.now());
          sqlite.exec("COMMIT");
          return results;
        } catch (error) {
          sqlite.exec("ROLLBACK");
          throw error;
        }
      },
    },
    ASSETS: { fetch: async () => new Response("the page") },
    TEAM_DOMAIN,
    POLICY_AUD,
  };
});

type TokenOptions = { aud?: string; iss?: string; exp?: string; key?: CryptoKey };
const token = ({ aud = POLICY_AUD, iss = TEAM_DOMAIN, exp = "1h", key }: TokenOptions = {}) =>
  new SignJWT({ email: "me@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(iss)
    .setAudience(aud)
    .setExpirationTime(exp)
    .sign(key ?? keys.privateKey);

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await worker.fetch(
    new Request(`https://dashboard.test${path}`, {
      method,
      headers: { "Cf-Access-Jwt-Assertion": jwt, "Content-Type": "application/json", ...headers },
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
  );
  const text = await response.text();
  return {
    status: response.status,
    text,
    json: text.startsWith("{") ? JSON.parse(text) : null,
    headers: response.headers,
  };
}
const state = async () => (await call("GET", "/api/state")).json;
const put = (move: any, index: number, change: object = {}) =>
  call("PUT", `/api/sets/${move.sets[index].id}`, {
    exerciseId: move.id,
    position: index,
    weight: 50,
    reps: 8,
    note: "",
    date: TODAY,
    ...change,
  });
const names = (workout: any) =>
  workout.blocks.map((block: any) => block.moves.map((move: any) => move.name).join(" + "));

test("only a valid Access token gets in", async () => {
  const bad = [
    "",
    "nonsense",
    await token({ aud: "another-app" }),
    await token({ iss: "https://evil.example.com" }),
    await token({ exp: "-1h" }),
    await token({ key: otherKeys.privateKey }),
  ];
  for (const value of bad) {
    for (const path of ["/", "/api/state"]) {
      const headers = { "Cf-Access-Jwt-Assertion": value, "Cf-Access-Authenticated-User-Email": "me@example.com" };
      assert.equal((await call("GET", path, undefined, headers)).status, 401);
    }
  }
  assert.equal((await call("GET", "/")).text, "the page");
  env.POLICY_AUD = "";
  assert.equal((await call("GET", "/")).status, 401);
});

test("writes that aren't JSON are refused", async () => {
  const { now } = await state();
  const path = `/api/workouts/${now.id}/skip`;
  assert.equal((await call("POST", path, undefined, { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await state()).now.id, now.id);
});

test("the first workout is copied from the routine, once", async () => {
  const { now, log } = await state();
  assert.equal(now.name, "Lower");
  assert.deepEqual(names(now), ["Goblet squat", "Chest press machine", "Barbell curl + Rope pushdown"]);
  assert.deepEqual(
    now.blocks[0].moves[0].sets.map(({ w, r }: any) => [w, r]),
    [
      [null, null],
      [null, null],
      [null, null],
    ],
  );
  assert.deepEqual(log, []);
  assert.equal((await state()).now.id, now.id);
});

test("sets are saved, cleared and added, and sending one twice is harmless", async () => {
  const move = (await state()).now.blocks[0].moves[0];
  await put(move, 0, { weight: 52.5, note: "easy" });
  assert.equal((await put(move, 0, { weight: 52.5, note: "easy" })).status, 200);
  const extra = { id: move.id, sets: [...move.sets, { id: "from-the-phone" }] };
  await put(extra, 3);
  let { now } = await state();
  assert.equal(now.date, TODAY);
  assert.equal(now.blocks[0].moves[0].sets.length, 4);
  assert.deepEqual(now.blocks[0].moves[0].sets[0], { id: move.sets[0].id, w: 52.5, r: 8, note: "easy" });

  await call("DELETE", "/api/sets/from-the-phone");
  await put(move, 0, { reps: null });
  ({ now } = await state());
  assert.equal(now.date, null, "nothing is logged any more");
  assert.equal(now.blocks[0].moves[0].sets.length, 3);
});

test("bad values are refused", async () => {
  const move = (await state()).now.blocks[0].moves[0];
  for (const change of [
    { weight: -1 },
    { weight: "50" },
    { weight: undefined },
    { reps: 0 },
    { reps: 2.5 },
    { note: "x".repeat(1001) },
    { date: "2027-02-30" },
    { position: -1 },
    { exerciseId: 5 },
  ]) {
    assert.equal((await put(move, 0, change)).status, 400, JSON.stringify(change));
  }
  assert.equal((await put(move, 0, { exerciseId: "gone" })).status, 404);
  assert.equal((await call("PUT", `/api/exercises/${move.id}/name`, { name: "  " })).status, 400);
});

test("a renamed exercise keeps what was typed and is linked when it matches", async () => {
  const move = (await state()).now.blocks[0].moves[0];
  const rename = async (name: string) => {
    await call("PUT", `/api/exercises/${move.id}/name`, { name });
    return (await state()).now.blocks[0].moves[0];
  };
  let changed = await rename("cable-row");
  assert.deepEqual([changed.name, changed.exerciseId, changed.planned], ["cable-row", "row", "Goblet squat"]);
  changed = await rename("Belt squat");
  assert.deepEqual([changed.name, changed.exerciseId], ["Belt squat", null]);
  assert.equal(
    sqlite.prepare("SELECT count(*) AS n FROM routine WHERE exercise_id = 'squat'").get()!.n,
    1,
    "the routine is untouched",
  );
});

test("finishing writes the next workout with weights from the log", async () => {
  const first = (await state()).now;
  const press = first.blocks[1].moves[0];
  for (const index of [0, 1]) await put(press, index, { weight: 45, reps: 12 });
  const finish = () => call("POST", `/api/workouts/${first.id}/finish`, { date: "2027-01-03" });
  assert.equal((await finish()).status, 200);
  assert.equal((await finish()).status, 200);

  const { now, log } = await state();
  assert.equal(now.name, "Upper");
  assert.equal(log.length, 1);
  assert.equal(log[0].date, TODAY, "it belongs to the day it was started");
  assert.equal(log[0].blocks[0].moves[0].sets.length, 3, "sets left blank are kept");
  assert.deepEqual(
    now.blocks[0].moves[0].sets.map(({ w }: any) => w),
    [45, 45, 45],
  );
});

test("the routine starts over after the last day, and skipped workouts don't show", async () => {
  for (const expected of ["Lower", "Upper", "Lower"]) {
    const { now, log } = await state();
    assert.equal(now.name, expected);
    assert.equal(log.length, 0);
    await call("POST", `/api/workouts/${now.id}/skip`);
  }
});

test("finishing can be undone until the next workout is started", async () => {
  const first = (await state()).now;
  await put(first.blocks[0].moves[0], 0);
  await call("POST", `/api/workouts/${first.id}/finish`, { date: TODAY });
  const reopen = () => call("POST", `/api/workouts/${first.id}/reopen`);
  assert.equal((await reopen()).status, 200);
  assert.equal((await reopen()).status, 200);
  const { now, log } = await state();
  assert.deepEqual([now.id, now.blocks[0].moves[0].sets[0].r, log.length], [first.id, 8, 0]);

  await call("POST", `/api/workouts/${first.id}/finish`, { date: TODAY });
  await put((await state()).now.blocks[0].moves[0], 0);
  assert.equal((await reopen()).status, 409);
  assert.equal((await state()).now.name, "Upper");
});

test("every change is stamped, including ones made by hand", async () => {
  const { now } = await state();
  const old = "2020-01-01T00:00:00.000Z";
  sqlite.prepare("UPDATE workout_exercises SET updated_at = ?").run(old);
  sqlite.prepare("UPDATE routine SET updated_at = ?").run(old);
  await call("PUT", `/api/exercises/${now.blocks[0].moves[0].id}/skipped`, { skipped: true });
  sqlite.exec("UPDATE routine SET sets = 4, updated_by = 'claude' WHERE exercise_id = 'squat'");
  const changed = (table: string) =>
    sqlite
      .prepare(`SELECT updated_by FROM ${table} WHERE updated_at > ?`)
      .all(old)
      .map((row) => row.updated_by);
  assert.deepEqual(changed("workout_exercises"), ["app"]);
  assert.deepEqual(changed("routine"), ["claude"]);
  assert.equal((await state()).now.blocks[0].skip, true);
});

test("the prescribed weight", () => {
  const exercises = [{ id: "row", name: "Cable row", equipment: "stack" }];
  const move = { name: "Cable row", exerciseId: "row", n: 2, lo: 10, hi: 12 };
  const weightAfter = (sets: number[][]) =>
    nextWeight(
      move,
      [{ blocks: [{ skip: false, moves: [{ ...move, sets: sets.map(([w, r]) => ({ w, r, note: "" })) }] }] }],
      exercises,
    );
  assert.equal(nextWeight(move, [], exercises), null);
  assert.equal(
    weightAfter([
      [100, 12],
      [100, 12],
    ]),
    110,
    "every set hit the top",
  );
  assert.equal(
    weightAfter([
      [100, 12],
      [100, 11],
    ]),
    100,
  );
  assert.equal(
    weightAfter([
      [110, 8],
      [100, 11],
    ]),
    100,
    "the heavier one fell out of range",
  );
  assert.equal(weightAfter([[100, 12]]), 100, "a set was missing");
  assert.equal(
    weightAfter([
      [0, 12],
      [0, 12],
    ]),
    0,
    "bodyweight stays bodyweight",
  );
});
