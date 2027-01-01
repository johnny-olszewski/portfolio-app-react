// Runs the production entry point against the real migrations, with Access's signing keys faked.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { before, beforeEach, test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import worker from "../src/index.ts";
import { tally } from "../src/votes.ts";

const TEAM_DOMAIN = "https://team.example.com";
const POLICY_AUD = "reunion-aud";
const ids = ["hill-country", "grand-lake", "lake-hartwell", "mt-hood", "coeur-dalene"];

let keys: CryptoKeyPair;
let otherKeys: CryptoKeyPair;
let env: any;
let sqlite: DatabaseSync; // for changing things behind the site’s back, as the admin would

before(async () => {
  keys = (await generateKeyPair("RS256")) as CryptoKeyPair;
  otherKeys = (await generateKeyPair("RS256")) as CryptoKeyPair;
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "RS256" };
  globalThis.fetch = async (input) => {
    assert.equal(String(input), `${TEAM_DOMAIN}/cdn-cgi/access/certs`);
    return Response.json({ keys: [jwk] });
  };
});

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  for (const file of ["migrations/0001_tables.sql", "migrations/0002_starting_content.sql", "members.example.sql"]) {
    sqlite.exec(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
  }
  const statement = (sql: string, args: string[] = []) => ({
    bind: (...values: string[]) => statement(sql, values),
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
  });
  env = {
    DB: { prepare: (sql: string) => statement(sql) },
    ASSETS: { fetch: async () => new Response("the page") },
    TEAM_DOMAIN,
    POLICY_AUD,
  };
});

type TokenOptions = { aud?: string; iss?: string; exp?: string; key?: CryptoKey };
const token = (email: string, { aud = POLICY_AUD, iss = TEAM_DOMAIN, exp = "1h", key }: TokenOptions = {}) =>
  new SignJWT({ email })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(iss)
    .setAudience(aud)
    .setExpirationTime(exp)
    .sign(key ?? keys.privateKey);

async function call(path: string, jwt: string | null, body?: unknown, headers: Record<string, string> = {}) {
  const response = await worker.fetch(
    new Request(`https://reunion.test${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        ...(jwt && { "Cf-Access-Jwt-Assertion": jwt }),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
  );
  const text = await response.text();
  return { status: response.status, text, json: text.startsWith("{") ? JSON.parse(text) : null };
}

test("refuses requests without a valid Access token, including static files", async () => {
  const header = { "Cf-Access-Authenticated-User-Email": "cook@example.com" };
  assert.equal((await call("/api/state", null, undefined, header)).status, 401);
  assert.equal((await call("/", null, undefined, header)).status, 401);

  const bad = {
    "wrong audience": await token("cook@example.com", { aud: "another-app" }),
    "wrong issuer": await token("cook@example.com", { iss: "https://evil.example.com" }),
    expired: await token("cook@example.com", { exp: "-1h" }),
    "wrong key": await token("cook@example.com", { key: otherKeys.privateKey }),
    garbage: "not.a.token",
  };
  for (const [name, jwt] of Object.entries(bad)) {
    assert.equal((await call("/api/state", jwt)).status, 401, name);
  }
});

test("refuses everyone while Access settings are blank", async () => {
  const jwt = await token("cook@example.com");
  env.POLICY_AUD = "";
  assert.equal((await call("/api/state", jwt)).status, 401);
});

test("refuses a valid sign-in that is not in the members table", async () => {
  const result = await call("/api/state", await token("stranger@example.com"));
  assert.equal(result.status, 403);
  assert.equal(result.json.points, undefined);
});

test("matches emails regardless of case", async () => {
  const { json } = await call("/api/state", await token("Cook@Example.com"));
  assert.equal(json.me.family, "Cook");
});

test("one vote per family, shared by every email in it", async () => {
  const first = await token("clements@example.com");
  const second = await token("clements2@example.com");
  assert.equal((await call("/api/vote", first, { ranking: ids })).status, 201);
  assert.equal((await call("/api/vote", second, { ranking: ids.toReversed() })).status, 409);

  const { json } = await call("/api/state", second);
  assert.deepEqual(json.myRanking, ids);
  assert.deepEqual(Object.values(json.points), [5, 4, 3, 2, 1]);
});

test("simultaneous votes from one family count once", async () => {
  const jwt = await token("cook@example.com");
  const results = await Promise.all([1, 2, 3].map(() => call("/api/vote", jwt, { ranking: ids })));
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409, 409]);
});

test("voting is anonymous to other families", async () => {
  await call("/api/vote", await token("cook@example.com"), { ranking: ids });
  const { json, text } = await call("/api/state", await token("mayers@example.com"));
  assert.equal(json.myRanking, null);
  assert.equal(json.points[ids[0]], 5);
  assert.equal(json.votesIn, 1);
  assert.ok(!("votedFamilies" in json) && !text.includes("voted\":"));

  const admin = await call("/api/state", await token("johnny@example.com"));
  assert.deepEqual(admin.json.votedFamilies, ["Cook"]);
});

test("rejects incomplete, duplicate or unknown rankings", async () => {
  const jwt = await token("cook@example.com");
  for (const ranking of [undefined, "x", ids.slice(1), [...ids, ids[0]], [ids[0], ...ids.slice(0, 4)], [...ids.slice(1), "mars"]]) {
    assert.equal((await call("/api/vote", jwt, { ranking })).status, 400);
  }
});

test("families share dates and notes, before or after voting", async () => {
  const cook = await token("cook@example.com");
  const late = { from: "2027-07-10", to: "2027-07-18" };
  const early = { from: "2027-06-12", to: "2027-06-12" };
  await call("/api/vote", cook, { ranking: ids });
  assert.equal((await call("/api/notes", cook, { notes: "  Need a crib  " })).status, 200);
  assert.equal((await call("/api/dates", cook, { dates: [late, early] })).status, 200);

  const seen = async () => (await call("/api/state", await token("mayers@example.com"))).json.families;
  const find = (families: any[], name: string) => families.find((family) => family.name === name);
  assert.deepEqual(find(await seen(), "Cook"), { name: "Cook", dates: [early, late], notes: "Need a crib" });
  assert.deepEqual(find(await seen(), "Mayers"), { name: "Mayers", dates: [], notes: "" });

  await call("/api/dates", cook, { dates: [] });
  assert.deepEqual(find(await seen(), "Cook"), { name: "Cook", dates: [], notes: "Need a crib" });
});

test("rejects bad dates and oversized notes", async () => {
  const jwt = await token("cook@example.com");
  const good = { from: "2027-06-01", to: "2027-06-02" };
  for (const dates of [undefined, "x", [null], [{ from: "2027-06-02", to: "2027-06-01" }], [{ from: "2027-02-30", to: "2027-03-01" }], [{ from: "", to: "" }], Array(11).fill(good)]) {
    assert.equal((await call("/api/dates", jwt, { dates })).status, 400);
  }
  assert.equal((await call("/api/notes", jwt, { notes: "x".repeat(1001) })).status, 400);
  assert.equal((await call("/api/notes", jwt, {})).status, 400);
});

const stateAs = async (email: string) => (await call("/api/state", await token(email))).json;

test("every starting place has houses that meet the requirements", async () => {
  const { options, requirements } = await stateAs("cook@example.com");
  assert.deepEqual(options.map((option: any) => option.id), ids);
  assert.ok(requirements.length > 0);
  for (const { id, listings } of options) {
    assert.ok(listings.length > 0, id);
    for (const { url, price, bedrooms, from, to } of listings) {
      assert.ok(price <= 10_000 && bedrooms >= 5, url);
      assert.equal((Date.parse(to) - Date.parse(from)) / 86_400_000, 7, url);
    }
  }
});

test("the database refuses listings that are not on Airbnb or Vrbo, and broken values", () => {
  const change = (set: string) => () => sqlite.exec(`UPDATE listings SET ${set} WHERE bedrooms = 8`);
  for (const url of ["https://www.booking.com/rooms/1", "http://www.airbnb.com/rooms/1", "https://www.airbnb.com.evil.com/rooms/1", "javascript:alert(1)"]) {
    assert.throws(change(`url = '${url}'`), /CHECK/, url);
  }
  assert.throws(change("price_from = 'July 10'"), /CHECK/);
  assert.throws(change("price = 0"), /CHECK/);
  assert.throws(() => sqlite.exec("UPDATE options SET kids = 'Pool'"), /JSON/);
  assert.throws(() => sqlite.exec("INSERT INTO members (email, family) VALUES ('a@example.com', 'Typo')"), /FOREIGN KEY/);
});

test("database changes show up without a deploy", async () => {
  sqlite.exec(`
    UPDATE options SET name = 'Hill Country' WHERE id = 'hill-country';
    DELETE FROM listings WHERE option_id = 'mt-hood';
    INSERT INTO requirements (position, text) VALUES (0, 'A big table');
    INSERT INTO families (name, position) VALUES ('Nguyen', 9);
    INSERT INTO members (email, family) VALUES ('nguyen@example.com', 'Nguyen');
  `);
  const json = await stateAs("nguyen@example.com");
  assert.equal(json.me.family, "Nguyen");
  assert.equal(json.options[0].name, "Hill Country");
  assert.deepEqual(json.options[3].listings, []);
  assert.equal(json.requirements[0], "A big table");
  assert.equal(json.families.at(-1).name, "Nguyen");

  sqlite.exec("DELETE FROM members WHERE family = 'Nguyen'");
  assert.equal((await call("/api/state", await token("nguyen@example.com"))).status, 403);
});

test("taking a place off the site keeps votes and moves later choices up", async () => {
  const cook = await token("cook@example.com");
  await call("/api/vote", cook, { ranking: ids });
  sqlite.exec("UPDATE options SET active = 0 WHERE id = 'grand-lake'");

  const left = ids.filter((id) => id !== "grand-lake");
  const json = await stateAs("cook@example.com");
  assert.deepEqual(json.myRanking, left);
  assert.deepEqual(left.map((id) => json.points[id]), [4, 3, 2, 1]);
  assert.equal((await call("/api/vote", cook, { ranking: left })).status, 409);
});

test("adding a place lets families who already voted vote again, once", async () => {
  const cook = await token("cook@example.com");
  await call("/api/vote", cook, { ranking: ids });
  sqlite.exec(`INSERT INTO options (id, position, name, stay, fly_into, drive, kids, adults)
    VALUES ('smokies', 6, 'The Smokies', 'Cabin', 'Knoxville', '1 hour', '[]', '[]')`);

  const before = await stateAs("cook@example.com");
  assert.equal(before.myRanking, null);
  assert.equal(before.votesIn, 0);

  assert.equal((await call("/api/vote", cook, { ranking: ids })).status, 400);
  const ranking = ["smokies", ...ids];
  const results = await Promise.all([1, 2].map(() => call("/api/vote", cook, { ranking })));
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  assert.equal((await stateAs("cook@example.com")).points.smokies, 6);
});

test("only an admin can reset, and the family can then vote again", async () => {
  const cook = await token("cook@example.com");
  const admin = await token("johnny@example.com");
  await call("/api/vote", cook, { ranking: ids });

  assert.equal((await call("/api/admin/reset", cook, { family: "Cook" })).status, 403);
  assert.equal((await call("/api/admin/reset", admin, { family: "Nobody" })).status, 400);
  assert.equal((await call("/api/admin/reset", admin, { family: "Cook" })).status, 200);
  assert.equal((await call("/api/vote", cook, { ranking: ids.toReversed() })).status, 201);
});

test("refuses posts that are not JSON", async () => {
  const jwt = await token("johnny@example.com");
  const result = await call("/api/admin/reset", jwt, { family: "Cook" }, { "Content-Type": "text/plain" });
  assert.equal(result.status, 415);
});

test("Borda points add up across families", () => {
  const points = tally([ids, ids, ids.toReversed()], ids);
  assert.deepEqual(ids.map((id) => points[id]), [11, 10, 9, 8, 7]);
});
