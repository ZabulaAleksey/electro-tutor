import { describe, expect, it, vi } from "vitest";
import { educationEdgeRoutes, restrictedEducationPaths } from "./education-routes.mjs";
import { edgeWorkerSource } from "./mvp-edge-404.mjs";
import { parseHeaders, releaseHeadersAt } from "./preview-release.mjs";
import { securityHeaders } from "./release-policy.mjs";
import {
  canonicalSearchUrl, indexableBuild, isSearchPage, searchEdgePolicy, searchNoindex, searchOrigin,
} from "./search-policy.mjs";

const technicalOrigins = [
  "https://electrotutor.pages.dev", "https://branch.electrotutor.pages.dev",
  "https://electrotutor-mvp.pages.dev", "https://zabulaaleksey.github.io", "https://unknown.invalid",
];
const header = "X-Robots-Tag";

describe("ElectroTutor host allowlist", () => {
  it("qualifies only the root education build for the configured canonical origin", () => {
    expect(indexableBuild(searchOrigin, "/", true)).toBe(true);
    for (const site of ["http://electrotutor.org", ...technicalOrigins]) {
      expect(indexableBuild(site, "/", true)).toBe(false);
    }
    expect(indexableBuild(searchOrigin, "/", false)).toBe(false);
    expect(indexableBuild(searchOrigin, "/electro-tutor/", true)).toBe(false);
  });

  it("applies default noindex on every alias of the same Pages artifact", () => {
    const rules = parseHeaders(securityHeaders([], "/", { education: true, indexable: true }));
    const headers = url => releaseHeadersAt(rules, new URL(url));
    for (const path of ["/ru/", "/uk/", "/ru/topics/dc/mesh-current-method/", "/uk/interactive/beam/"]) {
      expect(headers(searchOrigin + path)[header]).toBeUndefined();
    }
    for (const path of ["/", "/sw.js", "/manifest.webmanifest", "/_astro/app.js", "/ru/technical.d.ts",
      "/uk/inner/schema.json", "/uk/interactive/fourier/", "/ru/interactive/reactive-two-port/"]) {
      expect(headers(searchOrigin + path)[header]).toBe(searchNoindex);
    }
    expect(rules.length).toBeLessThanOrEqual(100);
    for (const origin of technicalOrigins) expect(headers(origin + "/ru/")[header]).toBe(searchNoindex);
    expect(headers(searchOrigin + "/ru/account/")[header]).toBe(searchNoindex);
    expect(headers(searchOrigin + "/offline")[header]).toBe(searchNoindex);
    expect(headers(searchOrigin + "/_astro/app.js")["Cache-Control"]).toContain("immutable");
    const technical = parseHeaders(securityHeaders([], "/", { education: true }));
    expect(releaseHeadersAt(technical, new URL(searchOrigin + "/ru/"))[header]).toBe(searchNoindex);
  });

  it("emits only production canonical URLs for the local and mirrored routes", () => {
    expect(canonicalSearchUrl("/uk/topics/").href).toBe(searchOrigin + "/uk/topics/");
    expect(canonicalSearchUrl("//unknown.invalid/").origin).toBe(searchOrigin);
    expect(isSearchPage("/ru/interactive/fourier/polygon-motion/", restrictedEducationPaths)).toBe(true);
    for (const path of ["/", "/ru/interactive/fourier/", "/uk/interactive/reactive-two-port/", "/uk/interactive/transmission-line-steady/", "/uk/account/", "/api/auth/"]) {
      expect(isSearchPage(path, restrictedEducationPaths)).toBe(false);
    }
  });

  it("isolates production robots and sitemaps from technical hosts and untrusted headers", async () => {
    const headers = securityHeaders([], "/", { education: true, indexable: true });
    const source = edgeWorkerSource({ html: "<h1>404</h1>", headers, search: searchEdgePolicy("/", true) });
    const worker = (await import("data:text/javascript," + encodeURIComponent(source))).default;
    const fetch = vi.fn(async () => new Response("<urlset/>", { headers: { "Content-Type": "application/xml" } }));
    const env = { ASSETS: { fetch } };

    for (const origin of technicalOrigins) {
      const request = path => new Request(origin + path, {
        headers: { Host: "electrotutor.org", "X-Forwarded-Host": "electrotutor.org" },
      });
      const robots = await worker.fetch(request("/robots.txt"), env);
      expect(robots.headers.get(header)).toBe(searchNoindex);
      expect(await robots.text()).toBe("User-agent: *\nAllow: /\n");
      const sitemap = await worker.fetch(request("/sitemap-index.xml"), env);
      expect(sitemap.status).toBe(404);
      expect(sitemap.headers.get(header)).toBe(searchNoindex);
    }
    expect(fetch).not.toHaveBeenCalled();

    const robots = await worker.fetch(new Request(searchOrigin + "/robots.txt"), env);
    expect(robots.headers.has(header)).toBe(false);
    expect(await robots.text()).toContain("Sitemap: " + searchOrigin + "/sitemap-index.xml");
    const sitemapAlias = await worker.fetch(new Request(searchOrigin + "/sitemap.xml"), env);
    expect(sitemapAlias.status).toBe(308);
    expect(sitemapAlias.headers.get("location")).toBe(searchOrigin + "/sitemap-index.xml");
    const sitemap = await worker.fetch(new Request(searchOrigin + "/sitemap-index.xml"), env);
    expect(await sitemap.text()).toBe("<urlset/>");
    expect(fetch).toHaveBeenCalledOnce();
    const restricted = await worker.fetch(new Request(searchOrigin + "/api/?probe=1"), env);
    expect(restricted.status).toBe(404);
    expect(restricted.headers.get(header)).toBe(searchNoindex);
    expect(educationEdgeRoutes("/").include).not.toContain("/*");
    expect(educationEdgeRoutes("/").include).toContain("/sitemap-0.xml");
  });
});
