import { expect, test, type Page } from "@playwright/test";
import { useUnavailableIdentity } from "./helpers/static-identity";

test.beforeEach(async ({ page }) => useUnavailableIdentity(page));

function captureRuntimeErrors(page: Page) {
  const errors: string[] = [];

  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    const text = message.text();
    const blockedExternalAsset = text === "Failed to load resource: net::ERR_NETWORK_ACCESS_DENIED";
    if (message.type() === "error" && !blockedExternalAsset) errors.push(`console: ${text}`);
  });
  page.on("requestfailed", (request) => {
    const url = request.url();
    if (!url.startsWith("https://fonts.googleapis.com/") && !url.startsWith("https://fonts.gstatic.com/")) {
      errors.push(`requestfailed: ${url} (${request.failure()?.errorText ?? "unknown error"})`);
    }
  });

  return errors;
}

const routes = ["ru", "uk", "en"].flatMap(language => [
  { language, surface: "home", path: '/'+language+'/', proof: "main h1:visible" },
  { language, surface: "catalog", path: '/'+language+'/interactive/', proof: "main h1:visible" },
  { language, surface: "lab", path: '/'+language+'/interactive/star-neutral/', proof: ".star-results" },
]);

for (const route of routes) {
  test(`${route.language.toUpperCase()} ${route.surface} renders without runtime errors`, async ({ page }) => {
    const runtimeErrors = captureRuntimeErrors(page);

    const response = await page.goto(route.path);

    expect(response?.ok()).toBe(true);
    await expect(page.locator("html")).toHaveAttribute("lang", route.language);
    await expect(page.locator(route.proof)).toBeVisible();
    await expect(page.locator("main")).not.toBeEmpty();
    if (route.surface === "catalog") {
      for (const lab of ["star-neutral", "circular-diagram"]) {
        await expect(page.locator('main a[href$="/'+route.language+'/interactive/'+lab+'/"]')).toBeVisible();
      }
    }
    if (route.surface === "lab") {
      const rows = page.locator(".star-results tbody tr");
      await expect(rows).toHaveCount(11);
      const current = await rows.nth(4).innerText();
      await page.getByRole("spinbutton", { name: "R, Ω", exact: true }).first().fill("30");
      await expect.poll(() => rows.nth(4).innerText()).not.toBe(current);
    }
    expect(runtimeErrors).toEqual([]);
  });
}

test("interactive query state is restored and survives a language switch", async ({ page }) => {
  const runtimeErrors = captureRuntimeErrors(page);
  await page.goto("/ru/interactive/circular-diagram/?i0m=2.75&r=50#state-vector");

  const idleMagnitude = page
    .locator(".circle-controls fieldset")
    .first()
    .getByRole("spinbutton")
    .first();
  const resistancePosition = page.getByRole("slider");

  await expect(idleMagnitude).toHaveValue("2.75");
  await expect(resistancePosition).toHaveValue("50");
  await expect(page.locator(".circle-readout")).toContainText("2,75");
  await expect(page.locator(".resistance-control strong")).toContainText("4");

  await expect
    .poll(() => new URL(page.url()).searchParams.get("phi"))
    .toBe("25");

  const source = new URL(page.url());
  await page.locator(".language-switcher__trigger").click(); await page.locator('a[data-language-link][data-language-option="uk"]').click();
  await expect(page).toHaveURL(/\/uk\/interactive\/circular-diagram\//);

  const target = new URL(page.url());
  expect(target.pathname).toBe("/uk/interactive/circular-diagram/");
  expect(target.search).toBe(source.search);
  expect(target.hash).toBe(source.hash);
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  await expect(idleMagnitude).toHaveValue("2.75");
  await expect(resistancePosition).toHaveValue("50");

  await page.reload();
  await expect(idleMagnitude).toHaveValue("2.75");
  await expect(resistancePosition).toHaveValue("50");
  expect(runtimeErrors).toEqual([]);
});
