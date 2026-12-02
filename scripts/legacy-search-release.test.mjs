import { expect, test } from "vitest";
import { protectLegacyHtml } from "./legacy-search-release.mjs";

test("legacy noindex removes technical search links without changing functionality", () => {
  const page = '<!doctype html><html lang="uk"><head>'
    + '<meta name="description" content="Historical route"><meta name="robots" content="index">'
    + '<link rel="canonical" href="https://electrotutor-mvp.pages.dev/uk/account/">'
    + '<link href="https://electrotutor-mvp.pages.dev/ru/account/" hreflang="ru" rel="alternate">'
    + '<link rel="manifest" href="/manifest.webmanifest">'
    + '</head><body><a href="/ru/account/">RU</a><script src="/_astro/page.js"></script></body></html>';
  const result = protectLegacyHtml(page);
  expect(result).toContain('<meta name="robots" content="noindex, nofollow">');
  expect(result).not.toContain('electrotutor-mvp.pages.dev');
  expect(result).not.toContain('content="index"');
  expect(result).toContain('<meta name="description" content="Historical route">');
  expect(result).toContain('<link rel="manifest" href="/manifest.webmanifest">');
  expect(result.split("</head>")[1]).toBe(page.split("</head>")[1]);
  expect(protectLegacyHtml(result)).toBe(result);
});

test("unrecognized HTML fails closed", () => {
  expect(() => protectLegacyHtml("<a href='/ru/'>RU</a>")).toThrow("generated HTML head");
});

test("Astro's implied head keeps the historic locale redirect", () => {
  const prefix = '<!doctype html><title>Redirecting to: /ru/</title><meta http-equiv="refresh" content="2;url=/ru/">';
  const body = '<body><a href="/ru/">Russian content</a></body>';
  const original = prefix + '<meta name="robots" content="noindex">'
    + '<link rel="canonical" href="https://electrotutor-mvp.pages.dev/ru/">' + body;
  expect(protectLegacyHtml(original)).toBe(prefix + '<meta name="robots" content="noindex, nofollow">' + body);
});
