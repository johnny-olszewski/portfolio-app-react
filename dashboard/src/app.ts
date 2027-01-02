import {
  finishWorkout,
  loadState,
  renameExercise,
  reopenWorkout,
  saveSet,
  removeSet,
  skipExercise,
} from "./workouts.ts";

export interface AppEnv {
  ASSETS: Fetcher;
  DB: D1Database;
}

/** How the app learns the signed-in email. Production and local dev supply different ones. */
export type Identity<Env> = (request: Request, env: Env) => Promise<string | null>;

type Body = Record<string, unknown>;
type Handler = (db: D1Database, id: string, body: Body) => Promise<Response>;

// Add new features here. Every write can be sent twice without harm, because the page retries after losing signal.
const routes: [method: string, path: RegExp, handler: Handler][] = [
  ["GET", /^\/api\/state$/, async (db) => Response.json(await loadState(db))],

  [
    "PUT",
    /^\/api\/sets\/([\w-]{1,64})$/,
    async (db, id, body) => {
      const { exerciseId, position, weight, reps, note, date } = body;
      if (typeof exerciseId !== "string" || !isWhole(position, 0, 100)) return fail(400, "That set has no exercise.");
      if (weight !== null && !(typeof weight === "number" && weight >= 0 && weight <= 5000))
        return fail(400, "Check the weight.");
      if (reps !== null && !isWhole(reps, 1, 1000)) return fail(400, "Reps need to be a whole number.");
      if (typeof note !== "string" || note.length > 1000) return fail(400, "Keep notes under 1,000 characters.");
      if (!isDay(date)) return fail(400, "Send today’s date.");
      return done(await saveSet(db, { id, exerciseId, position, weight, reps, note, date }));
    },
  ],
  [
    "DELETE",
    /^\/api\/sets\/([\w-]{1,64})$/,
    async (db, id) => {
      await removeSet(db, id);
      return done(true);
    },
  ],

  [
    "PUT",
    /^\/api\/exercises\/([\w-]{1,64})\/name$/,
    async (db, id, { name }) => {
      if (typeof name !== "string" || !name.trim() || name.length > 60)
        return fail(400, "Use a name up to 60 characters.");
      return done(await renameExercise(db, id, name.trim()));
    },
  ],
  [
    "PUT",
    /^\/api\/exercises\/([\w-]{1,64})\/skipped$/,
    async (db, id, { skipped }) => {
      if (typeof skipped !== "boolean") return fail(400, "Send true or false.");
      return done(await skipExercise(db, id, skipped));
    },
  ],

  [
    "POST",
    /^\/api\/workouts\/([\w-]{1,64})\/finish$/,
    async (db, id, { date }) =>
      isDay(date) ? done(await finishWorkout(db, id, "done", date)) : fail(400, "Send today’s date."),
  ],
  [
    "POST",
    /^\/api\/workouts\/([\w-]{1,64})\/skip$/,
    async (db, id) => done(await finishWorkout(db, id, "skipped", null)),
  ],
  [
    "POST",
    /^\/api\/workouts\/([\w-]{1,64})\/reopen$/,
    async (db, id) => ((await reopenWorkout(db, id)) ? done(true) : fail(409, "The next workout has already started.")),
  ],
];

const isWhole = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value); // rejects Feb 30
}

const fail = (status: number, error: string) => Response.json({ error }, { status });
const done = (found: boolean) => (found ? Response.json({ ok: true }) : fail(404, "That was changed somewhere else."));

async function respond<Env extends AppEnv>(request: Request, env: Env, identity: Identity<Env>) {
  const { pathname } = new URL(request.url);
  const isApi = pathname.startsWith("/api/");

  // Access decides who may sign in. This refuses anything that didn't come through it.
  if (!(await identity(request, env))) {
    return isApi ? fail(401, "Please sign in.") : new Response("Please sign in to see this page.", { status: 401 });
  }
  if (!isApi) return env.ASSETS.fetch(request);

  // Browsers can't send JSON across sites without permission, which blocks forged changes.
  if (request.method !== "GET" && !request.headers.get("Content-Type")?.startsWith("application/json")) {
    return fail(415, "Send JSON.");
  }
  for (const [method, path, handler] of routes) {
    const match = request.method === method && pathname.match(path);
    if (match) return handler(env.DB, match[1] ?? "", await readJson(request));
  }
  return fail(404, "Not found.");
}

async function readJson(request: Request): Promise<Body> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" ? (body as Body) : {};
}

export function createApp<Env extends AppEnv>(identity: Identity<Env>) {
  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      let response: Response;
      try {
        response = await respond(request, env, identity);
      } catch (error) {
        console.error(error);
        response = fail(500, "Something went wrong. Try again in a minute.");
      }
      response = new Response(response.body, response);
      response.headers.set(
        "Content-Security-Policy",
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      );
      response.headers.set("X-Content-Type-Options", "nosniff");
      response.headers.set("Referrer-Policy", "no-referrer");
      response.headers.set("X-Robots-Tag", "noindex");
      // Private pages: revalidate every time so nothing is shown from a stale or shared cache.
      response.headers.set("Cache-Control", "private, no-cache");
      return response;
    },
  };
}
