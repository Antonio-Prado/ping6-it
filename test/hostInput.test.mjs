// Tests for the hostname taken from what a visitor writes in Target. Run with: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

import { sanitizeLocations, sanitizeTarget } from "../functions/api/_lib/guardrails.js";
import { hostnameFromInput, isIncompleteHostname } from "../src/lib/hostInput.js";

test("an address of the web, a port, a slash or a final dot leave the hostname, which the server accepts", () => {
  for (const s of ["example.com", " example.com ", "https://example.com", "https://example.com/a/page?b=1#c", "HTTP://example.com:8080/", "https://me:pw@example.com/", "example.com/", "example.com/a@b", "example.com?x=1", "example.com:443", "example.com:443/a", "example.com.", "https://example.com./"]) {
    assert.equal(hostnameFromInput(s), "example.com", s);
  }
  assert.equal(sanitizeTarget({ target: hostnameFromInput("https://example.com/a/page") }).ok, true);
  assert.equal(hostnameFromInput("https://münchen.de/"), "münchen.de");
  assert.equal(hostnameFromInput("a_b.example.com"), "a_b.example.com");
});

test("an IP address comes out as such, for the check that refuses it", () => {
  assert.equal(hostnameFromInput("https://192.0.2.1:8443/x"), "192.0.2.1");
  assert.equal(hostnameFromInput("https://[2001:db8::1]:8443/x"), "2001:db8::1");
  assert.equal(hostnameFromInput("[2001:db8::1]"), "2001:db8::1");
  assert.equal(hostnameFromInput("2001:db8::1"), "2001:db8::1");
});

test("what is not surely a hostname with something around it is left as it is", () => {
  for (const s of ["", "me@example.com", "two words", "google/", "https:/example.com", "."]) assert.equal(hostnameFromInput(s), s, s);
  assert.equal(hostnameFromInput("https:///a"), "");
});

test("DNS names: the final dot and the classless reverse zones stay, a URL gives its hostname", () => {
  const dns = (s) => hostnameFromInput(s, { dns: true });
  for (const s of ["example.com.", ".", "com", "_dmarc.example.com", "0/25.2.0.192.in-addr.arpa", "2001:db8::1"]) assert.equal(dns(s), s, s);
  assert.equal(dns("https://example.com/a"), "example.com");
});

test("a word alone is not a hostname, except in the DNS", () => {
  assert.equal(isIncompleteHostname("google"), true);
  assert.equal(isIncompleteHostname("google.com"), false);
  assert.equal(isIncompleteHostname("2001:db8::1"), false);
  assert.equal(isIncompleteHostname("com", { dns: true }), false);
});

test("the locations carry only what Globalping knows", () => {
  assert.deepEqual(sanitizeLocations([{ magic: "Europe", asn: 3320, isp: "Telecom" }]), [{ magic: "Europe", asn: 3320 }]);
});
