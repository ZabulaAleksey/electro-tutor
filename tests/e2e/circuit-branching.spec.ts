import { expect, test } from "@playwright/test";

test("extends a wire from a node and branches again from the new endpoint", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1050 });
  await page.goto("/ru/interactive/circuit-editor/");
  const editor = page.locator("[data-circuit-editor]");
  const board = editor.locator("[data-circuit-board]");
  const nets = editor.locator("[data-circuit-nets]");
  await expect(editor).toHaveAttribute("data-ready", "true");

  const screen = (x: number, y: number) => board.evaluate((svg, point) => {
    const { x, y } = new DOMPoint(...point).matrixTransform((svg as SVGSVGElement).getScreenCTM()!);
    return { x, y };
  }, [x, y] as const);
  async function place(x: number, y: number) {
    await editor.getByRole("button", { name: "Узел", exact: true }).click();
    const point = await screen(x, y);
    expect(await board.evaluate((svg, point) => svg.contains(document.elementFromPoint(point.x, point.y)), point)).toBe(true);
    await page.mouse.click(point.x, point.y);
  }

  async function join(first: string, second: string) {
    const editPoints = editor.locator("[data-circuit-edit-points]");
    if (await editPoints.getAttribute("aria-pressed") !== "true") await editPoints.click();
    const junction = (id: string) => board.locator(`[data-circuit-point="junction:${id}"]`);
    await junction(first).click();
    await junction(second).click();
  }

  await place(110, 120);
  await expect(nets).toHaveAttribute("data-circuit-nets", '[["J1"]]');
  await place(330, 120);
  await join("J1", "J2");
  await expect(nets).toHaveAttribute("data-circuit-nets", '[["J1","J2"]]');
  await place(330, 260);
  await join("J2", "J3");
  await expect(nets).toHaveAttribute("data-circuit-nets", '[["J1","J2","J3"]]');
  await place(440, 120);
  await join("J2", "J4");
  await expect(nets).toHaveAttribute("data-circuit-nets", '[["J1","J2","J3","J4"]]');
  await expect(board.locator("[data-circuit-wire]")).toHaveCount(3);

  const undo = editor.getByRole("button", { name: "Отменить", exact: true });
  await undo.click();
  await expect(nets).toHaveAttribute("data-circuit-nets", '[["J1","J2","J3"],["J4"]]');
  await expect(board.locator("[data-circuit-wire]")).toHaveCount(2);
  await undo.click();
  await expect(nets).toHaveAttribute("data-circuit-nets", '[["J1","J2","J3"]]');
});

test("places a shunt component between two explicitly targeted junctions", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1050 });
  await page.goto("/ru/interactive/circuit-editor/");
  const editor = page.locator("[data-circuit-editor]");
  const board = editor.locator("[data-circuit-board]");
  const nets = editor.locator("[data-circuit-nets]");
  await expect(editor).toHaveAttribute("data-ready", "true");

  for (const x of [100, 440]) {
    await editor.getByRole("button", { name: "Узел", exact: true }).click();
    const point = await board.evaluate((svg, x) => {
      const point = new DOMPoint(x, 160).matrixTransform((svg as SVGSVGElement).getScreenCTM()!);
      return { x: point.x, y: point.y };
    }, x);
    await page.mouse.click(point.x, point.y);
  }
  await expect(nets).toHaveAttribute("data-circuit-nets", '[["J1"],["J2"]]');
  await editor.getByRole("button", { name: "Резистор", exact: true }).click();
  await board.locator('[data-circuit-point="junction:J1"]').click();
  await board.locator('[data-circuit-point="junction:J2"]').click();
  await expect(nets).toHaveAttribute("data-circuit-nets", '[["J1","R1:a"],["J2","R1:b"]]');
  await expect(board.locator("[data-circuit-wire]")).toHaveCount(2);

  await editor.getByRole("button", { name: "Отменить", exact: true }).click();
  await expect(nets).toHaveAttribute("data-circuit-nets", '[["J1"],["J2"]]');
  await expect(board.locator("[data-component-id]")).toHaveCount(0);
});
