// Embedded in the generated Pages Worker as well as imported by Staging.
export function localeRedirect(request, routes, base = "/") {
  const url = new URL(request.url);
  if (!["GET", "HEAD"].includes(request.method) || !url.pathname.startsWith(base)) return null;
  let path = "/" + url.pathname.slice(base.length);
  if (!path.endsWith("/")) path += "/";
  if (!routes.includes(path)) return null;

  const supported = ["en", "uk", "ru"];
  const manual = request.headers.get("Cookie")?.split(";").map(item => item.trim())
    .find(item => /^et_lang=(uk|ru|en)$/.test(item))?.slice(8);
  const candidates = [];
  for (const item of (request.headers.get("Accept-Language") || "").split(",")) {
    const match = item.trim().match(/^([a-z]{2,8}|\*)(?:-[a-z0-9]{1,8})*(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i);
    if (!match) continue;
    const lang = match[1].toLowerCase();
    if (lang === "*" || supported.includes(lang)) candidates.push({ lang, q: Number(match[2] ?? 1) });
  }
  const explicit = new Set(candidates.map(entry => entry.lang));
  const options = candidates.sort((a, b) => b.q - a.q).filter(entry => entry.q > 0)
    .flatMap(entry => entry.lang === "*" ? supported.filter(lang => !explicit.has(lang)) : [entry.lang]);
  const lang = manual || options[0] || supported.find(value => !explicit.has(value)) || "en";
  url.pathname = base + lang + path;
  return new Response(null, { status: 302, headers: {
    Location: url.href, "Cache-Control": "private, no-store", Vary: "Cookie, Accept-Language",
  } });
}

// Staging experiments are available in all three locales, independently of the release allowlist.
export function translatedStagingPath(path) {
  return path === "/classroom/" || path === "/micro-labs/" ||
    /^\/interactive\/experiments\/(?:micro|science)\/[a-z0-9-]+\/$/.test(path);
}
