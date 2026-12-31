// The hostname to measure, from what a visitor writes or pastes in Target: https://example.com/page, example.com:443 and
// example.com. are all example.com. What is not surely one of these is left as it is, for the checks that follow.
// A DNS name keeps its final dot, which is part of how names are written there.
export function hostnameFromInput(raw, { dns = false } = {}) {
  const s = String(raw || "").trim();
  const url = /^[a-z][a-z0-9+.-]*:\/\/([^/?#\\]*)/i.exec(s);
  // Without a scheme, a slash ends the hostname only after a dot: 0/25.2.0.192.in-addr.arpa is a DNS name.
  const withPath = /^([^/?#\\@\s]+\.[^/?#\\@\s]*)[/?#\\]/.exec(s);
  let host = url ? url[1].slice(url[1].lastIndexOf("@") + 1) : withPath ? withPath[1] : s;

  const bracketed = /^\[([^\]]*)\](?::\d*)?$/.exec(host);
  if (bracketed) return bracketed[1];
  const withPort = /^([^:]+):\d*$/.exec(host);
  if (withPort) host = withPort[1];
  return dns ? host : host.replace(/(.)\.$/, "$1");
}

// A word alone (google) is not a hostname that the probes can measure. In the DNS it is: com, for its name servers.
export function isIncompleteHostname(host, { dns = false } = {}) {
  return !dns && !host.includes(".") && !host.includes(":");
}
