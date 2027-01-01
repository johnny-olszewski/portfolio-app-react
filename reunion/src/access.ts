import { createRemoteJWKSet, jwtVerify } from "jose";

export interface AccessEnv {
  TEAM_DOMAIN: string; // https://<team>.cloudflareaccess.com
  POLICY_AUD: string; // the Access application's AUD tag
}

// Kept between requests so the signing keys are not fetched every time.
let cached: { teamDomain: string; keys: ReturnType<typeof createRemoteJWKSet> } | undefined;

function signingKeys(teamDomain: string) {
  if (cached?.teamDomain !== teamDomain) {
    const url = new URL("/cdn-cgi/access/certs", teamDomain);
    cached = { teamDomain, keys: createRemoteJWKSet(url) };
  }
  return cached.keys;
}

/**
 * The signed-in email, taken only from a verified Cloudflare Access token.
 * The plain Cf-Access-Authenticated-User-Email header is never read, since anyone can set it.
 */
export async function accessEmail(request: Request, env: AccessEnv): Promise<string | null> {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || !env.TEAM_DOMAIN || !env.POLICY_AUD) return null;

  try {
    const { payload } = await jwtVerify(token, signingKeys(env.TEAM_DOMAIN), {
      issuer: env.TEAM_DOMAIN,
      audience: env.POLICY_AUD,
      algorithms: ["RS256"],
      requiredClaims: ["exp"],
    });
    return typeof payload.email === "string" && payload.email ? payload.email : null;
  } catch (error) {
    console.warn("Rejected Access token:", error instanceof Error ? error.message : error);
    return null;
  }
}
