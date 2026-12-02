import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { filesUnder } from "./release-policy.mjs";
import { restrictedEducationPaths } from "./education-routes.mjs";
import { canonicalSearchUrl, isSearchPage, robotsContent, searchOrigin } from "./search-policy.mjs";

export async function auditSearchArtifact(root, indexable) {
  const files = await filesUnder(root);
  const read = file => readFile(join(root, file), "utf8");
  const locations = new Set();
  for (const file of files.filter(file => file.endsWith(".html"))) {
    const path = "/" + file.replace(/index\.html$/, "");
    const isPublic = file.endsWith("/index.html") && isSearchPage(path, restrictedEducationPaths);
    const html = await read(file);
    const robots = html.match(/<meta\b[^>]*name="robots"[^>]*content="([^"]+)"/i)?.[1];
    if (!indexable || !isPublic) {
      assert.ok(robots?.includes("noindex") && robots.includes("nofollow"), file + ": missing protected robots metadata");
    } else {
      assert.ok(!robots?.includes("noindex"), file + ": production page blocked");
      locations.add(canonicalSearchUrl(path).href);
    }
    for (const match of html.matchAll(/<link\b[^>]*(?:rel="canonical"|hreflang=)[^>]*href="([^"]+)"/g)) {
      assert.equal(new URL(match[1]).origin, searchOrigin, file + ": unexpected SEO origin");
    }
  }
  assert.equal(await read("robots.txt"), robotsContent(indexable));
  const maps = files.filter(file => /^sitemap(?:-[^.]+)?\.xml$/.test(file));
  if (indexable) {
    assert.deepEqual(maps, ["sitemap-0.xml", "sitemap-index.xml"]);
    const index = await read("sitemap-index.xml");
    assert.ok(index.includes("<loc>" + searchOrigin + "/sitemap-0.xml</loc>"));
    const xml = await read("sitemap-0.xml");
    assert.deepEqual([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]).sort(), [...locations].sort());
    assert.ok(locations.size > 0, "Missing production sitemap");
  } else assert.deepEqual(maps, [], "Technical deployment exposes sitemap");
  console.log("Search artifact audit PASS: " + locations.size + " indexable canonical pages");
}
