// Other scripts on the domain can set cookies this Worker never encoded; a stray
// "%" in one of them must not take the auth routes down, so it is kept as written.
export function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// Reading the Cookie header and writing Set-Cookie lines for the session cookies.
export function parseCookies(header) {
  const cookies = {};
  for (const part of (header ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (name && !(name in cookies)) cookies[name] = decode(part.slice(index + 1).trim());
  }
  return cookies;
}

// HttpOnly keeps the tokens away from page scripts, and is left off only what those
// scripts are meant to read; Secure and SameSite=Lax keep cookies off plain HTTP and
// off cross-site POSTs. Browsers treat localhost as secure, so local development works
// over http too.
export function serializeCookie(name, value, { maxAge, path = "/", httpOnly = true } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, "Secure", "SameSite=Lax"];
  if (httpOnly) parts.push("HttpOnly");
  if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
  return parts.join("; ");
}

export function clearCookie(name, { path = "/" } = {}) {
  return serializeCookie(name, "", { maxAge: 0, path });
}
