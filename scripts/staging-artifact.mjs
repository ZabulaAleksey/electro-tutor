import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { filesUnder, securityHeaders } from "./release-policy.mjs";
import { auditSearchArtifact } from "./search-artifact.mjs";
import { restrictedEducationPaths } from "./education-routes.mjs";

const root = ".staging-dist";
const files = await filesUnder(root);
assert(!files.some(file => /(?:^|\/)(?:\.env|_worker|_routes)|\.map$/.test(file)));
for (const path of restrictedEducationPaths.filter(path => /^\/(ru|uk)\//.test(path))) {
  assert(files.includes(path.slice(1) + "/index.html"), path);
}
await auditSearchArtifact(root, false);
const html = await Promise.all(files.filter(name => name.endsWith(".html"))
  .map(name => readFile(root + "/" + name, "utf8")));
assert(html.some(source => source.includes("MCP — скоро")));
await writeFile(root + "/_headers", securityHeaders(html, "/", { education: true }));
await writeFile(root + "/robots.txt", "User-agent: *\nDisallow: /\n");
console.log("Staging:", html.length, "HTML, noindex, no sitemap");
