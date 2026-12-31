// Tests for the protocol of the HTTP tests, in the page and in the server functions. Run with: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

import { sanitizeMeasurementOptions } from "../functions/api/_lib/guardrails.js";
import { httpProtocolFor, parseHttpInput } from "../src/lib/httpInput.js";

test("a target is split, and the protocol is only what the visitor wrote", () => {
  assert.deepEqual(parseHttpInput("example.org"), { host: "example.org", path: "/", query: "", protocol: null, port: null });
  assert.deepEqual(parseHttpInput("example.org:8080/a?b=1"), { host: "example.org", path: "/a", query: "b=1", protocol: null, port: 8080 });
  assert.equal(parseHttpInput("http://example.org/").protocol, "HTTP");
  assert.equal(parseHttpInput("https://example.org/").protocol, "HTTPS");
  assert.equal(parseHttpInput("ftp://example.org/").protocol, null);
  assert.equal(parseHttpInput("  "), null);
});

test("the protocol chosen in the page stands, unless the scheme of the URL says otherwise", () => {
  const run = (chosen, target) => httpProtocolFor(chosen, parseHttpInput(target).protocol);
  for (const p of ["HTTP", "HTTPS", "HTTP2"]) assert.equal(run(p, "example.org"), p);
  assert.equal(run("HTTP2", "https://example.org/"), "HTTP2");
  assert.equal(run("HTTP", "https://example.org/"), "HTTPS");
  assert.equal(run("HTTPS", "http://example.org/"), "HTTP");
  assert.equal(run("HTTP2", "http://example.org/"), "HTTP");
});

test("the server passes on the three protocols of Globalping, and HTTPS for anything else", () => {
  const protocol = (p) => sanitizeMeasurementOptions("http", { protocol: p, request: { method: "GET", path: "/" } }, { backend: "globalping" }).value.protocol;
  for (const p of ["HTTP", "HTTPS", "HTTP2"]) assert.equal(protocol(p), p);
  assert.equal(protocol("http2"), "HTTP2");
  assert.equal(protocol("SPDY"), "HTTPS");
});
