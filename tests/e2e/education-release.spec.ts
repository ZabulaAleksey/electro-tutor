import { expect, test } from "@playwright/test";
import { restrictedEducationPaths } from "../../scripts/education-routes.mjs";

const base = process.env.E2E_BASE_PATH || "/";
const at = (path: string) => (process.env.EDUCATION_ORIGIN || "") + base + path.replace(/^\//, "");

test("published study sections cover RU, UK and EN and reserved services stay unavailable", async ({ request, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  const restricted = restrictedEducationPaths.flatMap(path => [path, path + "/", path + "/index.html?release-check=1"]);
  for (const path of restricted) {
    const response = await request.get(at(path), { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
    if (process.env.E2E_RELEASE_HEADERS === "1") {
      expect(await response.text(), path).toContain('content="noindex, nofollow"');
      expect(response.headers()["cache-control"], path).toContain("no-store");
    }
  }
  for (const language of ["ru", "uk", "en"]) {
    for (const path of ["topics/", "solutions/", "topics/dc/mesh-current-method/", "micro-labs/", "interactive/transmission-line/", "classroom/"]) {
      const route = language + "/" + path;
      expect((await request.get(at(route), { maxRedirects: 0 })).status(), route).toBe(404);
    }
    for (const path of ["", "board/", "interactive/star-neutral/", "interactive/circular-diagram/", "interactive/", "help/", "contacts/", "privacy/"]) {
      const route = `${language}/${path}`;
      const response = await request.get(at(route));
      expect(response.status(), route).toBe(200);
      expect(await response.text(), route).toMatch(new RegExp(`<html lang="${language}" data-theme="light"`));
      if (process.env.E2E_RELEASE_HEADERS === "1") {
        const policy = response.headers()["content-security-policy"];
        expect(policy, route).toContain("frame-ancestors 'none'");
        expect(policy, route).toContain("connect-src 'self'");
        expect(policy, route).toContain("'wasm-unsafe-eval'");
      }
    }
    await page.goto(at(language + "/"));
    await expect(page.locator("#labs [data-registered-content]")).toHaveCount(2);
    for (const lab of ["star-neutral", "circular-diagram"]) {
      await expect(page.locator('#labs a[href$="/'+language+'/interactive/'+lab+'/"]')).toBeVisible();
    }
    await expect(page.locator('a[href*="/solutions/"], a[href*="/topics/"]')).toHaveCount(0);
    await page.locator("#mobile-menu-toggle").click();
    await page.locator(".astro-header nav a[href$='/board/']").click();
    await expect(page).toHaveURL(new RegExp("/" + language + "/board/$"));
    await page.locator(".site-footer a[href$='/help/']").click();
    await expect(page).toHaveURL(new RegExp(`/${language}/help/$`));
    await expect(page.locator("main h1")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
});

test("public laboratories recalculate online and offline with no account requests", async ({ page, context }) => {
  test.setTimeout(90_000);
  const violations: string[] = [];
  const accountRequests: string[] = [];
  page.on("console", message => {
    if (/Content Security Policy/i.test(message.text())) violations.push(message.text());
  });
  page.on("request", request => {
    if (/\/(api|auth)\//.test(new URL(request.url()).pathname)) accountRequests.push(request.url());
  });
  const star = at("ru/interactive/star-neutral/");
  const restricted = at("ru/account/");
  await page.goto(at("robots.txt"));
  await page.evaluate(async restricted => {
    const legacy = await caches.open("potential-pwa-v2");
    await legacy.put(new URL(restricted, location.href).href, new Response("legacy private page fixture"));
    const unrelated = await caches.open("unrelated-preview-test");
    await unrelated.put(new URL("keep", location.href).href, new Response("keep"));
  }, restricted);
  await page.goto(star);
  await expect(page.locator(".star-results tbody tr")).toHaveCount(11);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  expect(await page.evaluate(async restricted => ({
    legacy: await caches.has("potential-pwa-v2"),
    restricted: Boolean(await caches.match(new URL(restricted, location.href).href)),
    unrelated: await caches.has("unrelated-preview-test"),
  }), restricted)).toEqual({ legacy: false, restricted: false, unrelated: true });
  await page.reload();
  await expect(page.locator(".star-results tbody tr")).toHaveCount(11);
  await page.goto(at("uk/interactive/circular-diagram/"));
  const magnitude = page.locator(".circle-controls fieldset").first().getByRole("spinbutton").first();
  await magnitude.fill("2.75");
  await magnitude.press("Enter");
  await expect(page.locator(".circle-readout")).toContainText("2,75");
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(magnitude).toHaveValue("2.75");
  await magnitude.fill("3.25");
  await magnitude.press("Enter");
  await expect(page.locator(".circle-readout")).toContainText("3,25");
  await page.goto(star, { waitUntil: "domcontentloaded" });
  await expect(page.locator(".star-results tbody tr")).toHaveCount(11);
  expect(violations).toEqual([]);
  expect(accountRequests).toEqual([]);
});
