import { publicPath } from "./public-mvp-contract.mjs";

export const searchOrigin = "https://electrotutor.org";
export const searchNoindex = "noindex, nofollow";
const sitemap = "/sitemap-index.xml";
export const searchMetadataPaths = ["/robots.txt", "/sitemap.xml", sitemap, "/sitemap-0.xml"];

export function indexableBuild(site, base, education) {
  return education && site === searchOrigin && base === "/";
}

export function canonicalSearchUrl(path) {
  const canonical = new URL(searchOrigin);
  canonical.pathname = path;
  return canonical;
}

export const searchRedirectTargets = new Map([
  ["/interactive/fourier/", "/interactive/fourier/polygon-motion/"],
  ["/interactive/reactive-two-port/", "/interactive/reactive-two-port-graph/experiment/"],
  ["/interactive/reactive-two-port-graph/", "/interactive/reactive-two-port-graph/experiment/"],
  ["/interactive/transmission-line-steady/", "/interactive/transmission-line-steady/experiment/"],
]);

export function isSearchPage(path, restrictedPaths = []) {
  return /^\/(?:ru|uk|en)\//.test(path)
    && !searchRedirectTargets.has(path.slice(3))
    && !restrictedPaths.some(route => path === route || path.startsWith(route + "/"));
}

export function robotsContent(indexable, origin = searchOrigin) {
  const lines = ["User-agent: *", "Allow: /"];
  if (indexable) lines.push("Disallow: /api/", "Disallow: /auth/", "Sitemap: " + origin + "/sitemap-index.xml");
  return lines.join("\n") + "\n";
}

// This function is embedded in the bounded Pages Worker with explicit configuration.
export function searchMetadataResponse(request, assets, policy) {
  const url = new URL(request.url);
  const route = policy.paths[url.pathname];
  if (!route) return null;
  const indexable = policy.indexable && url.origin === policy.origin;
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (!indexable) headers.set("X-Robots-Tag", policy.noindex);
  if (request.method !== "GET" && request.method !== "HEAD") {
    headers.set("Allow", "GET, HEAD");
    return new Response(null, { status: 405, headers });
  }
  if (route === "/robots.txt") {
    headers.set("Content-Type", "text/plain; charset=utf-8");
    return new Response(request.method === "HEAD" ? null : policy.robots[indexable ? "production" : "technical"], { headers });
  }
  if (!indexable) return new Response(null, { status: 404, headers });
  if (route === "/sitemap.xml") return Response.redirect(policy.origin + "/sitemap-index.xml", 308);
  return assets.fetch(request);
}

export function searchEdgePolicy(base, indexable) {
  return {
    origin: searchOrigin,
    noindex: searchNoindex,
    indexable,
    robots: { production: robotsContent(true), technical: robotsContent(false) },
    paths: Object.fromEntries(searchMetadataPaths.map(path => [publicPath(path, base), path])),
  };
}
