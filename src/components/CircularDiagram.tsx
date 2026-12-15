import { engineeringAxis } from "../engineering/scale";
import { chooseEngineeringUnit, formatEngineeringNumber, inEngineeringUnit } from "../engineering/format";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  CIRCULAR_DIAGRAM_DEFAULTS,
  CIRCULAR_DIAGRAM_LIMITS,
  canonicalizeCircularDiagramState,
  normalizeCircularDiagramState,
  parseCircularDiagramSearch,
  type CircularDiagramParseStatus,
  type CircularDiagramState,
} from "../models/circular-diagram-state";
import {
  buildCircularDiagramModel,
  complexArgumentDegrees,
  complexMagnitude,
} from "../models/circular-diagram";
import { getLocale } from "../i18n";
import { localePath } from "../site-path";
import type { LocaleCode } from "../types";

export default function CircularDiagram({ language, showHeading = true, route = "/interactive/circular-diagram/" }: { language: LocaleCode; showHeading?: boolean; route?: string }) {
  const pathname = localePath(language, route);
  const copy = getLocale(language);
  const fmt = (value:number)=>formatEngineeringNumber(value,language);
  const [parameters, setParameters] = useState<CircularDiagramState>({
    ...CIRCULAR_DIAGRAM_DEFAULTS,
  });
  const ru=language==="ru";
  const t=(r:string,u:string,e:string)=>language==="en"?e:ru?r:u;
  const [ready,setReady]=useState(false);
  const [step,setStep]=useState<number|null>(null);
  const [urlStatus, setUrlStatus] = useState<CircularDiagramParseStatus>("valid");
  const showLegacyGuide = route === "/interactive/";

  const writeUrl = (state: CircularDiagramState, mode: "push" | "replace") => {
    if (location.pathname !== pathname) return;
    const url = `${location.pathname}${canonicalizeCircularDiagramState(state)}${location.hash}`;
    history[mode === "push" ? "pushState" : "replaceState"](history.state, "", url);
  };

  useEffect(() => {
    const restoreFromLocation = () => {
      if (location.pathname !== pathname) return;
      const parsed = parseCircularDiagramSearch(location.search);
      setParameters(parsed.state);
      setUrlStatus(parsed.status);
      if (location.search !== parsed.canonicalSearch) {
        const url = `${location.pathname}${parsed.canonicalSearch}${location.hash}`;
        history.replaceState(history.state, "", url);
      }
    };

    restoreFromLocation();
    setReady(true);
    addEventListener("popstate", restoreFromLocation);
    return () => removeEventListener("popstate", restoreFromLocation);
  }, [pathname]);

  const example=(curved:boolean)=>{
    const next=normalizeCircularDiagramState({...CIRCULAR_DIAGRAM_DEFAULTS,i0m:0,ikm:2,ika:0,zm:4,
      za:curved?60:0,phi:0,r:50});
    setParameters(next);
    setUrlStatus("valid");
    writeUrl(next,"push");
  };

  const updateParameter = (key: keyof CircularDiagramState, value: number) => {
    setParameters((current) => normalizeCircularDiagramState({ ...current, [key]: value }));
  };

  const commitParameter = (
    key: keyof CircularDiagramState,
    value: number,
    mode: "push" | "replace",
  ) => {
    const next = normalizeCircularDiagramState({ ...parameters, [key]: value });
    setParameters(next);
    setUrlStatus("valid");
    writeUrl(next, mode);
  };

  const model = useMemo(() => buildCircularDiagramModel({
    i0Magnitude: parameters.i0m,
    i0Angle: parameters.i0a,
    ikMagnitude: parameters.ikm,
    ikAngle: parameters.ika,
    outputImpedanceMagnitude: parameters.zm,
    outputImpedanceAngle: parameters.za,
    loadAngle: parameters.phi,
    position: parameters.r,
  }), [parameters]);

  const vectors = [
    { id: "idle", label: "I₀", value: model.i0 },
    { id: "short", label: language === "en" ? "Iₖ" : "Iк", value: model.ik },
    ...(model.current ? [{ id: "active", label: "I(R)", value: model.current }] : []),
  ];
  const geometry=model.geometry;
  const center=geometry.kind==="circle"?model.xy(geometry.center):null;
  const end=model.xy(model.ik);
  const centerVisible=center&&center.x>=25&&center.x<=695&&center.y>=25&&center.y<=495;
  const visibleVectors=step===null||step===2?vectors:vectors.filter(vector=>vector.id!=="active");
  const guide=[
    t("I₀ соответствует разомкнутому выходу, Iк — короткому замыканию. Эти точки задают хорду годографа.","I₀ відповідає розімкненому виходу, Iк — короткому замиканню. Ці точки задають хорду годографа.","I₀ is the open-circuit current and Iₖ is the short-circuit current. These points define a chord of the locus."),
    geometry.kind==="circle"
      ?t("Центр лежит на серединном перпендикуляре к хорде. Разность углов Z и нагрузки задаёт радиус.","Центр лежить на серединному перпендикулярі до хорди. Різниця кутів Z і навантаження задає радіус.","The centre lies on the perpendicular bisector of the chord. The difference between the impedance angles determines the radius.")
      :geometry.kind==="line"?t("Импедансы коллинеарны. Ток движется по прямой.","Імпеданси колінеарні. Струм рухається прямою.","The impedances are collinear. The current locus is a straight line.")
        :t("Предельные токи совпадают. Годограф сводится к одной точке.","Граничні струми збігаються. Годограф зводиться до однієї точки.","The limiting currents coincide. The locus reduces to a point."),
    t("Изменяйте нагрузку. I(R) движется от Iк к I₀ вдоль рассчитанной траектории.","Змінюйте навантаження. I(R) рухається від Iк до I₀ уздовж розрахованої траєкторії.","Vary the load. I(R) moves from Iₖ to I₀ along the calculated locus."),
  ];
  const axis=engineeringAxis(-model.extent,model.extent,{symmetric:true,targetTicks:7}),ticks=axis.ticks.filter(v=>Math.abs(v)<=model.extent);
  const axisUnit=chooseEngineeringUnit("A",model.extent,language);
  const field = (key: keyof CircularDiagramState) => ({
    value: parameters[key],
    min: CIRCULAR_DIAGRAM_LIMITS[key].min,
    max: CIRCULAR_DIAGRAM_LIMITS[key].max,
    set: (value: number) => updateParameter(key, value),
    commit: (value: number) => commitParameter(key, value, "push"),
  });

  return <section className={showHeading ? "circle-lab" : "circle-lab circle-lab-standalone"}>
    {showHeading && <div className="circle-lab-heading">
      <div><span className="section-kicker">{copy.diagram.kicker}</span><h2>{copy.diagram.title}</h2></div>
      <p>{copy.diagram.lead}</p>
    </div>}
    {urlStatus === "recovered" && <p className="circle-state-notice" role="status">
      {copy.diagram.recovered}
    </p>}
    <div className="circle-guide">
      <div className="circle-guide-actions">
        <button type="button" disabled={!ready} onClick={()=>example(true)}>{t("Пример с дугой","Приклад із дугою","Arc example")}</button>
        <button type="button" disabled={!ready} onClick={()=>example(false)}>{t("Пример с прямой","Приклад із прямою","Straight-line example")}</button>
        {showLegacyGuide && <button type="button" disabled={!ready} aria-pressed={step!==null}
          onClick={()=>setStep(step===null?0:null)}>{t("Пошаговое построение","Покрокова побудова","Step-by-step construction")}</button>}
      </div>
      {step!==null&&<div className="circle-guide-body">
        <p role="status"><b>{step+1}/3</b> {guide[step]}</p>
        <div className="circle-guide-actions">
          <button type="button" disabled={step===0} onClick={()=>setStep(step-1)}>{t("Назад","Назад","Back")}</button>
          <button type="button" disabled={step===2} onClick={()=>setStep(step+1)}>{t("Далее","Далі","Next")}</button>
        </div>
      </div>}
    </div>
    <div className="circle-lab-layout">
      <div className="circle-controls">
        <Group title={copy.diagram.idle}><Field label={copy.diagram.magnitude} {...field("i0m")} step={.1}/><Field label={copy.diagram.angle} {...field("i0a")} step={1}/></Group>
        <Group title={copy.diagram.short}><Field label={copy.diagram.magnitude} {...field("ikm")} step={.1}/><Field label={copy.diagram.angle} {...field("ika")} step={1}/></Group>
        <Group title={copy.diagram.output}><Field label={copy.diagram.outputMagnitude} {...field("zm")} step={.1}/><Field label={copy.diagram.outputAngle} {...field("za")} step={1}/><Field label={copy.diagram.loadAngle} {...field("phi")} step={1}/></Group>
        <label className="resistance-control"><span>{copy.diagram.resistance}<strong>{Number.isFinite(model.resistance) ? `${fmt(model.resistance)} ${copy.units.ohm}` : "∞"}</strong></span><input type="range" min={CIRCULAR_DIAGRAM_LIMITS.r.min} max={CIRCULAR_DIAGRAM_LIMITS.r.max} step=".2" value={parameters.r} onChange={event => commitParameter("r", Number(event.target.value), "replace")}/><small><span>0</span><span>|Z|</span><span>∞</span></small></label>
      </div>
      <div className="circle-plot">
        <svg viewBox="0 0 720 520" role="img" aria-label={copy.diagram.aria}>
          <defs>{vectors.map(v => <marker id={`arrow-${v.id}`} key={v.id} markerWidth="12" markerHeight="7" refX="10.5" refY="3.5" orient="auto" markerUnits="strokeWidth"><path d="M0.5,.8 L11,3.5 L.5,6.2 L3,3.5 Z" className={`math-arrow arrow-head ${v.id}`}/></marker>)}</defs>
          <g className="plot-grid">{ticks.map(t => { const x = model.xy({ re: t, im: 0 }).x, y = model.xy({ re: 0, im: t }).y; return <g key={t}><line x1={x} y1="25" x2={x} y2="495"/><line x1="25" y1={y} x2="695" y2={y}/>{t !== 0 && <><text x={x + 5} y="277">{formatEngineeringNumber(inEngineeringUnit(t,axisUnit),language)}</text><text x="367" y={y - 6}>{formatEngineeringNumber(inEngineeringUnit(t,axisUnit),language)}</text></>}</g>; })}</g>
          <g className="plot-axes"><line x1="25" y1="260" x2="695" y2="260"/><line x1="360" y1="25" x2="360" y2="495"/><text x="640" y="247">{`Re I, ${axisUnit.symbol}`}</text><text x="370" y="38">{`Im I, ${axisUnit.symbol}`}</text></g>
          {(step===null||step===2)&&<path d={model.path} className="current-locus"/>}
          {step!==null&&<g className="circle-construction">
            <line x1={model.xy(model.i0).x} y1={model.xy(model.i0).y} x2={end.x} y2={end.y}/>
            {step>=1&&centerVisible&&<><line x1={center.x} y1={center.y} x2={end.x} y2={end.y}/>
              <circle cx={center.x} cy={center.y} r="4"/><text x={center.x+8} y={center.y-8}>O</text></>}
          </g>}
          {visibleVectors.map(v => { const p = model.xy(v.value); return <g className={`current-vector ${v.id}`} key={v.id}><line x1="360" y1="260" x2={p.x} y2={p.y} markerEnd={`url(#arrow-${v.id})`}/><circle cx={p.x} cy={p.y} r={v.id === "active" ? 6 : 4}/><text x={p.x + 10} y={p.y - 10}>{v.label}</text></g>; })}
        </svg>
        <div className="circle-readout" aria-live="polite">
          {step!==null&&step>=1&&geometry.kind==="circle"&&<span data-circle-radius={geometry.radius}>
            O = ({fmt(geometry.center.re)}; {fmt(geometry.center.im)}) A · r = {fmt(geometry.radius)} A
          </span>}
          {visibleVectors.map(v => <span key={v.id}><b>{v.label}</b> = {fmt(complexMagnitude(v.value))}∠{fmt(complexArgumentDegrees(v.value))}° A</span>)}
          {!model.current && <span className="singularity-note"><b>I(R) → ∞</b> — {copy.diagram.singularity}</span>}
        </div>
      </div>
    </div>
  </section>;
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <fieldset><legend>{title}</legend>{children}</fieldset>;
}

function Field({ label, value, min, max, step, set, commit }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  set: (value: number) => void;
  commit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const valueOnFocus = useRef(value);
  useEffect(() => setDraft(String(value)), [value]);

  const parseDraft = (raw: string): number | null => {
    if (raw === "" || raw === "-" || raw === "+" || raw === "." || raw === "-.") return null;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return null;
    return Math.min(max, Math.max(min, parsed));
  };
  const update = (raw: string) => {
    setDraft(raw);
    const limited = parseDraft(raw);
    if (limited === null) return;
    set(limited);
    if (limited !== Number(raw)) setDraft(String(limited));
  };
  const finish = () => {
    const limited = parseDraft(draft);
    if (limited === null) {
      setDraft(String(value));
      return;
    }
    setDraft(String(limited));
    if (limited !== valueOnFocus.current) commit(limited);
  };

  return <label><span>{label}</span><input type="number" inputMode="decimal" value={draft} min={min} max={max} step={step} onFocus={() => { valueOnFocus.current = value; }} onChange={event => update(event.target.value)} onBlur={finish} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}/></label>;
}
