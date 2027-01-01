import { loadOptions, loadRequirements } from "./content.ts";
import { loadInfo, parseDates, parseNotes, saveInfo } from "./info.ts";
import { findMember, type Member } from "./members.ts";
import { castVote, isValidRanking, loadVotes, resetVote, tally } from "./votes.ts";

export interface AppEnv {
  ASSETS: Fetcher;
  DB: D1Database;
}

/** How the app learns the signed-in email. Production and local dev supply different ones. */
export type Identity<Env> = (request: Request, env: Env) => Promise<string | null>;

type Handler = (context: { request: Request; env: AppEnv; member: Member }) => Promise<Response>;

const NO_FAMILY = "Your email isn\u2019t linked to a family.";

// Add new features here, one "METHOD /path" per action.
const routes: Record<string, Handler> = {
  "GET /api/state": async ({ env, member }) => Response.json(await stateFor(env, member)),

  "POST /api/vote": async ({ request, env, member }) => {
    if (!member.family) return fail(403, NO_FAMILY);
    const { ranking } = await readJson(request);
    const optionIds = (await loadOptions(env.DB)).map((option) => option.id);
    if (!isValidRanking(ranking, optionIds)) return fail(400, "Rank every place once. If the places just changed, start over.");
    if (!(await castVote(env.DB, member.family, ranking, member.email))) {
      return fail(409, `The ${member.family} family has already voted.`);
    }
    return Response.json(await stateFor(env, member), { status: 201 });
  },

  "POST /api/dates": async ({ request, env, member }) => {
    if (!member.family) return fail(403, NO_FAMILY);
    const dates = parseDates((await readJson(request)).dates);
    if (!dates) return fail(400, "Each set of dates needs a start, and an end on or after it. You can add up to 10.");
    await saveInfo(env.DB, member.family, "dates", JSON.stringify(dates), member.email);
    return Response.json(await stateFor(env, member));
  },

  "POST /api/notes": async ({ request, env, member }) => {
    if (!member.family) return fail(403, NO_FAMILY);
    const notes = parseNotes((await readJson(request)).notes);
    if (notes === null) return fail(400, "Keep notes under 1,000 characters.");
    await saveInfo(env.DB, member.family, "notes", notes, member.email);
    return Response.json(await stateFor(env, member));
  },

  "POST /api/admin/reset": async ({ request, env, member }) => {
    if (!member.isAdmin) return fail(403, "Only an admin can reset a vote.");
    const { family } = await readJson(request);
    const families = await loadInfo(env.DB);
    if (typeof family !== "string" || !families.some(({ name }) => name === family)) return fail(400, "Unknown family.");
    await resetVote(env.DB, family);
    return Response.json(await stateFor(env, member));
  },
};

/**
 * Everything the page needs. Voting is anonymous: everyone gets the totals and how many families have
 * voted. Only admins are told which ones, because they need it to reset a vote.
 */
async function stateFor(env: AppEnv, member: Member) {
  const [options, requirements, families] = await Promise.all([
    loadOptions(env.DB),
    loadRequirements(env.DB),
    loadInfo(env.DB),
  ]);
  const optionIds = options.map((option) => option.id);
  const votes = await loadVotes(env.DB, optionIds);
  return {
    me: member,
    options,
    requirements,
    families,
    votesIn: votes.size,
    ...(member.isAdmin && { votedFamilies: [...votes.keys()] }),
    points: tally([...votes.values()], optionIds),
    myRanking: (member.family && votes.get(member.family)) ?? null,
  };
}

const fail = (status: number, error: string) => Response.json({ error }, { status });

function deniedPage(status: number, message: string) {
  const text = message.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Family reunion vote</title>
<body><h1>This page is for family</h1><p>${text}</p></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
}

async function respond<Env extends AppEnv>(request: Request, env: Env, identity: Identity<Env>) {
  const { pathname } = new URL(request.url);
  const isApi = pathname.startsWith("/api/");

  const email = await identity(request, env);
  const member = email && (await findMember(env.DB, email));
  if (!member) {
    const status = email ? 403 : 401;
    const message = email
      ? `${email} isn\u2019t on the family list yet. Ask Johnny to add it.`
      : "Please sign in to see this page.";
    return isApi ? fail(status, message) : deniedPage(status, message);
  }

  if (!isApi) return env.ASSETS.fetch(request);

  const handler = routes[`${request.method} ${pathname}`];
  if (!handler) return fail(404, "Not found.");
  // Browsers can't send JSON across sites without permission, which blocks forged votes.
  if (request.method !== "GET" && !request.headers.get("Content-Type")?.startsWith("application/json")) {
    return fail(415, "Send JSON.");
  }
  return handler({ request, env, member });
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
