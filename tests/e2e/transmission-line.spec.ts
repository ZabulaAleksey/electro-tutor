import { expect, test } from '@playwright/test';
import { wasmLine } from './helpers/wasm-line';
import { D } from '../../src/transient/types';

test('catalogues expose separate circular diagram and line laboratory in both languages', async ({ page }) => {
  await page.goto('/ru/tools/');
  await page.getByRole('link', { name: 'Круговая диаграмма', exact: true }).click();
  await expect(page).toHaveURL(/\/ru\/interactive\/circular-diagram\//);
  await page.goto('/uk/interactive/');
  await page.getByRole('link', { name: 'Перехідні процеси в довгій лінії', exact: true }).click();
  await expect(page).toHaveURL(/\/uk\/interactive\/transmission-line\/experiment\/$/);
});

test('dedicated circular page restores query state and survives reload and locale switch', async ({ page }) => {
  await page.goto('/ru/interactive/circular-diagram/?i0m=2.75&r=50#diagram');
  const input=page.locator('.circle-controls fieldset').first().getByRole('spinbutton').first();
  await expect(input).toHaveValue('2.75');await page.reload();await expect(input).toHaveValue('2.75');
  await page.locator(".language-switcher__trigger").click(); await page.locator('a[data-language-link][data-language-option="uk"]').click();await expect(page).toHaveURL(/\/uk\/interactive\/circular-diagram\//);
  expect(new URL(page.url()).searchParams.get('i0m')).toBe('2.75');expect(new URL(page.url()).hash).toBe('#diagram');
});

test('real WASM worker advances open line and seeks deterministically; current UI renders both epures', async ({ page }) => {
  const failures:string[]=[];page.on('pageerror',e=>failures.push(e.message));
  await page.goto('/ru/interactive/transmission-line/');
  await expect(page.locator('[data-network-lab]')).toHaveAttribute('data-calculation-ready','true');
  await expect(page.locator('.network-plot-grid [data-engineering-plot]')).toHaveCount(4);
  expect(await page.locator('.network-plot-grid [data-plot-curve]').count()).toBeGreaterThanOrEqual(4);
  const [[advanced,seek,reset]]=await wasmLine(page,[{times:[.006,.003],reset:true}]);
  expect(advanced.time*1000).toBeGreaterThan(5);expect(advanced.diagnostics[D.loadVoltage]).toBeGreaterThan(80);
  expect(advanced.voltages.some(v=>v!==0)).toBe(true);expect(advanced.currents.some(v=>v!==0)).toBe(true);
  expect(seek.time*1000).toBeCloseTo(3,1);expect(reset.time).toBe(0);expect(failures).toEqual([]);
});

test('retained WASM load and grid configuration reinitializes numerical state', async ({ page }) => {
  await page.goto('/ru/interactive/transmission-line/');
  const [[sample]]=await wasmLine(page,[{kind:'r',sourceResistance:50,resistance:50,cells:5000,step:1}]);
  expect(sample.step).toBe(1);expect(sample.diagnostics[D.dx]).toBe(200);
  expect(sample.voltages).toHaveLength(5001);expect(sample.currents).toHaveLength(5000);
});

test('capacitor and inductor WASM loads evolve persistent device state after wave arrival', async ({ page }) => {
  await page.goto('/ru/interactive/transmission-line/');
  const [[capacitor],[inductor]]=await wasmLine(page,[{kind:'c',times:[.006]},{kind:'l',times:[.006]}]);
  expect(Math.abs(capacitor.diagnostics[D.capacitorVoltage])).toBeGreaterThan(.001);
  expect(Math.abs(inductor.diagnostics[D.inductorCurrent])).toBeGreaterThan(.001);
});

test('ideal source reflects the returning open-load wave for another round trip', async ({ page }) => {
  await page.goto('/ru/interactive/transmission-line/');
  const [[first,second],[matched]]=await wasmLine(page,[{times:[.006,.016]},{sourceResistance:50,times:[.016]}]);
  expect(first.diagnostics[D.loadVoltage]).toBeGreaterThan(150);expect(second.diagnostics[D.loadVoltage]).toBeLessThan(50);
  expect(second.diagnostics[D.sourceVoltage]).toBe(100);
  expect(matched.diagnostics[D.loadVoltage]).toBeGreaterThan(80);expect(matched.diagnostics[D.loadVoltage]).toBeLessThan(120);
});

test("UK staging WASM recovers after network loss and reload", async ({ page, context }) => {
  await page.goto("/uk/interactive/transmission-line/");
  const surface = page.locator("[data-network-lab]");
  await expect(surface).toHaveAttribute("data-calculation-ready", "true");
  await expect(page.locator(".network-plot-grid [data-engineering-plot]")).toHaveCount(4);
  await page.locator("[data-network-canvas]").getByRole("button",{name:"Джерело",exact:true}).press("Enter");
  await page.getByRole("spinbutton", { name: "E, V", exact: true }).fill("120");
  await expect(surface).toHaveAttribute("data-calculation-ready", "true");
  await page.reload();
  await expect(surface).toHaveAttribute("data-calculation-ready", "true");
  await context.setOffline(true);
  await page.locator("[data-network-canvas]").getByRole("button", { name: "Джерело", exact: true }).press("Enter");
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  const failed = page.waitForEvent("requestfailed", request => /\/network\.worker-[^/]+\.js$/.test(request.url()));
  await page.getByRole("spinbutton", { name: "E, V", exact: true }).fill("125");
  expect((await failed).failure()?.errorText).toMatch(/^net::ERR_(ABORTED|INTERNET_DISCONNECTED)$/);
  await expect(surface).toHaveAttribute("data-calculation-ready", "false");
  await context.setOffline(false);
  await page.reload();
  await expect(surface).toHaveAttribute("data-calculation-ready", "true");
  await page.locator("[data-network-canvas]").getByRole("button", { name: "Джерело", exact: true }).press("Enter");
  await page.getByRole("spinbutton", { name: "E, V", exact: true }).fill("130");
  await expect(surface).toHaveAttribute("data-calculation-ready", "true");
  await expect(page.locator(".network-plot-grid [data-engineering-plot]")).toHaveCount(4);
});
