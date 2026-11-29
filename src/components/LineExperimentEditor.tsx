import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Trash2, X } from "lucide-react";
import { geometryAfterPointConnection } from "./line-slot-geometry";
import type { Language } from "../types";
import type { CircuitDiagnostic } from "../circuit/diagnostic";
import type { CircuitComponent } from "../circuit/topology";
import { listTopologyConnectionPoints, type TopologyConnectionTarget } from "../circuit/topology-point-connection";
import { reducedComponentIds } from "../circuit/topology-edit-reduction";
import { parallelBranchForComponent } from "../circuit/topology-branch-removal";
import { lineJunctionPlacements } from "./line-junction-placement";
import { simplifyTopologyForView } from "../circuit/topology-equivalence";
import { parts, validPartParameter, type PartKind } from "../circuit/drawing";
import type { Point } from "../circuit/topology-layout";
import { parseTopologyLabDocument, TopologySession, type TopologyCommand, type TopologyLabDocument } from "../circuit/topology-session";
import { useTopologyViewport } from "../circuit/use-topology-viewport";
import { formatEngineeringValue } from "../engineering/format";
import { CapacitorGlyph, InductorGlyph, ResistorGlyph, TextbookSourceGlyph } from "../engineering/symbols";
import { captureLineGeometry, layoutLineExperiment, lineLabelPosition, wireTarget } from "./line-experiment-layout";
import "./LineExperimentEditor.css";

type Props = {
  language: Language;
  document: TopologyLabDocument;
  onChange: (next: TopologyLabDocument) => void;
  onAppendSection?: (endpoint?: string) => void;
  onRemove?: (id: string, source: TopologyLabDocument) => void;
  onOpenSection?: (id: string) => void;
  onRestoreStarter?: () => void;
  variant?: "transient" | "steady" | "lc" | "variable";
  seriesWireIds?: readonly string[];
  canRemove?: (id: string) => boolean;
  referenceEndpoint?: string;
  validateParameters?: (next: TopologyLabDocument) => void;
  renderInspector?: (part: CircuitComponent) => ReactNode;
  diagnostic?: CircuitDiagnostic;
  diagnosticFocus?: boolean;
};

const palette = [
  ["r", "r", "R"], ["l", "l", "L"], ["c", "c", "C"], ["voltage", "voltage", "E"],
  ["current", "current", "J"], ["switch-open", "switch", "K"], ["switch-closed", "switch", "K"],
] as const satisfies readonly (readonly [string, PartKind, string])[];
type PaletteItem = typeof palette[number];

const copy = {
  ru: {
    points: "Точки соединения", firstPoint: "Выберите первую точку.", secondPoint: "Выберите вторую точку.",
    terminalPoint: "Выберите конкретный вывод компонента.", freePoint: "Вывод свободен. Выберите точку для второго конца.",
    sameNet: "Точки уже соединены. Элемент был бы зашунтирован.",
    removeWire: "Удалить выбранный провод",
    removeBranch: "Удалить ветвь",
    board: "Схема опыта", palette: "Элементы схемы", append: "Добавить линию справа",
    names: ["Резистор", "Катушка", "Конденсатор", "Источник ЭДС", "Источник тока", "Замыкающий ключ", "Размыкающий ключ"],
    add: "Вставить", open: "Открыть опыт для", select: "Выбрать", reference: "Полюс отсчёта общего обратного провода",
    time: "Время коммутации, с", closeTime: "Время замыкания, с",
    remove: "Удалить элемент", confirm: "Удалить", cancel: "Отмена", invalid: "Здесь вставка недоступна.",
    empty: "На схеме нет подходящего участка.", zoomIn: "Увеличить", zoomOut: "Уменьшить", reset: "Вернуть масштаб 100%",
    port: "Измерительный порт", inputPair: "Входная пара", outputPair: "Выходная пара",
    wires: "Провода", clear: "Очистить схему", confirmClear: "Очистку можно отменить.",
    starter: "Начальная схема", emptyBoard: "Схема пуста.", operationError: "Для выбранного участка эта операция недоступна.",
  },
  uk: {
    points: "Точки з’єднання", firstPoint: "Виберіть першу точку.", secondPoint: "Виберіть другу точку.",
    terminalPoint: "Виберіть конкретний вивід компонента.", freePoint: "Вивід вільний. Виберіть точку для другого кінця.",
    sameNet: "Точки вже з’єднані. Елемент був би зашунтований.",
    removeWire: "Видалити вибраний провід",
    removeBranch: "Видалити гілку",
    board: "Схема досліду", palette: "Елементи схеми", append: "Додати лінію справа",
    names: ["Резистор", "Котушка", "Конденсатор", "Джерело ЕРС", "Джерело струму", "Замикаючий ключ", "Розмикаючий ключ"],
    add: "Вставити", open: "Відкрити дослід для", select: "Вибрати", reference: "Полюс відліку спільного зворотного проводу",
    time: "Час комутації, с", closeTime: "Час замикання, с",
    remove: "Видалити елемент", confirm: "Видалити", cancel: "Скасувати", invalid: "Тут вставка недоступна.",
    empty: "На схемі немає придатної ділянки.", zoomIn: "Збільшити", zoomOut: "Зменшити", reset: "Повернути масштаб 100%",
    port: "Вимірювальний порт", inputPair: "Вхідна пара", outputPair: "Вихідна пара",
    wires: "Проводи", clear: "Очистити схему", confirmClear: "Очищення можна скасувати.",
    starter: "Початкова схема", emptyBoard: "Схема порожня.", operationError: "Для вибраної ділянки ця операція недоступна.",
  },
} as const;

function makePart(topology: TopologyLabDocument["topology"], [choice, kind, prefix]: PaletteItem, reservedIds: readonly string[]): CircuitComponent {
  const graphIds = new Set([...reservedIds, ...topology.junctions, ...topology.wires.map(({ id }) => id),
    ...topology.components.flatMap(({ id, terminals }) => [id, ...terminals])]);
  let index = 1;
  while ([prefix + index, prefix + index + ":a", prefix + index + ":b"].some(id => graphIds.has(id))) index++;
  const id = prefix + index;
  const parameters = kind === "switch" ? { ...parts.switch.parameters, closed: choice === "switch-closed", closes: choice === "switch-open" }
    : { ...parts[kind].parameters };
  return { id, kind, parameters, terminals: [id + ":a", id + ":b"] };
}

function LineGlyph({ part, railOffset }: { part: CircuitComponent; railOffset?: number }) {
  switch (part.kind) {
    case "r": return <ResistorGlyph x={-52} y={0} terminalSpan={104} />;
    case "l": return <><path d="M-52 0H-27M27 0H52" /><InductorGlyph x={-27} y={0} /></>;
    case "c": return <CapacitorGlyph x={0} y={0} orientation="horizontal" terminalSpan={104} />;
    case "voltage":
    case "current": return <>
      <path d="M-52 0H-22M22 0H52" />
      <TextbookSourceGlyph x={0} y={0} kind={part.kind === "current" ? "current" : "emf"} />
    </>;
    case "switch": return <>
      <path d={part.parameters.closed === false ? "M-52 0H-18L15 -17M18 0H52" : "M-52 0H52"} />
      <circle cx={-18} r={3} /><circle cx={18} r={3} />
    </>;
    case "line": return <>
      <path d="M-52 0H52" />
      <path className="line-experiment-conductor" d={railOffset !== undefined ? `M-48 0H48M-48 ${railOffset}H48` : "M-42 -8H42M-42 8H42"} />
      {railOffset !== undefined && <path className="line-experiment-electric-field" d={`M-48 6V${railOffset - 6}M48 6V${railOffset - 6}`} />}
    </>;
    default: return <path d="M-52 0H-18M18 0H52M-18 -13H18V13H-18Z" />;
  }
}

function PhysicalLineGlyph({ terminals, pins, inputLabel, outputLabel }: {
  terminals: readonly string[]; pins: readonly Point[]; inputLabel: string; outputLabel: string;
}) {
  const [a, b, returnIn, returnOut] = pins;
  const labels = ["1+", "2+", "1−", "2−"];
  const across = { x: Math.sign(returnIn.x - a.x), y: Math.sign(returnIn.y - a.y) };
  const coordinates = (point: Point, offset = 0) => `${point.x + across.x * offset} ${point.y + across.y * offset}`;
  return <>
    <path className="line-experiment-conductor" d={`M${coordinates(a)}L${coordinates(b)}M${coordinates(returnIn)}L${coordinates(returnOut)}`} />
    <path className="line-experiment-electric-field" d={`M${coordinates(a, 6)}L${coordinates(returnIn, -6)}M${coordinates(b, 6)}L${coordinates(returnOut, -6)}`} />
    {pins.map(({ x, y }, index) => {
      const distance = index < 2 ? -12 : 12;
      const labelX = x + across.x * distance;
      const labelY = y + across.y * distance + 3;
      return <g key={terminals[index]} className="line-experiment-physical-port">
        <circle data-line-physical-terminal={terminals[index]} className="line-experiment-port" cx={x} cy={y} r={3.5}>
          <title>{`${index % 2 === 0 ? inputLabel : outputLabel} · ${labels[index]}`}</title>
        </circle>
        <text x={labelX} y={labelY} textAnchor="middle">{labels[index]}</text>
      </g>;
    })}
  </>;
}

function SwitchTime({ part, label, onSave }: { part: CircuitComponent; label: string; onSave: (seconds: number) => void }) {
  const seconds = Number(part.parameters.atS ?? 0);
  const [value, setValue] = useState(String(seconds));
  return <label className="line-experiment-time">{label}
    <input data-line-switch-time type="number" min={0} max={10} step="any" inputMode="decimal"
      aria-label={label} value={value} onChange={event => setValue(event.target.value)}
      onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }}
      onBlur={event => {
        const next = event.currentTarget.valueAsNumber;
        if (!event.currentTarget.validity.valid || !Number.isFinite(next)) { setValue(String(seconds)); return; }
        if (next !== seconds) onSave(next);
      }} />
  </label>;
}

const parameterFields = {
  r: [["ohm", "R, Ω", 1]], l: [["henry", "L, mH", 1e3], ["initial", "I(0−), A", 1]],
  c: [["farad", "C, µF", 1e6], ["initial", "U(0−), V", 1]],
  voltage: [["voltageV", "E, V", 1], ["resistanceOhm", "R, Ω", 1]],
  current: [["currentA", "J, A", 1]], line: [["lengthM", "ℓ, km", .001], ["impedanceOhm", "Z₀, Ω", 1],
    ["velocityMS", "v, m/s", 1], ["resistanceOhmM", "R′, Ω/m", 1]],
} as const;

const distributedFields = [
  ["inductanceHenryM", "L′, H/m"], ["capacitanceFaradM", "C′, F/m"], ["conductanceSiemensM", "G′, S/m"],
  ["initialVoltageLeftV", "U(0, 0−), V"], ["initialVoltageRightV", "U(ℓ, 0−), V"],
  ["initialCurrentLeftA", "I(0, 0−), A"], ["initialCurrentRightA", "I(ℓ, 0−), A"],
] as const;

function TransientParameters({ part, onSave, language }: { part: CircuitComponent; onSave: (key: string, value: number) => void; language: Language }) {
  const [invalid, setInvalid] = useState("");
  const fields = parameterFields[part.kind as keyof typeof parameterFields] ?? [];
  function field(key: string, label: string, scale: number, fallback = 0) {
    const original = Number(part.parameters[key] ?? fallback);
    return <label key={part.id + key}>{label}
    <input data-line-parameter={key} key={String(part.parameters[key])} type="number" step="any"
      aria-invalid={invalid === key || undefined} defaultValue={original * scale} onBlur={event => {
        const value = event.currentTarget.valueAsNumber / scale;
        if (!validPartParameter(key, value)) {
          setInvalid(key); event.currentTarget.value = String(original * scale); return;
        }
        setInvalid("");
        if (value !== original) {
          try { onSave(key, value); }
          catch { setInvalid(key); event.currentTarget.value = String(original * scale); }
        }
      }} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
    </label>;
  }
  const z = Number(part.parameters.impedanceOhm);
  const v = Number(part.parameters.velocityMS);
  const fallback: Readonly<Record<string, number>> = {
    inductanceHenryM: z / v, capacitanceFaradM: 1 / (z * v), conductanceSiemensM: Number(part.parameters.resistanceOhmM ?? 0) / (z * z),
  };
  return <>{fields.map(([key, label, scale]) => field(key, label, scale))}
    {part.kind === "line" && <details>
      <summary>{language === "ru" ? "Распределённые параметры и начальное состояние" : "Розподілені параметри й початковий стан"}</summary>
      {distributedFields.map(([key, label]) => field(key, label, 1, fallback[key] ?? 0))}
    </details>}
    {invalid && <small role="alert" data-circuit-diagnostic="invalid-component"
      data-circuit-diagnostic-element-id={part.id}>{language === "ru" ? "Проверьте значение" : "Перевірте значення"}</small>}
  </>;
}

type CanvasButtonProps = React.ComponentPropsWithoutRef<"button"> & { point: Point; fieldScale: number; children?: ReactNode };

function CanvasButton({ point, fieldScale, className, children, ...props }: CanvasButtonProps) {
  const style: CSSProperties = { left: point.x * fieldScale, top: point.y * fieldScale };
  return <button type="button" className={["line-experiment-target", className].filter(Boolean).join(" ")}
    style={style} {...props}>{children}</button>;
}

export default function LineExperimentEditor({ language, document, onChange, onAppendSection, onRemove, onOpenSection, onRestoreStarter,
  variant = "transient", referenceEndpoint, renderInspector, validateParameters, seriesWireIds, canRemove, diagnostic, diagnosticFocus }: Props) {
  const t = copy[language];
  const lc = variant === "lc";
  const steady = variant === "steady";
  const variable = variant === "variable";
  const selectSection = steady || variable;
  const referenceDescription = useId();
  const [armed, setArmed] = useState<PaletteItem>();
  const [selected, setSelected] = useState("");
  const [showPoints, setShowPoints] = useState(false);
  const [first, setFirst] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [menuPoint, setMenuPoint] = useState<Point>({ x: 10, y: 10 });
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [operationError, setError] = useState("");
  const [viewportWidth, setViewportWidth] = useState(0);
  const pointButton = useRef<HTMLButtonElement>(null);
  const clearButton = useRef<HTMLButtonElement>(null);
  const clearMenu = useRef<HTMLDivElement>(null);
  const paletteControls = useRef<HTMLDivElement>(null);
  const { viewportRef, zoom, zoomIn, zoomOut, resetZoom, viewportEvents } = useTopologyViewport();

  const [expandedDocument, setExpandedDocument] = useState<TopologyLabDocument>();
  const { topology } = document;
  const physicalLine = variant === "transient"
    && topology.components.some(part => part.kind === "line" && part.terminals.length === 4);
  const emptyBoard = !topology.wires.length && !topology.junctions.length && !document.brokenWires?.length
    && topology.components.every(part => part.kind === "port");
  const sourceIds = useMemo(() => new Set(topology.components.map(part => part.id)), [topology]);
  const displayDocument = useMemo(() => {
    // Reduced components have synthetic pins and wires. The physical editor
    // uses its editable graph to keep both rails and their geometry addressable.
    if (physicalLine || armed || showPoints || first || selected || document.brokenWires?.length || expandedDocument === document || variable) return document;
    const observed = referenceEndpoint ? [...document.observedEndpoints, referenceEndpoint] : document.observedEndpoints;
    // Synthetic parallel folds do not have positions on the saved editable canvas.
    const topology = simplifyTopologyForView(document.topology, observed, { preserveParallelGeometry: lc && !!document.geometry });
    return topology === document.topology ? document : { ...document, topology };
  }, [document, physicalLine, armed, showPoints, first, selected, expandedDocument, variable, referenceEndpoint, lc]);
  const diagram = useMemo(() => layoutLineExperiment(displayDocument), [displayDocument]);
  const reference = steady && referenceEndpoint ? diagram.endpoints.get(referenceEndpoint) : undefined;
  const referenceY = reference && diagram.returnY !== undefined && reference.y > diagram.returnY - 30
    ? diagram.returnY : reference?.y;
  const devices = useMemo(() => new Map(displayDocument.topology.components.map(part => [part.id, part])), [displayDocument]);
  function displayName(id: string) {
    const part = devices.get(id);
    const equivalent = document.equivalents?.some(item => item.componentId === id);
    if (!part || sourceIds.has(id) && !equivalent) return id;
    const [key, unit] = part.kind === "r" ? ["ohm", "Ω"] : part.kind === "l" ? ["henry", "H"] : ["farad", "F"];
    return part.kind.toUpperCase() + (language === "ru" ? "экв" : "екв") + " = "
      + formatEngineeringValue(Number(part.parameters[key]), unit, language);
  }
  const port = lc ? displayDocument.topology.components.find(part => part.kind === "port") : undefined;
  const appendPart = steady && topology.components.find(part => part.terminals.includes(diagram.appendEndpoint ?? ""));
  const appendLabel = appendPart ? `${t.append} · ${appendPart.id}` : t.append;
  const selectedPart = devices.get(selected);
  const removableBranch = useMemo(() => !variable && selected
    ? parallelBranchForComponent(topology, selected,
      referenceEndpoint ? [...document.observedEndpoints, referenceEndpoint] : document.observedEndpoints)
    : undefined, [document.observedEndpoints, referenceEndpoint, selected, topology, variable]);
  const dots = useMemo(() => lineJunctionPlacements(displayDocument.topology, diagram), [diagram, displayDocument]);
  const fit = viewportWidth ? Math.min(1, Math.max(.65, viewportWidth / diagram.width)) : 1;
  const fieldScale = fit * zoom;
  const connectionPoints = useMemo(() => listTopologyConnectionPoints(topology), [topology]);
  const selectedPoint = connectionPoints.find(point => point.id === first);
  const selectedWire = selectedPoint?.target.kind === "wire" && !armed ? selectedPoint.target.wireId : undefined;
  const exposed = !!armed || showPoints || !!selectedPoint;
  const wireEnds = new Set(topology.wires.flatMap(wire => [wire.from, wire.to]));
  const brokenEnds = new Set((document.brokenWires ?? []).flatMap(wire => [wire.from, wire.to]));
  const junctionDots = new Set(dots.map(({ id }) => id));
  const paths = new Map(diagram.wires.map(wire => [wire.id, wire.points]));
  const brokenPaths = (document.brokenWires ?? []).flatMap(wire => {
    const from = diagram.endpoints.get(wire.from);
    const to = diagram.endpoints.get(wire.to);
    if (!from || !to) return [];
    const turns = document.geometry?.bends[wire.id] ?? (from.x === to.x || from.y === to.y ? [] : [{ x: to.x, y: from.y }]);
    return [{ wire, points: [from, ...turns, to] }];
  });
  const variableTerminals = new Set(topology.wires.filter(wire => seriesWireIds?.includes(wire.id))
    .flatMap(wire => [wire.from, wire.to]));
  const markerLocations: Point[] = [];
  const markers = displayDocument === document ? connectionPoints.flatMap(connection => {
    const { target } = connection;
    let anchor: Point | undefined;
    let direction: Point = { x: 0, y: 0 };
    let visible = false;
    if (target.kind === "terminal") {
      anchor = diagram.endpoints.get(target.terminalId);
      const owner = topology.components.find(part => part.terminals.includes(target.terminalId));
      const body = diagram.components.find(({ id }) => id === owner?.id);
      if (owner && body && anchor && owner.kind !== "port") {
        const horizontal = (diagram.rotations.get(owner.id) ?? 0) % 180 === 0;
        direction = horizontal ? { x: Math.sign(anchor.x - body.x), y: 0 } : { x: 0, y: Math.sign(anchor.y - body.y) };
      }
      visible = owner?.kind === "port" || !wireEnds.has(target.terminalId) || brokenEnds.has(target.terminalId);
      if (variable && (!armed || !variableTerminals.has(target.terminalId))) return [];
    } else if (target.kind === "junction") {
      anchor = diagram.endpoints.get(target.junctionId);
      visible = junctionDots.has(target.junctionId) || brokenEnds.has(target.junctionId);
      if (variable) return [];
    } else {
      const path = paths.get(target.wireId);
      if (!path || variable || !exposed) return [];
      anchor = wireTarget(path);
    }
    if (!anchor || (!exposed && !visible && target.kind !== "terminal")) return [];
    const gap = (variable ? 22 : 11) / fieldScale;
    const preferred = visible ? anchor
      : { x: anchor.x + direction.x * gap, y: anchor.y + direction.y * gap };
    const fits = (point: Point) => point.x >= gap && point.y >= gap
      && point.x <= diagram.width - gap && point.y <= diagram.height - gap
      && markerLocations.every(other => Math.abs(point.x - other.x) >= 2 * gap - 1e-9
        || Math.abs(point.y - other.y) >= 2 * gap - 1e-9);
    let position = preferred;
    if (!fits(position)) {
      const alternatives: Point[] = [];
      const rows = [-2, -1, 0, 1, 2];
      for (const y of rows) for (const x of rows) alternatives.push({ x: preferred.x + x * 2 * gap, y: preferred.y + y * 2 * gap });
      position = alternatives.filter(fits).sort((a, b) =>
        Math.hypot(a.x - preferred.x, a.y - preferred.y) - Math.hypot(b.x - preferred.x, b.y - preferred.y))[0] ?? preferred;
    }
    markerLocations.push(position);
    return [{ ...connection, position, direction, visible, allowed: !selectedPoint || !armed
      || selectedPoint.netId !== connection.netId || selectedPoint.id === connection.id && target.kind === "terminal" }];
  }) : [];

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    function measure() { setViewportWidth(viewport!.clientWidth); }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [viewportRef]);

  useEffect(() => {
    if (!armed) return;
    viewportRef.current?.querySelector<HTMLElement>("[data-line-connection-point]")?.focus({ preventScroll: true });
  }, [armed, viewportRef]);

  useEffect(() => { if (confirmClear) clearMenu.current?.querySelector("button")?.focus({ preventScroll: true }); }, [confirmClear]);

  useEffect(() => {
    if (!viewportWidth || !diagnosticFocus || !diagnostic?.elementIds.length) return;
    const buttons = Array.from(viewportRef.current?.querySelectorAll<HTMLButtonElement>("[data-line-component]") ?? []);
    const target = buttons.find(button => diagnostic.elementIds.includes(button.dataset.lineComponent ?? ""));
    target?.focus();
  }, [diagnostic, diagnosticFocus, viewportRef, viewportWidth]);

  function cancelClear() {
    clearButton.current?.focus({ preventScroll: true });
    setConfirmClear(false);
  }

  function applyEdit(command: TopologyCommand, source = document) {
    try {
      const session = new TopologySession(JSON.stringify(source));
      session.apply(command);
      if (session.document !== source && JSON.stringify(session.document) !== JSON.stringify(source)) onChange(session.document);
      setError("");
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "operation-error");
      return false;
    }
  }

  function removeSelected(mode: "open" | "branch" = "open") {
    if (onRemove) onRemove(selected, document);
    else {
      const source = document.geometry ? document : { ...document, geometry: captureLineGeometry(topology, diagram) };
      if (!applyEdit({ type: "remove", componentId: selected, mode, preserveObservations: true,
        protectedEndpoints: referenceEndpoint ? [referenceEndpoint] : [] }, source)) return;
    }
    setSelected("");
    setConfirm(false);
  }

  function clearBoard() {
    if (!applyEdit({ type: "clear", retainedIds: port ? [port.id] : [] })) return;
    pointButton.current?.focus({ preventScroll: true });
    setConfirmClear(false);
    setSelected("");
    setShowPoints(false);
    setArmed(undefined);
    setFirst("");
  }

  function removeSelectedWire() {
    if (!selectedWire) return;
    const source = document.geometry ? document : { ...document, geometry: captureLineGeometry(topology, diagram) };
    if (applyEdit({ type: "break-wire", wireId: selectedWire }, source)) {
      setFirst("");
      pointButton.current?.focus({ preventScroll: true });
    }
  }

  function closeMenu() {
    setSelected("");
    setConfirm(false);
    trigger.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!selected) return;
    const anchor = trigger.current;
    const panel = menu.current;
    if (!anchor || !panel) return;
    function position() {
      const rect = anchor!.getBoundingClientRect();
      const width = panel!.offsetWidth;
      const height = panel!.offsetHeight;
      const nearby = Array.from(anchor!.closest(".line-experiment-editor")!
        .querySelectorAll<HTMLElement>("button:not([data-line-selected-part] button)"))
        .map(node => node.getBoundingClientRect());
      const rightEdge = Math.max(rect.right, ...nearby.filter(box => box.height && box.top >= rect.top - 190
        && box.bottom <= rect.bottom + 190).map(box => box.right));
      // Preserve the next selectable objects even when a wide inspector is open.
      const candidates = [
        { x: rect.left, y: rect.bottom + 6 }, { x: rect.left, y: rect.top - height - 6 },
        { x: rect.right + 6, y: rect.top - height / 2 }, { x: rect.left - width - 6, y: rect.top - height / 2 },
        { x: rightEdge + 8, y: rect.top },
      ].map(candidate => {
        const x = Math.max(8, Math.min(candidate.x, window.innerWidth - width - 8));
        const y = Math.max(8, Math.min(candidate.y, window.innerHeight - height - 8));
        const occluded = nearby.filter(box => x < box.right && x + width > box.left
          && y < box.bottom && y + height > box.top).length;
        const distance = Math.hypot(Math.max(0, rect.left - x - width, x - rect.right),
          Math.max(0, rect.top - y - height, y - rect.bottom));
        return { x, y, occluded, distance };
      });
      const [best] = candidates.sort((a,b) => a.occluded - b.occluded || a.distance - b.distance);
      setMenuPoint({ x: best.x, y: best.y });
    }
    function outside(event: PointerEvent) {
      if (!panel!.contains(event.target as Node) && !anchor!.contains(event.target as Node)) setSelected("");
    }
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    window.addEventListener("pointerdown", outside);
    panel.focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("pointerdown", outside);
    };
  }, [selected]);

  function arm(part: PaletteItem) {
    setArmed(armed?.[0] === part[0] ? undefined : part);
    setSelected("");
    setConfirm(false);
    setFirst("");
    setError("");
  }

  function choosePoint(id: string, target: TopologyConnectionTarget) {
    setSelected("");
    setConfirm(false);
    if (!selectedPoint) {
      setFirst(id);
      setError("");
      return;
    }
    if (variable && selectedPoint.id !== id) {
      setError("variable-series-only");
      setFirst("");
      return;
    }
    const reserved = [...(document.brokenWires ?? []).map(wire => wire.id), ...reducedComponentIds(document.equivalents ?? [])];
    const part = armed && makePart(topology, armed, reserved);
    const component = part && variable ? { ...part, parameters: { ...part.parameters, ohm: 25, nextOhm: 25 } } : part;
    if (!applyEdit({ type: "connect-points", first: selectedPoint.target, second: target, component, normalize: !variable,
      protectedEndpoints: referenceEndpoint ? [referenceEndpoint] : [],
      geometry: (result, normalized) => {
        if (component && result.action === "branch" && !result.taps.length &&
            normalized && !normalized.components.some(item => item.id === component.id) &&
            normalized.wires.length === topology.wires.length &&
            normalized.wires.every(({ id, from, to }) => topology.wires.some(wire => wire.id === id && wire.from === from && wire.to === to))) {
          return document.geometry ?? captureLineGeometry(topology, diagram);
        }
        return geometryAfterPointConnection(diagram, topology, result, component, brokenPaths);
      } })) {
      setFirst("");
      return;
    }
    setFirst("");
    if (component) {
      paletteControls.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
      setArmed(undefined);
    }
  }

  function updateSwitchTime(seconds: number) {
    const updated = { ...document, topology: { ...topology, components: topology.components.map(part =>
      part.id === selected ? { ...part, parameters: { ...part.parameters, atS: seconds, scheduled: true } } : part) } };
    onChange(parseTopologyLabDocument(JSON.stringify(updated)));
  }

  const paletteStart = lc ? 1 : 0;
  const paletteEnd = lc ? 3 : variable ? 1 : steady ? 5 : palette.length;
  const pointErrors: Record<string, string> = {
    "select-component-terminal": t.terminalPoint,
    "free-terminal-select-second": t.freePoint,
    "same-net-branch": t.sameNet,
  };

  return <section className="line-experiment-editor" inert={!viewportWidth} data-line-experiment-editor data-line-editor-variant={variant} aria-label={t.board}
    onKeyDown={event => {
      if (confirmClear && event.key === "Escape") {
        event.preventDefault();
        cancelClear();
        return;
      }
      if (selected && event.key === "Escape") { event.preventDefault(); closeMenu(); return; }
      if (selected && event.key === "Delete" && !(event.target instanceof HTMLInputElement)
        && (!canRemove || canRemove(selected))) {
        event.preventDefault(); removeSelected(); return;
      }
      if (selectedWire && event.key === "Delete") {
        event.preventDefault(); removeSelectedWire(); return;
      }
      if ((armed || selectedPoint || showPoints) && event.key === "Escape") {
        event.preventDefault();
        setFirst("");
        setError("");
        if (!selectedPoint) { setShowPoints(false); setArmed(undefined); }
      }
    }}>
    <div className="line-experiment-editor-bar">
      <div className="line-experiment-editor-actions">
        {onAppendSection && !lc && (!steady || diagram.appendEndpoint) &&
          <button type="button" data-line-append data-line-append-endpoint={steady ? diagram.appendEndpoint : undefined}
            aria-label={appendLabel} title={appendLabel} onClick={() => onAppendSection(steady ? diagram.appendEndpoint : undefined)}>+ TL</button>}
        <strong>{t.board}</strong>
        {!variable && <button type="button" data-line-show-points ref={pointButton} aria-pressed={showPoints}
          onClick={() => { setShowPoints(!showPoints); setFirst(""); setError(""); setSelected(""); }}>
          {t.points}
        </button>}
        {!variable && !emptyBoard &&
          <button type="button" data-line-clear ref={clearButton} aria-label={t.clear} title={t.clear}
            onClick={() => { setConfirmClear(true); setSelected(""); }}><Trash2 size={16} /></button>}
      </div>
      {expandedDocument === document && <button type="button" onClick={() => {
        setExpandedDocument(undefined); setSelected(""); setArmed(undefined);
      }}>{language === "ru" ? "Свернуть схему" : "Згорнути схему"}</button>}
      <div className="line-experiment-editor-zoom">
        <button type="button" aria-label={t.zoomOut} onClick={zoomOut}>−</button>
        <button type="button" aria-label={t.reset} onClick={resetZoom}>{Math.round(zoom * 100)}%</button>
        <button type="button" aria-label={t.zoomIn} onClick={zoomIn}>+</button>
      </div>
    </div>
    {(reference || port) && <span id={referenceDescription} hidden>{port
      ? `${t.port} ${port.id} · ${port.terminals.join(" / ")}`
      : `${t.reference}: ${referenceEndpoint}`}</span>}
    <div className="line-experiment-viewport" ref={viewportRef} data-line-experiment-viewport
      role="group" aria-label={t.board} aria-describedby={reference || port ? referenceDescription : undefined} tabIndex={0} {...viewportEvents}>
      <div className="line-experiment-field" style={{ width: diagram.width * fieldScale, height: diagram.height * fieldScale }}>
        <svg viewBox={`0 0 ${diagram.width} ${diagram.height}`} className="line-experiment-schematic" aria-hidden="true">
          {diagram.wires.map(({ id, points }) => <polyline key={id} data-line-wire={id}
            points={points.map(point => `${point.x},${point.y}`).join(" ")} />)}
          {reference && <path data-line-reference={referenceEndpoint} className="line-experiment-reference"
            transform={`translate(${reference.x} ${referenceY})`} d="M0 0V9M-10 9H10M-6 13H6M-3 17H3" />}
          {diagram.components.map(({ id, x, y }) => {
            const part = devices.get(id)!;
            if (lc && part.kind === "port") return <g key={id} data-line-glyph={id} data-line-kind="port">
              {part.terminals.map((terminal, index) => {
                const lead = diagram.endpoints.get(terminal)!;
                return <g key={terminal}>
                  <circle className="line-experiment-port" data-lc-port-terminal={terminal} cx={lead.x} cy={lead.y} r={6} />
                  <text x={lead.x} y={lead.y - 12} textAnchor="middle">{index === 0 ? "a" : "b"}</text>
                </g>;
              })}
            </g>;
            const rotation = diagram.rotations.get(id) ?? 0;
            const vertical = Math.abs(rotation) === 90;
            const physicalPins = part.kind === "line" && part.terminals.length === 4
              ? part.terminals.map(id => diagram.endpoints.get(id)) : undefined;
            const name = displayName(id);
            const label = lineLabelPosition(diagram, { x, y }, vertical, name);
            return <g key={id} transform={`translate(${x} ${y})`} data-line-glyph={id}
              data-line-kind={part.kind} data-line-rotation={rotation}
              data-circuit-diagnostic-element={diagnostic?.severity === "error" && diagnostic.elementIds.includes(id) || undefined}>
              {physicalPins?.every((point): point is Point => point !== undefined)
                ? <PhysicalLineGlyph terminals={part.terminals} pins={physicalPins.map(point => ({ x: point.x - x, y: point.y - y }))}
                    inputLabel={t.inputPair} outputLabel={t.outputPair} />
                : <g transform={`rotate(${part.kind === "line" && diagram.returnY !== undefined ? 0 : rotation})`}>
                    <LineGlyph part={part} railOffset={diagram.returnY === undefined ? undefined : diagram.returnY - y} />
                  </g>}
              <text x={label.x} y={label.y} textAnchor={label.anchor}>{name}</text>
            </g>;
          })}
          {dots.map(({ id, x, y }) => <circle key={id} data-line-junction={id} cx={x} cy={y} r={3} className="line-experiment-dot" />)}
        </svg>
        {!armed && !selectedPoint && <>
          {diagram.components.map(({ id, x, y }) => {
            if (id === port?.id) return null;
            const isSection = devices.get(id)?.kind === "line";
            const action = t.select;
            return <CanvasButton key={id} point={{ x, y }} fieldScale={fieldScale} data-line-component={id}
              data-line-section={isSection && selectSection ? id : undefined} className="line-experiment-object"
              aria-label={`${action} ${displayName(id)}`} title={`${action} ${displayName(id)}`}
              aria-pressed={selected === id} onClick={event => {
                trigger.current = event.currentTarget;
                if (!sourceIds.has(id)) { setExpandedDocument(document); return; }
                if (isSection && selectSection) onOpenSection?.(id);
                setSelected(id); setConfirm(false);
              }} />;
          })}
          {!selectSection && !lc && diagram.components.filter(({ id }) => devices.get(id)?.kind === "line").map(({ id, x, y }) =>
            <CanvasButton key={id} point={{ x, y: y + 46 }} fieldScale={fieldScale} data-line-section={id}
              className="line-experiment-minor" aria-label={`${t.open} ${id}`} title={`${t.open} ${id}`} onClick={() => onOpenSection?.(id)}>▸</CanvasButton>)}
        </>}
        {markers.map(({ id, target, position, netId, direction, visible, allowed }) => {
          const terminal = target.kind === "terminal" ? target.terminalId : undefined;
          const label = target.kind === "terminal" ? target.terminalId : target.kind === "junction" ? target.junctionId : target.wireId;
          return <CanvasButton key={id} point={position} fieldScale={fieldScale} className="line-experiment-connection"
            data-line-connection-point={id} data-line-terminal={terminal} data-line-net={netId}
            data-line-direction={direction.x ? direction.x > 0 ? "right" : "left" : direction.y ? direction.y > 0 ? "down" : "up" : undefined}
            data-line-point-selected={selectedPoint?.id === id || undefined}
            data-circuit-diagnostic-terminal={terminal && diagnostic?.severity === "error" && diagnostic.terminalIds.includes(terminal) || undefined}
            data-line-point-available={allowed || undefined} data-line-point-visible={exposed || visible || undefined}
            aria-label={`${t.select} ${label}`} title={label} aria-pressed={selectedPoint?.id === id}
            onClick={() => choosePoint(id, target)}><span aria-hidden="true" /></CanvasButton>;
        })}
      </div>
    </div>
    {(armed || showPoints || selectedPoint) && <div className="line-experiment-point-status">
      <span role="status">{selectedPoint ? t.secondPoint : t.firstPoint}</span>
      {selectedWire && <button type="button" onClick={removeSelectedWire} title={t.removeWire}
        aria-label={t.removeWire}><Trash2 size={16} /></button>}
      {selectedPoint && <button type="button" onClick={() => { setFirst(""); setError(""); }}>{t.cancel}</button>}
    </div>}
    {confirmClear && <div className="line-experiment-operation" ref={clearMenu} role="group" aria-label={t.clear}>
      <span>{t.confirmClear}</span>
      <button type="button" data-line-confirm-clear onClick={clearBoard}>{t.clear}</button>
      <button type="button" onClick={cancelClear}>{t.cancel}</button>
    </div>}
    {!variable && emptyBoard &&
      <div className="line-experiment-operation" data-line-empty>
        <span>{t.emptyBoard}</span>
        {onRestoreStarter && <button type="button" onClick={onRestoreStarter}>{t.starter}</button>}
      </div>}
    {operationError && <p className="line-experiment-editor-note" role="alert">{pointErrors[operationError] ?? t.operationError}</p>}
    {selectedPart && !armed && <div className="line-experiment-selection" role="dialog" aria-label={selected} ref={menu}
      tabIndex={-1} style={{ left: menuPoint.x, top: menuPoint.y }} data-line-selected-part={selectedPart.id}>
      {(!selectSection && !lc || !renderInspector) && <strong>{selectedPart.id}</strong>}
      {!steady && selectedPart.kind === "switch" && <SwitchTime key={`${selectedPart.id}:${selectedPart.parameters.atS}`}
        part={selectedPart} label={selectedPart.parameters.closes === true ? t.closeTime : t.time} onSave={updateSwitchTime} />}
      {variant === "transient" && <TransientParameters language={language} part={selectedPart} onSave={(key, value) => {
        const next = parseTopologyLabDocument(JSON.stringify({ ...document, topology: { ...topology,
          components: topology.components.map(part => part.id === selectedPart.id
            ? { ...part, parameters: { ...part.parameters, [key]: value } } : part) } }));
        validateParameters?.(next);
        onChange(next);
      }} />}
      {renderInspector?.(selectedPart)}
      <button type="button" aria-label={language === "ru" ? "Закрыть" : "Закрити"} onClick={closeMenu}><X size={16} /></button>
      {(!canRemove || canRemove(selected)) && (confirm ? <>
        <button type="button" data-line-confirm-remove onClick={() => removeSelected()}>{t.confirm} {selected}</button>
        {removableBranch && <button type="button" data-line-remove-branch onClick={() => removeSelected("branch")}>
          {t.removeBranch} ({removableBranch.join(" + ")})
        </button>}
        <button type="button" onClick={() => setConfirm(false)}>{t.cancel}</button>
      </> : <button type="button" data-line-remove aria-label={`${t.remove} ${selected}`}
        onClick={() => setConfirm(true)} title={t.remove}><Trash2 size={16} /></button>)}
    </div>}
    <div ref={paletteControls} className="line-experiment-palette" role="group" aria-label={t.palette}>
      {palette.slice(paletteStart, paletteEnd).map((item, index) => <button key={item[0]} type="button" data-line-palette={item[0]}
        title={t.names[index + paletteStart]} aria-label={t.names[index + paletteStart]} aria-pressed={armed?.[0] === item[0]}
        onClick={() => arm(item)}>
        {item[1] === "switch" ? <svg viewBox="0 0 30 20" aria-hidden="true">
          <path d={item[0] === "switch-open" ? "M0 12H8L21 5M22 12H30" : "M0 12H30"} />
          <circle cx="8" cy="12" r="1.5" /><circle cx="22" cy="12" r="1.5" />
        </svg> : item[2]}
      </button>)}
    </div>
  </section>;
}
