// Tests for the requests to Globalping (the token of the HTTP tests with a path or a query, the User-Agent), with Globalping and Turnstile faked. Run with: npm test
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { needsGlobalpingToken, sharedGlobalpingLimits } from "../functions/api/_lib/globalpingToken.js";
import { onRequestGet as config } from "../functions/api/globalping/config.js";
import { onRequest as create } from "../functions/api/globalping/measurements/index.js";
import { onRequest as read } from "../functions/api/globalping/measurements/[id].js";
import { onRequestPost as pair } from "../functions/api/measurements-pair.js";
import { onRequestPost as single } from "../functions/api/measurements-single.js";

const realFetch = globalThis.fetch;
const GLOBALPING = "https://api.globalping.io/v1/measurements";
const AGENT = "ping6.it (https://ping6.it)";
let created;
let reads;
let answer;

// A KV namespace in memory, as the rate limiter uses it.
function fakeKv() {
  const m = new Map();
  return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), put: async (k, v) => void m.set(k, v) };
}

beforeEach(() => {
  created = [];
  reads = [];
  answer = () => [{ id: `gp${created.length}` }, 202];
  globalThis.fetch = async (url, init = {}) => {
    const ok = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
    if (String(url).includes("turnstile")) return ok({ success: true, action: "ping6_run", hostname: "ping6.it" });
    const headers = new Headers(init.headers);
    if (init.method === "GET") {
      reads.push({ url: String(url), headers: Object.fromEntries(headers) });
      return ok({ id: "gp1", status: "finished" });
    }
    assert.equal(String(url), GLOBALPING);
    created.push({ auth: headers.get("authorization") || "", agent: headers.get("user-agent"), body: JSON.parse(init.body) });
    return ok(...answer());
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const env = (more = {}) => ({ TURNSTILE_SECRET: "s", RATE_LIMIT_KV: fakeKv(), ...more });
const request = (body, headers = {}) =>
  new Request("https://ping6.it/api/x", { method: "POST", headers: { "content-type": "application/json", "CF-Connecting-IP": "203.0.113.7", ...headers }, body: JSON.stringify(body) });
const body = (req, more = {}) => ({
  turnstileToken: "t",
  base: { type: "http", target: "example.org", limit: 3, locations: [{ magic: "Europe" }] },
  measurementOptions: { protocol: "HTTPS", request: { method: "GET", path: "/", ...req } },
  flow: "v6first",
  ...more,
});
const auths = () => created.map((c) => c.auth);

test("which measurements need a token", () => {
  const http = (path, query) => needsGlobalpingToken("http", { request: { method: "GET", path, ...(query ? { query } : {}) } });
  for (const p of ["/", "/robots.txt", "/favicon.ico", "/.well-known/", "/.well-known/security.txt", "/globalping-ping.txt", "/assets/globalping-ping.txt"]) assert.equal(http(p), false, p);
  for (const p of ["/some/page", "/robots.txt/", "/index.html", "/?a=1", "/.well-known", "/.well-known/a?b=1", "/.well-known/../admin", "/.well-known/a%20b", "/globalping-", "/a.b/globalping-x", "/globalping-x/y"]) assert.equal(http(p), true, p);
  assert.equal(http("/", "a=1"), true);
  assert.equal(http("/robots.txt", "a=1"), true);
  assert.equal(needsGlobalpingToken("ping", { packets: 3 }), false);
  assert.equal(needsGlobalpingToken("dns", { query: { type: "A" } }), false);
});

test("the page is told whether the site has a token, and nothing about it", async () => {
  assert.deepEqual(await (await config({ env: {} })).json(), { sharedToken: false });
  assert.deepEqual(await (await config({ env: { GLOBALPING_TOKEN: "secret-of-the-site" } })).json(), { sharedToken: true, hourlyPerIp: 10 });
  assert.deepEqual(sharedGlobalpingLimits({ GLOBALPING_SHARED_HOURLY_PER_IP: "3", GLOBALPING_SHARED_DAILY: "x" }), { hourlyPerIp: 3, daily: 200 });
});

test("the token of the site goes with both families of a pair, and only when it is needed", async () => {
  const e = env({ GLOBALPING_TOKEN: "site" });
  for (const flow of ["v6first", "v4first"]) {
    created = [];
    assert.equal((await pair({ request: request(body({ path: "/page" }, { flow })), env: e })).status, 200);
    assert.deepEqual(auths(), ["Bearer site", "Bearer site"]);
    assert.equal(created[1].body.locations, "gp1"); // still the same probes
  }
  created = [];
  assert.equal((await pair({ request: request(body({ path: "/" })), env: e })).status, 200);
  assert.deepEqual(auths(), ["", ""]);
  created = [];
  const ping = body({}, { base: { type: "ping", target: "example.org", limit: 3, locations: [] }, measurementOptions: { packets: 3 } });
  assert.equal((await pair({ request: request(ping), env: e })).status, 200);
  assert.deepEqual(auths(), ["", ""]);
});

test("the retry of one family carries the token too", async () => {
  const retry = (req) => body(req, { ipVersion: 4, sameProbesAs: "abc" });
  const e = env({ GLOBALPING_TOKEN: "site" });
  assert.equal((await single({ request: request(retry({ query: "a=1" })), env: e })).status, 200);
  assert.equal((await single({ request: request(retry({})), env: e })).status, 200);
  assert.equal((await single({ request: request(retry({ query: "a=1" }), { "X-Globalping-Token": "mine" }), env: e })).status, 200);
  assert.deepEqual(auths(), ["Bearer site", "", "Bearer mine"]);
});

test("the token of the site is bounded for each address, a token of the visitor is not", async () => {
  const e = env({ GLOBALPING_TOKEN: "site", GLOBALPING_SHARED_HOURLY_PER_IP: "1" });
  const page = body({ path: "/page" });
  assert.equal((await pair({ request: request(page), env: e })).status, 200);
  created = [];
  const again = await pair({ request: request(page), env: e });
  assert.equal(again.status, 429);
  assert.equal((await again.json()).error, "globalping_shared_rate_limited");
  assert.deepEqual(created, []);
  assert.equal((await pair({ request: request(page, { "X-Globalping-Token": "mine" }), env: e })).status, 200);
  assert.deepEqual(auths(), ["Bearer mine", "Bearer mine"]);
  assert.equal((await pair({ request: request(body({})), env: e })).status, 200); // the hostname alone is not counted
});

test("the token of the site is bounded for each day", async () => {
  const e = env({ GLOBALPING_TOKEN: "site", GLOBALPING_SHARED_DAILY: "1" });
  const from = (ip) => request(body({ path: "/page" }), { "CF-Connecting-IP": ip });
  assert.equal((await pair({ request: from("203.0.113.1"), env: e })).status, 200);
  const other = await pair({ request: from("203.0.113.2"), env: e });
  assert.equal(other.status, 429);
  assert.equal((await other.json()).error, "globalping_shared_budget_spent");
});

test("what cannot be a token is refused, and a refused token is not replaced by the one of the site", async () => {
  const e = env({ GLOBALPING_TOKEN: "site" });
  const odd = await pair({ request: request(body({ path: "/page" }), { "X-Globalping-Token": "two words" }), env: e });
  assert.equal(odd.status, 400);
  assert.equal((await odd.json()).error, "invalid_globalping_token");
  assert.deepEqual(created, []);
  answer = () => [{ error: { type: "unauthorized", message: "Unauthorized." } }, 401];
  const wrong = await pair({ request: request(body({ path: "/page" }), { "X-Globalping-Token": "wrong" }), env: e });
  assert.equal(wrong.status, 401);
  assert.deepEqual(auths(), ["Bearer wrong"]);
});

test("without any token the request goes as it is, and the answer of Globalping is passed on", async () => {
  answer = () => [{ error: { type: "authentication_required", message: "Authentication is required" } }, 401];
  const res = await pair({ request: request(body({ path: "/page" })), env: env() });
  assert.equal(res.status, 401);
  const data = await res.json();
  assert.deepEqual([data.error, data.details.error.type], ["globalping_failed", "authentication_required"]);
  assert.deepEqual(auths(), [""]);
});

test("every request to Globalping is signed by the site, and carries nothing of the visitor's browser", async () => {
  const visitor = { "user-agent": "Mozilla/5.0", referer: "https://ping6.it/?target=x", cookie: "a=b", "if-none-match": 'W/"1"', accept: "application/json" };
  const e = env();
  assert.equal((await pair({ request: request(body({}), visitor), env: e })).status, 200);
  assert.equal((await single({ request: request(body({}, { ipVersion: 4 }), visitor), env: e })).status, 200);
  assert.equal((await create({ request: request({ type: "ping", target: "example.org", locations: "abc" }, visitor), env: e })).status, 202);
  assert.deepEqual(created.map((c) => c.agent), [AGENT, AGENT, AGENT, AGENT]);

  const realCaches = globalThis.caches;
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  try {
    const res = await read({ request: new Request("https://ping6.it/api/globalping/measurements/gp1", { headers: { ...visitor, "CF-Connecting-IP": "203.0.113.7" } }), env: e, params: { id: "gp1" } });
    assert.equal(res.status, 200);
  } finally {
    globalThis.caches = realCaches;
  }
  assert.deepEqual(reads, [{ url: `${GLOBALPING}/gp1`, headers: { accept: "application/json", "if-none-match": 'W/"1"', "user-agent": AGENT } }]);
});
