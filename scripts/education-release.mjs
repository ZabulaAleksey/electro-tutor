import accepted from "./accepted-routes.json" with { type: "json" };
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { edgeWorkerSource } from "./mvp-edge-404.mjs";
import { educationEdgeRoutes, restrictedEducationPaths } from "./education-routes.mjs";
import { assertPublicText, filesUnder, securityHeaders } from "./release-policy.mjs";
import { normalizeBasePath, normalizeSiteOrigin } from "./site-contract.mjs";
import { auditSearchArtifact } from "./search-artifact.mjs";
import { indexableBuild, searchEdgePolicy } from "./search-policy.mjs";

const marker = "education-build.json";
const matchRestrictedFile = file => restrictedEducationPaths.some(route => {
  const path = route.slice(1);
  return file === path || file === `${path}.html` || file.startsWith(`${path}/`);
});

function publicationHeaders(html, base, indexable) {
  return securityHeaders(html, base, { education: true, indexable });
}

export function educationReleaseIntegration(base, indexable) {
  return {
    name: "electrotutor-education-release",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        const root = fileURLToPath(dir);
        const files = await filesUnder(root);
        const html = await Promise.all(files.filter(file => file.endsWith(".html")).map(file => readFile(join(root, file), "utf8")));
        const headers = publicationHeaders(html, base, indexable);
        const notFound = await readFile(join(root, "404.html"), "utf8");
        const workerPath = join(root, "sw.js");
        const worker = await readFile(workerPath, "utf8");
        const restricted = restrictedEducationPaths.map(route => `withBase(${JSON.stringify(route)})`).join(", ");
        const restrictedDeclaration = '["api", "auth", "checkout", "payments"].map(withBase)';
        assert.ok(worker.includes(restrictedDeclaration), "Service worker route guard missing");
        assert.ok(worker.includes('v2`'), "Service worker release version marker missing");
        await Promise.all([
          writeFile(join(root, "_headers"), headers),
          writeFile(join(root, "_worker.js"), edgeWorkerSource({ html: notFound, headers, search: searchEdgePolicy(base, indexable), locale: { base, paths: accepted.paired } })),
          writeFile(join(root, "_routes.json"), JSON.stringify(educationEdgeRoutes(base), null, 2) + "\n"),
          writeFile(workerPath, worker.replace('v2`', 'education-v3`').replace(restrictedDeclaration, `[${restricted}]`)),
          writeFile(join(root, marker), JSON.stringify({ profile: "education" }) + "\n"),
        ]);
      },
    },
  };
}

export function verifyAcceptedRoutes(files) {
  const routes = files.filter(file => file.endsWith(".html")).sort();
  const expected = ["index.html", "offline.html", "404.html",
    ...accepted.paired.flatMap(path => ["ru", "uk", "en"].map(lang => lang + path + "index.html")),
    ...accepted.ruOnly.map(path => "ru" + path + "index.html")];
  assert.deepEqual(routes, expected.sort(), "Unreviewed or missing Production route");
}

export async function auditEducationRelease(root, base = "/", indexable = false) {
  const files = await filesUnder(root);
  verifyAcceptedRoutes(files);
  const html = [];
  for (const file of files) {
    assert.ok(!matchRestrictedFile(file), `Restricted route emitted: ${file}`);
    if (file.endsWith(".map")) assert.fail(`Source map emitted: ${file}`);
    if (!/\.(?:html|js|mjs|json|css|webmanifest|svg|txt|xml)$/.test(file)) continue;
    const source = await readFile(join(root, file), "utf8");
    assertPublicText(source, file);
    if (file.endsWith(".html")) {
      assert.doesNotMatch(source, /MCP — (скоро|незабаром)|10A_lecture10_notes\.pdf|в разработке|у розробці/i, file);
      html.push(source);
    }
  }
  for (const locale of ["ru", "uk", "en"]) {
    for (const page of ["", "board/", "interactive/star-neutral/", "interactive/circular-diagram/", "interactive/", "help/", "contacts/", "privacy/"]) {
      assert.ok(files.includes(`${locale}/${page}index.html`), `Missing public page ${locale}/${page}`);
    }
  }
  const read = name => readFile(join(root, name), "utf8");
  const [headers, notFound, worker, routes, serviceWorker] = await Promise.all(
    ["_headers", "404.html", "_worker.js", "_routes.json", "sw.js"].map(read),
  );
  assert.equal(headers, publicationHeaders(html, base, indexable));
  assert.match(notFound, /name="robots" content="noindex, nofollow"/);
  assert.equal(worker, edgeWorkerSource({ html: notFound, headers, search: searchEdgePolicy(base, indexable), locale: { base, paths: accepted.paired } }));
  assert.deepEqual(JSON.parse(routes), educationEdgeRoutes(base));
  assert.match(serviceWorker, /education-v3/);
  for (const route of restrictedEducationPaths) assert.ok(serviceWorker.includes(`withBase("${route}")`), `Service worker missing guard: ${route}`);
  await auditSearchArtifact(root, indexable);
  console.log(`Education release audit passed: ${html.length} HTML, ${restrictedEducationPaths.length} restricted paths, CSP and offline guards.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const base = normalizeBasePath(process.env.BASE_PATH);
  const site = normalizeSiteOrigin(process.env.SITE_URL || "https://electrotutor.example");
  await auditEducationRelease(resolve(process.env.BUILD_OUTPUT_DIR || "dist"), base, indexableBuild(site, base, true));
}
