import { GLOBALPING_USER_AGENT } from "../../_lib/globalpingAgent.js";
import { tooManyRequests } from "../../_lib/rateLimit.js";

export async function onRequest(context) {
  const limited = await tooManyRequests(context, { scope: "globalping_read", limit: 3000, windowSec: 300, cacheOnly: true });
  if (limited) return limited;

  const req = context.request;
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405 });

  const id = context.params.id;
  const upstream = `https://api.globalping.io/v1/measurements/${encodeURIComponent(id)}`;

  // The request is of this site: nothing of the visitor's browser goes with it, except what the answer depends on.
  const headers = new Headers({ "user-agent": GLOBALPING_USER_AGENT });
  for (const name of ["accept", "if-none-match"]) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }

  const resp = await fetch(upstream, { method: "GET", headers });

  const outHeaders = new Headers(resp.headers);
  outHeaders.set("Cache-Control", "no-store");

  return new Response(resp.body, { status: resp.status, headers: outHeaders });
}

