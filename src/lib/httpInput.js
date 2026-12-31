// The target of an HTTP test, as the visitor writes it: a hostname, or a URL to split into host, path, query and port.
// protocol is what the visitor wrote (http:// or https://), null when there is no scheme.
export function parseHttpInput(raw) {
  const s = (raw || "").trim();
  if (!s) return null;

  try {
    const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s);
    const u = hasScheme ? new URL(s) : new URL(`https://${s}`);
    return {
      host: u.hostname,
      path: u.pathname || "/",
      query: u.search ? u.search.slice(1) : "",
      protocol: !hasScheme ? null : u.protocol === "http:" ? "HTTP" : u.protocol === "https:" ? "HTTPS" : null,
      port: u.port ? Number(u.port) : null,
    };
  } catch {
    return null;
  }
}

// The protocol of the test: the one chosen in the page, unless the scheme of the URL says otherwise. HTTP2 runs over TLS, so
// it goes with https://.
export function httpProtocolFor(chosen, written) {
  if (!written || (written === "HTTPS" && chosen === "HTTP2")) return chosen;
  return written;
}
