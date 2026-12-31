import { intEnv } from "./atlasKey.js";
import { applyRateLimit } from "./rateLimit.js";

// The token of Globalping that a request runs with. Globalping asks for one, from February 22, 2027, for the HTTP
// measurements with a path or a query of their own; everything else stays open to anybody
// (https://blog.globalping.io/http-measurements-authentication/).
// The token is the one that the visitor sends (X-Globalping-Token), or the one of this site (GLOBALPING_TOKEN). The token of
// the site spends the hourly tests of its owner's account (one for each probe and family), so it goes only with the
// measurements that need it, and the requests that use it are bounded: an hour for each address, a day for everybody.

const DEFAULTS = { hourlyPerIp: 10, daily: 200 };

const OPEN_PATHS = new Set(["/", "/robots.txt", "/favicon.ico"]);
const WELL_KNOWN = /^\/\.well-known\/[A-Za-z0-9._/-]*$/;
const GLOBALPING_FILE = /^\/(?:[A-Za-z0-9_-]+\/)*globalping-[A-Za-z0-9._-]+$/;

// The characters of a bearer token (RFC 6750).
const TOKEN = /^[A-Za-z0-9._~+/-]{1,1024}=*$/;

export function sharedGlobalpingLimits(env) {
  return {
    hourlyPerIp: intEnv(env?.GLOBALPING_SHARED_HOURLY_PER_IP, DEFAULTS.hourlyPerIp, 1, 1000),
    daily: intEnv(env?.GLOBALPING_SHARED_DAILY, DEFAULTS.daily, 1, 10000),
  };
}

// Whether Globalping wants a token for this measurement (options as sanitizeMeasurementOptions returns them). What is not
// surely open counts as needing one.
export function needsGlobalpingToken(type, options) {
  if (type !== "http") return false;
  if (options?.request?.query) return true;
  const path = String(options?.request?.path || "/");
  if (OPEN_PATHS.has(path)) return false;
  if (path.includes("..")) return true;
  return !WELL_KNOWN.test(path) && !GLOBALPING_FILE.test(path);
}

export function hasSharedGlobalpingToken(env) {
  return Boolean(String(env?.GLOBALPING_TOKEN || "").trim());
}

// { token, shared, invalid }: shared is true when the token is the one of the site; invalid when the visitor sent something
// that cannot be a token (it is refused, never replaced by the token of the site).
export function resolveGlobalpingToken(request, env, type, options) {
  const own = String(request.headers.get("X-Globalping-Token") || "").trim();
  if (own) return TOKEN.test(own) ? { token: own, shared: false, invalid: false } : { token: "", shared: false, invalid: true };
  if (hasSharedGlobalpingToken(env) && needsGlobalpingToken(type, options)) {
    return { token: String(env.GLOBALPING_TOKEN).trim(), shared: true, invalid: false };
  }
  return { token: "", shared: false, invalid: false };
}

// Count one run against the limits of the token of the site. Call it once the request is known to be genuine (after
// Turnstile). Returns null when the run may go on, or { status, body, headers } to answer with.
export async function spendSharedGlobalpingBudget({ request, env }) {
  const limits = sharedGlobalpingLimits(env);

  const mine = await applyRateLimit({ request, env, scope: "gp_shared_ip", limit: limits.hourlyPerIp, windowSec: 3600 });
  if (mine.limited) {
    return {
      status: 429,
      headers: mine.headers,
      body: {
        error: "globalping_shared_rate_limited",
        message: `The Globalping token of this site allows ${limits.hourlyPerIp} HTTP tests with a path or a query an hour for each address. Try later, or use your own token.`,
        retryAfter: mine.retryAfterSec,
      },
    };
  }

  const all = await applyRateLimit({ request, env, scope: "gp_shared_day", subject: "everybody", limit: limits.daily, windowSec: 86400 });
  if (all.limited) {
    return {
      status: 429,
      headers: all.headers,
      body: {
        error: "globalping_shared_budget_spent",
        message: "The Globalping token of this site has reached its limit for today. Try tomorrow, or use your own token.",
        retryAfter: all.retryAfterSec,
      },
    };
  }

  return null;
}
