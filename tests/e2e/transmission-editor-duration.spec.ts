import {expect,test,type Page} from "@playwright/test";
import { useOpenLineDraft } from "./helpers/open-line-draft";

test.beforeEach(async ({ page }) => useOpenLineDraft(page));

const path="/ru/interactive/transmission-line/";
const canvas=(page:Page)=>page.locator("[data-network-canvas]");
const ready=(page:Page)=>expect(page.locator("[data-network-lab]")).toHaveAttribute("data-calculation-ready","true");
const pin=(page:Page,id:string)=>canvas(page).locator(`[data-circuit-point-terminal="${id}"]`);
const part=(page:Page,id:string)=>canvas(page).locator(`[data-component-id="${id}"]`);
const choosePart=(page:Page,kind:string)=>page.locator(`[data-circuit-tool="${kind}"]`).click();
async function connected(page:Page,...pins:string[]){
 const nets: string[][] = JSON.parse((await page.locator("[data-circuit-nets]").getAttribute("data-circuit-nets"))!);
 return nets.some(net=>pins.every(id=>net.includes(id)));
}
async function tool(page:Page,kind:string){
 await page.getByRole("button",{name:"Элементы",exact:true}).click();
 await page.locator(`[data-network-tool=${kind}]`).click();
}
test("clear requires confirmation, restores with undo and starts a new circuit",async({page})=>{
 await page.goto(path);await ready(page);
 const field=canvas(page),clear=page.getByRole("button",{name:"Очистить схему"});
 await clear.click();
 await expect(page.getByRole("dialog")).toContainText("Очистить всю схему? Все размещённые элементы и соединения будут удалены.");
 await page.getByRole("button",{name:"Отмена",exact:true}).click();
 await expect(field.locator("[data-line-section]")).toHaveCount(1);
 await clear.click();await page.getByRole("button",{name:"Очистить",exact:true}).click();
 await expect(field.locator("[data-line-section]")).toHaveCount(0);
 await expect(clear).toBeDisabled();
 await page.getByRole("button",{name:"Отменить изменение"}).click();await ready(page);
 await expect(field.locator("[data-line-section]")).toHaveCount(1);
 await page.getByRole("button",{name:"Повторить изменение"}).click();
 await page.reload();
 await expect(clear).toBeDisabled();
 await tool(page,"line");
 await field.getByRole('button',{name:'Конец линии',exact:true}).press('Enter');
 await ready(page);
});
test("mounts two series contacts, inserts into an ideal bridge and rotates without recalculation",async({page})=>{
 await page.goto(path);await ready(page);
 const field=canvas(page),lab=page.locator("[data-network-lab]");
 await choosePart(page,"r");
 await pin(page,"TL1:a").press("Enter");
 await pin(page,"TL1:a").press("Enter");
 await expect(part(page,"R1")).toHaveCount(1);
 await choosePart(page,"l");
 await pin(page,"TL1:a").press("Enter");
 await pin(page,"TL1:a").press("Enter");
 await expect(part(page,"L1")).toHaveCount(1);
 expect(await connected(page,"R1:b","L1:a")).toBe(true);
 expect(await connected(page,"L1:b","TL1:a")).toBe(true);
 await ready(page);
 const contact=part(page,"L1");
 await contact.press("Enter");
 const before=await lab.getAttribute("data-model-revision");
 await page.getByRole("button",{name:"Повернуть",exact:true}).click();
 await expect(contact.locator("g[transform]").first()).toHaveAttribute("transform",/rotate\(90\)/);
 await expect(lab).toHaveAttribute("data-model-revision",before!);
 await page.getByRole("button",{name:"Отменить изменение"}).click();
 await expect(contact.locator("g[transform]").first()).toHaveAttribute("transform",/rotate\(0\)/);
 await page.getByRole("button",{name:"Повторить изменение"}).click();
 await expect(contact.locator("g[transform]").first()).toHaveAttribute("transform",/rotate\(90\)/);
 await page.locator("[data-circuit-edit-points]").click();
 await pin(page,"TL1:b").press("Enter");
 await expect(field.locator("[data-circuit-point-selected]")).toHaveCount(1);
 await pin(page,"load:b").press("Enter");
 expect(await connected(page,"TL1:b","load:b")).toBe(true);
 await choosePart(page,"r");
 await pin(page,"TL1:b").press("Enter");
 await pin(page,"TL1:b").press("Enter");
 expect(await connected(page,"TL1:b","load:b")).toBe(false);
 await expect(part(page,"R2")).toHaveCount(1);
 expect(await connected(page,"TL1:b","R2:a") || await connected(page,"TL1:b","R2:b")).toBe(true);
 await ready(page);
});
test("preserves a resistor nominal after copying and attaching the copy",async({page})=>{
 await page.goto(path);await ready(page);
 const field=canvas(page);
 await choosePart(page,"r");
 await pin(page,"TL1:a").press("Enter");
 await pin(page,"load:b").press("Enter");
 const resistor=part(page,"R1");
 await resistor.press("Enter");
 const resistance=page.getByRole("spinbutton",{name:"Номинал",exact:true});
 await resistance.fill("150");
 await resistance.press("Tab");
 await resistor.press("Control+c");await resistor.press("Control+v");
 const draft=field.locator("[data-detached=r]");
 await expect(draft).toHaveCount(1);
 await page.locator("[data-circuit-attach-detached]").click();
 await pin(page,"TL1:b").press("Enter");
 await pin(page,"load:b").press("Enter");
 const copy=part(page,"R2");
 await copy.press("Enter");
 await expect(resistance).toHaveValue("150");
 expect(await connected(page,"TL1:b","R2:a") || await connected(page,"TL1:b","R2:b")).toBe(true);
 expect(await connected(page,"TL1:b","R1:a") || await connected(page,"TL1:b","R1:b")).toBe(false);
 await ready(page);
});
test("calculates one second and zooms stored time data",async({page})=>{
 await page.goto(path);await ready(page);
 const lab=page.locator("[data-network-lab]");
 await page.locator(".network-timing summary").click();
 await page.getByRole("button",{name:"1 s",exact:true}).click();
 await ready(page);
 const rev=await lab.getAttribute("data-model-revision");
 await page.getByLabel("Физическое время t, ms").fill("6");
 await page.getByLabel("Окно времени").selectOption("50");
 await expect(lab).toHaveAttribute("data-model-revision",rev!);
 await expect(page.getByLabel("Центр окна")).toHaveAttribute("max","1");
 await expect(page.getByRole("img",{name:"U(t)",exact:true})).toBeVisible();
});
test("terminates a running worker and retries",async({page})=>{
 await page.addInitScript(()=>{
  const BrowserWorker=window.Worker;
  let delayNext=false,failNext=false;
  window.addEventListener("slow-next-network-run",()=>{delayNext=true;});
  window.addEventListener("fail-next-network-worker",()=>{failNext=true;});
  const source=(url:string|URL)=>{
   if(!failNext)return url;
   failNext=false;
   throw new DOMException("Worker creation denied by the test environment","SecurityError");
  };
  window.Worker=class extends BrowserWorker{
   private timeout:number|undefined;
   constructor(url:string|URL,options?:WorkerOptions){super(source(url),options);}
   postMessage(message:unknown){
    if(!delayNext){super.postMessage(message);return;}
    delayNext=false;
    this.timeout=window.setTimeout(()=>super.postMessage(message),2500);
   }
   terminate(){clearTimeout(this.timeout);super.terminate();}
  };
 });
 await page.goto(path);await ready(page);
 await page.locator(".network-timing summary").click();
 await page.evaluate(()=>window.dispatchEvent(new Event("slow-next-network-run")));
 await page.getByRole("button",{name:"1 s",exact:true}).click();
 const start=page.getByRole("button",{name:"Пуск",exact:true});
 await expect(start).toHaveAttribute("aria-busy","true");
 await expect(start.locator(".network-play-spinner")).toBeVisible();
 await expect(page.getByLabel("Прогресс расчёта")).toBeVisible();
 await page.getByRole("button",{name:"Отменить расчёт",exact:true}).click();
 await expect(page.getByRole("button",{name:"Повторить расчёт"})).toBeVisible();
 await expect(start.locator(".network-play-spinner")).toHaveCount(0);
 await page.getByRole("button",{name:"Повторить расчёт"}).click();
 await ready(page);
 await expect(start).toBeEnabled();
 await expect(start).toHaveAttribute("aria-busy","false");
 await expect(start.locator(".network-play-spinner")).toHaveCount(0);
 await page.evaluate(()=>window.dispatchEvent(new Event("fail-next-network-worker")));
 await page.getByRole("button",{name:"100 ms",exact:true}).click();
 const defect=page.locator("[data-circuit-diagnostic=transient-worker-unavailable]");
 await expect(defect).toHaveAttribute("data-circuit-diagnostic-phase","integration");
 await expect(defect).toHaveAttribute("data-circuit-diagnostic-confidence","subsystem");
 await expect(page.locator("[data-circuit-diagnostic-element]")).toHaveCount(0);
 await page.getByRole("button",{name:"Повторить расчёт"}).click();
 await ready(page);
 await expect(defect).toHaveCount(0);
});


test("spatial voltage and current share the wave colors",async({page})=>{
 await page.goto(path);await ready(page);
 const waves=page.getByRole("checkbox",{name:"Прямая / обратная / сумма"});
 await waves.check();
 for(const quantity of ["U","I"]){
  await expect(page.locator(`[data-plot-curve="${quantity}(x)"]`)).toHaveAttribute("stroke","var(--blue)");
  await expect(page.locator(`[data-plot-curve="Прямая ${quantity}⁺"]`)).toHaveAttribute("stroke","var(--red)");
  await expect(page.locator(`[data-plot-curve="Обратная ${quantity}⁻"]`)).toHaveAttribute("stroke","var(--green)");
 }
});


test("the lab announces MCP without adding a control and keeps measurements available",async({page})=>{
 await page.goto(path);await ready(page);
 await expect(page.getByText("MCP — скоро",{exact:true})).toBeVisible();
 await expect(page.getByRole("button",{name:/MCP/})).toHaveCount(0);
 await expect(page.getByRole("link",{name:/Измерения и графики/})).toHaveCount(0);
 await expect(page.getByRole("heading",{name:"Измерения",exact:true})).toBeVisible();
 await expect(page.getByText("Расчёт готов",{exact:true})).toHaveCount(0);
 await expect(page.getByText("Физическая модель и ограничения",{exact:true})).toHaveCount(0);
 await expect(page.getByRole("heading",{name:"История физических событий"})).toHaveCount(0);
 await expect(page.getByRole("button",{name:"Поверхность 3D"})).toHaveCount(0);
 await expect(page.locator("#network-results").getByLabel("Окно времени")).toHaveCount(0);
});


test("duration accepts units and both result downloads cover the full experiment",async({page},testInfo)=>{
 const {readFile}=await import("node:fs/promises");
 await page.goto(path);await ready(page);
 const summary=page.locator(".network-timing summary");
 await summary.press("Enter");
 const duration=page.getByRole("textbox",{name:"Длительность расчёта"});
 await duration.fill("12,5 мс");
 await duration.press("Enter");
 await ready(page);
 await expect(duration).toHaveValue("12,5 ms");
 await page.getByLabel("Окно времени").selectOption("50");
 await expect(page.getByLabel("Центр окна")).toHaveAttribute("max","0.0125");
 await summary.click();
 await page.getByText("Экспорт результатов",{exact:true}).click();
 const download=async(format:"JSON"|"CSV")=>{
  const event=page.waitForEvent("download");
  await page.getByRole("button",{name:format,exact:true}).click();
  const file=testInfo.outputPath("result."+format.toLowerCase());
  await (await event).saveAs(file);
  return readFile(file,"utf8");
 };
 const json=JSON.parse(await download("JSON"));
 expect(json.schema).toBe("electrotutor-line-experiment-v1");
 expect(json.circuit.model.durationS).toBe(.0125);
 expect(json.units).toEqual({position:"m",time:"s",voltage:"V",current:"A"});
 expect(json.measurements[0][0]).toBe(0);
 expect(json.measurements.at(-1)[0]).toBe(.0125);
 expect(json.measurements.some((row:number[])=>row[1]!==0)).toBe(true);
 const [header,...rows]=(await download("CSV")).split("\n");
 expect(header).toBe("time_s,voltage_V,current_A");
 expect(rows.map(row=>row.split(",").map(Number))).toEqual(json.measurements);
});
