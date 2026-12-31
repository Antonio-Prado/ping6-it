import { hasSharedGlobalpingToken, sharedGlobalpingLimits } from "../_lib/globalpingToken.js";

// What the page needs to know before it asks for a token of Globalping: whether this site has one of its own, and the limit
// that goes with it. Nothing about the token itself.
export async function onRequestGet(context) {
  const { env } = context;
  const body = hasSharedGlobalpingToken(env)
    ? { sharedToken: true, hourlyPerIp: sharedGlobalpingLimits(env).hourlyPerIp }
    : { sharedToken: false };
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300" },
  });
}
