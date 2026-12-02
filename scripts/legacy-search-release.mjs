import assert from "node:assert/strict";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const mirror = "https://electrotutor-mvp.pages.dev";
const directives = "noindex, nofollow";
const xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
const searchFiles = {
  "_headers": "/*\n  X-Robots-Tag: " + directives + "\n",
  "robots.txt": "User-agent: *\nAllow: /\n",
  "sitemap-index.xml": xml + '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>\n',
  "sitemap-0.xml": xml + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>\n',
};

function readAttribute(tag, name) {
  return tag.match(new RegExp("\\s" + name + "\\s*=\\s*([\"'])([^>]*?)\\1", "i"))?.[2];
}

function stripSearchMetadata(head) {
  return head.replace(/<(?:link|meta)\b[^>]*>/gi, tag => {
    const rel = readAttribute(tag, "rel")?.toLowerCase();
    const name = readAttribute(tag, "name")?.toLowerCase();
    const href = readAttribute(tag, "href");
    return name === "robots" || ((href === mirror || href?.startsWith(mirror + "/")) &&
      (rel === "canonical" || (rel === "alternate" && readAttribute(tag, "hreflang")))) ? "" : tag;
  });
}

export function protectLegacyHtml(html) {
  const head = /<head\b[^>]*>[\s\S]*?<\/head>/i;
  const noindex = '<meta name="robots" content="' + directives + '">';
  if (head.test(html)) {
    return html.replace(head, content => stripSearchMetadata(content).replace(/<\/head>/i, noindex + "</head>"));
  }
  // Astro's static root redirect emits a title and metadata directly before <body>.
  const redirect = /^(<!doctype html><title>Redirecting to:[\s\S]*?)(<body\b)/i;
  assert.match(html, redirect, "Expected a generated HTML head or Astro redirect");
  return html.replace(redirect, (_, metadata, body) => stripSearchMetadata(metadata) + noindex + body);
}

async function artifactFiles(root, path = "") {
  const files = [];
  for (const entry of await readdir(join(root, path), { withFileTypes: true })) {
    const child = path ? path + "/" + entry.name : entry.name;
    assert.ok(entry.isDirectory() || entry.isFile(), child + ": unexpected file type");
    if (entry.isDirectory()) files.push(...await artifactFiles(root, child));
    else files.push(child);
  }
  return files.sort();
}

export async function protectedLegacyRelease(input, output) {
  const baseline = resolve(input);
  const candidate = resolve(output);
  const fromBaseline = relative(baseline, candidate);
  assert.ok(fromBaseline && (isAbsolute(fromBaseline) || fromBaseline.split(/[\\/]/)[0] === ".."),
    "Candidate must be separate from the baseline");

  const files = await artifactFiles(baseline);
  const pages = files.filter(path => path === "index.html" || path.endsWith("/index.html"));
  assert.equal(pages.length, 25, "Expected the exact 25-page historical build");
  for (const page of ["ru/account/index.html", "uk/account/index.html", "ru/index.html", "uk/index.html"]) {
    assert.ok(pages.includes(page), "Missing historical route: " + page);
  }
  assert.ok(!files.includes("_headers") && !files.includes("_worker.js"), "Expected the original static artifact");
  for (const name of ["ru/index.html", "uk/index.html"]) {
    const html = await readFile(join(baseline, name), "utf8");
    assert.ok(html.includes('href="' + mirror + "/"), "Expected the historical mirror build: " + name);
  }

  await mkdir(dirname(candidate), { recursive: true });
  await cp(baseline, candidate, { recursive: true, force: false, errorOnExist: true });
  for (const path of files.filter(path => path.endsWith(".html"))) {
    const content = await readFile(join(baseline, path), "utf8");
    const protectedHtml = protectLegacyHtml(content);
    assert.equal(stripSearchMetadata(protectedHtml), stripSearchMetadata(content), "Changed non-SEO HTML: " + path);
    await writeFile(join(candidate, path), protectedHtml);
  }
  for (const [path, contents] of Object.entries(searchFiles)) await writeFile(join(candidate, path), contents);

  const expected = [...new Set([...files, ...Object.keys(searchFiles)])].sort();
  assert.deepEqual(await artifactFiles(candidate), expected, "Candidate changed the historical artifact inventory");
  for (const path of files) {
    if (path.endsWith(".html") || Object.hasOwn(searchFiles, path)) continue;
    assert.deepEqual(await readFile(join(candidate, path)), await readFile(join(baseline, path)), "Changed asset: " + path);
  }
  console.log("Legacy SEO artifact PASS: " + pages.length + " page routes and " + files.length + " baseline files preserved.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [input, output] = process.argv.slice(2);
  assert.ok(input && output, "Usage: pnpm release:legacy-seo <baseline directory> <new candidate directory>");
  await protectedLegacyRelease(input, output);
}
