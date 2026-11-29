import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CapacitorGlyph, InductorGlyph, ResistorGlyph, TextbookSourceGlyph } from "../engineering/symbols";
import type { Language } from "../types";
import { maxCircuitFileBytes } from "./document";
import { parts } from "./drawing";
import { layoutTopology, type Point } from "./topology-layout";
import { reducedComponentIds } from "./topology-edit-reduction";
import { visibleJunctionIds } from "./topology-junctions";
import { listTopologyConnectionPoints, type TopologyConnectionPoint } from "./topology-point-connection";
import { TopologySession } from "./topology-session";
import type { CircuitComponent } from "./topology";
import { useTopologyViewport } from "./use-topology-viewport";
import "./topology-workbench.css";

const productParts = ["r", "l", "c", "voltage", "current", "switch-open", "switch-closed", "line"] as const;
type ProductPart = typeof productParts[number];
const presets = ["e3", "1", "10", "50", "200"] as const;
type Preset = typeof presets[number];
const editableParts = productParts.filter(part => part !== "line");

const copy = {
  ru: {
    title: "Топологическая схема",
    intro: "Выберите соединение и добавьте элемент. Схема перестроится автоматически.",
    example: "Пример", reference: "Эталон E3", elements: "Элементов",
    board: "Схема", boardControls: "Масштаб схемы", boardPan: "Поле схемы, прокрутка стрелками",
    boardHelp: "Перемещайте поле касанием или прокруткой. Для масштаба используйте кнопки, Ctrl и колесо или жест двумя пальцами.",
    zoomIn: "Увеличить", zoomOut: "Уменьшить", zoomReset: "Сбросить масштаб",
    insertTitle: "Соединение", part: "Элемент", wire: "Провод", terminal: "Вывод", junction: "Узел",
    points: "Показать точки", firstPoint: "Выберите первую точку на схеме.", nextPoint: "Выберите вторую точку.",
    cancel: "Отмена", undo: "Отменить", redo: "Повторить", export: "Экспорт JSON", import: "Импорт JSON",
    remove: "Удалить", connected: "Соединение добавлено.", failed: "Изменение отклонено. Проверьте данные схемы.",
    selectTerminal: "Для последовательной вставки выберите вывод элемента.",
    freePoint: "У этого вывода уже есть обрыв. Выберите второй конец.",
    sameNet: "Точки принадлежат одному электрическому узлу. Выберите другой узел.",
    labels: { r: "Резистор", l: "Катушка", c: "Конденсатор", voltage: "Источник ЭДС",
      current: "Источник тока", "switch-open": "Замыкающий ключ", "switch-closed": "Размыкающий ключ", line: "Длинная линия" },
    open: "НО", closed: "НЗ",
  },
  uk: {
    title: "Топологічна схема",
    intro: "Оберіть з’єднання та додайте елемент. Схема перебудується автоматично.",
    example: "Приклад", reference: "Еталон E3", elements: "Елементів",
    board: "Схема", boardControls: "Масштаб схеми", boardPan: "Поле схеми, прокручування стрілками",
    boardHelp: "Переміщуйте поле дотиком або прокручуванням. Для масштабу використовуйте кнопки, Ctrl і колесо або жест двома пальцями.",
    zoomIn: "Збільшити", zoomOut: "Зменшити", zoomReset: "Скинути масштаб",
    insertTitle: "З’єднання", part: "Елемент", wire: "Провід", terminal: "Вивід", junction: "Вузол",
    points: "Показати точки", firstPoint: "Виберіть першу точку на схемі.", nextPoint: "Виберіть другу точку.",
    cancel: "Скасувати", undo: "Скасувати", redo: "Повторити", export: "Експорт JSON", import: "Імпорт JSON",
    remove: "Видалити", connected: "З’єднання додано.", failed: "Зміну відхилено. Перевірте дані схеми.",
    selectTerminal: "Для послідовного вставлення виберіть вивід елемента.",
    freePoint: "Цей вивід уже розімкнено. Виберіть другий кінець.",
    sameNet: "Точки належать одному електричному вузлу. Виберіть інший вузол.",
    labels: { r: "Резистор", l: "Котушка", c: "Конденсатор", voltage: "Джерело ЕРС",
      current: "Джерело струму", "switch-open": "Замикаючий ключ", "switch-closed": "Розмикаючий ключ", line: "Довга лінія" },
    open: "НР", closed: "НЗ",
  },
} as const;

const prefixes: Record<ProductPart, string> = {
  r: "R", l: "L", c: "C", voltage: "E", current: "J", "switch-open": "K", "switch-closed": "K", line: "TL",
};
const units = { r: ["ohm", "Ω", 1], l: ["henry", "H", 1], c: ["farad", "µF", 1e6],
  voltage: ["voltageV", "V", 1], current: ["currentA", "A", 1], line: ["lengthM", "km", 0.001] } as const;

function newPart(part: ProductPart, id: string): CircuitComponent {
  const kind = part === "switch-open" || part === "switch-closed" ? "switch" : part;
  const parameters = kind === "switch"
    ? { ...parts.switch.parameters, closed: part === "switch-closed", closes: part === "switch-open" }
    : parts[kind].parameters;
  return { id, kind, terminals: [id + ":a", id + ":b"], parameters };
}

function example(count: number) {
  const components = Array.from({ length: count }, (_, index) => {
    const part = productParts[index % productParts.length];
    return newPart(part, prefixes[part] + String(index + 1).padStart(String(count).length, "0"));
  });
  const wires = components.slice(1).map((next, index) => ({
    id: "w" + (index + 1), from: components[index].terminals[1], to: next.terminals[0],
  }));
  return JSON.stringify({ kind: "electrotutor-topology-lab", schemaVersion: 1,
    topology: { components, wires, junctions: [] }, observedEndpoints: [], attachmentSides: [] });
}

function nextComponent(session: TopologySession, part: ProductPart) {
  const graph = session.document.topology;
  const used = new Set([
    ...graph.components.flatMap(({ id, terminals }) => [id, ...terminals]),
    ...graph.junctions, ...graph.wires.map(({ id }) => id),
    ...(session.document.brokenWires ?? []).map(({ id }) => id),
    ...reducedComponentIds(session.document.equivalents ?? []),
  ]);
  const prefix = prefixes[part];
  let index = 1;
  while ([prefix + index, prefix + index + ":a", prefix + index + ":b"].some((id) => used.has(id))) index++;
  return newPart(part, prefix + index);
}

function compact(value: string, limit: number) {
  return value.length > limit ? value.slice(0, limit - 1) + "…" : value;
}

function partKind(part: CircuitComponent) {
  if (part.kind !== "switch") return part.kind;
  return part.parameters.closed === false ? "switch-open" : "switch-closed";
}

function valueText(part: CircuitComponent, locale: Language) {
  if (part.kind === "switch") return part.parameters.closed === false ? copy[locale].open : copy[locale].closed;
  const unit = units[part.kind as keyof typeof units];
  const nominal = unit && part.parameters[unit[0]];
  if (typeof nominal !== "number") return "";
  const value = nominal * unit[2];
  const format = new Intl.NumberFormat(locale, {
    maximumSignificantDigits: 3,
    notation: Math.abs(value) >= 10_000 || value !== 0 && Math.abs(value) < 0.001 ? "scientific" : "standard",
  });
  return format.format(Number.isFinite(value) ? value : nominal) + " " + (Number.isFinite(value) ? unit[1] : "F");
}

function Glyph({ component }: { component: CircuitComponent }) {
  switch (component.kind) {
    case "r": return <ResistorGlyph x={-52} y={0} terminalSpan={104} />;
    case "c": return <CapacitorGlyph x={0} y={0} orientation="horizontal" terminalSpan={104} />;
    case "l": return <><path className="topology-stroke" d="M-52 0H-27M27 0H52" /><InductorGlyph x={-27} y={0} /></>;
    case "voltage":
    case "current":
      return <>
        <path className="topology-stroke" d="M-52 0H-22M22 0H52" />
        <TextbookSourceGlyph x={0} y={0} kind={component.kind === "voltage" ? "emf" : "current"} />
      </>;
    case "line":
      return <><path className="topology-stroke" d="M-52 0H52" /><path className="topology-long-line" d="M-37 0H37" /></>;
    case "switch": {
      const open = component.parameters.closed === false;
      return <g className="topology-stroke">
        <path d={open ? "M-52 0H-18L13 -16M18 0H52" : "M-52 0H-18L18 0H52"} />
        <circle cx={-18} cy={0} r={3} /><circle cx={18} cy={0} r={3} />
      </g>;
    }
    default: return <path className="topology-stroke" d="M-52 0H-18M18 0H52M-18 -13H18V13H-18Z" />;
  }
}

function exportDocument(session: TopologySession) {
  const url = URL.createObjectURL(new Blob([session.export()], { type: "application/json" }));
  const download = document.createElement("a");
  download.href = url;
  download.download = "electrotutor-topology.json";
  download.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The handle is on the longest straight section of a routed conductor. */
function wireMidpoint(points: readonly Point[]): Point {
  let best = points[0], longest = 0;
  for (const [index, end] of points.slice(1).entries()) {
    const start = points[index];
    const length = Math.abs(end.x - start.x) + Math.abs(end.y - start.y);
    if (length <= longest) continue;
    best = { x: (end.x + start.x) / 2, y: (end.y + start.y) / 2 };
    longest = length;
  }
  return best;
}

export default function TopologyWorkbench({ language, referenceJson }: { language: Language; referenceJson: string }) {
  const t = copy[language];
  const [ready, setReady] = useState(false);
  const [preset, setPreset] = useState<Preset>("e3");
  const [sessions] = useState(() => new Map<Preset, TopologySession>([["e3", new TopologySession(referenceJson)]]));
  const [revision, refresh] = useState(0);
  const [part, setPart] = useState<ProductPart | "">("");
  const [showPoints, setShowPoints] = useState(false);
  const [first, setFirst] = useState("");
  const [selectedDevice, setSelectedDevice] = useState("");
  const [notice, setNotice] = useState<{ kind: "error" | "success"; message: string }>();
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const importGeneration = useRef(0);
  useEffect(() => { setReady(true); }, []);
  const { viewportRef, zoom, zoomIn, zoomOut, resetZoom, viewportEvents } = useTopologyViewport();
  const session = sessions.get(preset)!;
  const circuit = session.document;
  const graph = circuit.topology;
  const layout = useMemo(() => layoutTopology(circuit), [circuit]);
  const visibleJunctions = useMemo(() => visibleJunctionIds(graph), [graph]);
  const devices = useMemo(() => new Map(graph.components.map(component => [component.id, component])), [graph]);
  const selected = devices.get(selectedDevice);
  const points = useMemo(() => listTopologyConnectionPoints(graph), [graph]);
  const selectedPoint = points.find(point => point.id === first);
  const editing = showPoints || !!part || !!selectedPoint;
  const sheetWidth = layout.width * zoom;
  const sheetHeight = layout.height * zoom;
  const markerLayout = useMemo(() => {
    const occupied = new Set(graph.wires.flatMap(({ from, to }) => [from, to]));
    const terminalPositions = new Map(graph.components.flatMap(item => item.terminals.map((id, index) => {
      const { x, y } = layout.endpoints.get(id)!;
      return [id, { x: x + (index % 2 ? 8 : -8), y }] as const;
    })));
    const paths = new Map(layout.wires.map(({ id, points }) => [id, points]));
    const placed: { descriptor: TopologyConnectionPoint; point: Point; label: string }[] = [];
    for (const descriptor of points) {
      const { target } = descriptor;
      if (target.kind === "terminal") {
        if (!editing && occupied.has(target.terminalId)) continue;
        placed.push({ descriptor, point: terminalPositions.get(target.terminalId)!, label: t.terminal + " " + target.terminalId });
      } else if (target.kind === "junction") {
        if (!editing && !visibleJunctions.has(target.junctionId) && occupied.has(target.junctionId)) continue;
        placed.push({ descriptor, point: layout.endpoints.get(target.junctionId)!, label: t.junction + " " + target.junctionId });
      }
    }
    if (editing) for (const descriptor of points) {
      if (descriptor.target.kind !== "wire") continue;
      const { wireId } = descriptor.target;
      const point = wireMidpoint(paths.get(wireId)!);
      const pitch = 44 / .75;
      if (placed.some(({ point: other }) => Math.abs(other.x - point.x) < pitch && Math.abs(other.y - point.y) < pitch)) continue;
      placed.push({ descriptor, point, label: t.wire + " " + wireId });
    }
    return placed;
  }, [editing, graph, layout, points, t, visibleJunctions]);

  function resetChoice() {
    setFirst("");
    setSelectedDevice("");
    setNotice(undefined);
  }

  function changePreset(next: Preset) {
    importGeneration.current++;
    if (!sessions.has(next)) sessions.set(next, new TopologySession(example(Number(next))));
    setPreset(next);
    setPart("");
    setShowPoints(false);
    resetChoice();
    resetZoom();
  }

  function choosePoint(point: TopologyConnectionPoint) {
    setSelectedDevice("");
    setNotice(undefined);
    if (!selectedPoint) {
      setFirst(point.id);
      return;
    }
    setFirst("");
    try {
      const before = session.document;
      session.apply({ type: "connect-points", first: selectedPoint.target, second: point.target,
        component: part ? nextComponent(session, part) : undefined });
      if (session.document === before) return;
      refresh(value => value + 1);
      setNotice({ kind: "success", message: t.connected });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        "select-component-terminal": t.selectTerminal, "free-terminal-select-second": t.freePoint, "same-net-branch": t.sameNet,
      };
      setNotice({ kind: "error", message: messages[code] ?? t.failed });
    }
  }

  function removeSelected() {
    if (!selected) return;
    try {
      session.apply({ type: "remove", mode: "open", componentId: selected.id });
      refresh(value => value + 1);
      resetChoice();
    } catch {
      setNotice({ kind: "error", message: t.failed });
    }
  }

  async function upload(value: File) {
    const generation = ++importGeneration.current;
    const before = session.document;
    try {
      if (value.size > maxCircuitFileBytes) throw Error("file-limit");
      const text = await value.text();
      if (generation !== importGeneration.current || session.document !== before) return;
      if (session.import(text)) refresh(current => current + 1);
      resetChoice();
    } catch {
      if (generation === importGeneration.current && session.document === before) setNotice({ kind: "error", message: t.failed });
    }
  }

  function restore(direction: "undo" | "redo") {
    importGeneration.current++;
    if (!session[direction]()) return;
    refresh((value) => value + 1);
    resetChoice();
  }

  return <section className="topology-workbench" data-topology-workbench data-topology-revision={revision}
    onKeyDown={event => {
      if (event.key === "Escape") { resetChoice(); return; }
      if (event.key === "Delete" && selected && event.target instanceof Element && !event.target.closest("select")) {
        event.preventDefault();
        removeSelected();
      }
    }}>
    <header className="topology-heading">
      <label className="topology-field topology-preset">{t.example}
        <select data-topology-preset data-topology-hit disabled={!ready} value={preset}
          onChange={(event) => changePreset(event.target.value as Preset)}>
          {presets.map((value) => <option key={value} value={value}>{value === "e3" ? t.reference : t.elements + " " + value}</option>)}
        </select>
      </label>
    </header>

    <div className="topology-workspace">
      <section className="topology-board" aria-label={t.board}>
        <header className="topology-board-header">
          <h2>{t.board}</h2>
          <div className="topology-zoom" role="group" aria-label={t.boardControls}>
            <button type="button" data-topology-zoom-out data-topology-hit aria-label={t.zoomOut} onClick={zoomOut}>−</button>
            <button type="button" data-topology-zoom-reset data-topology-hit aria-label={t.zoomReset} onClick={resetZoom}>
              <span data-topology-zoom={zoom}>{Math.round(zoom * 100)}%</span>
            </button>
            <button type="button" data-topology-zoom-in data-topology-hit aria-label={t.zoomIn} onClick={zoomIn}>+</button>
          </div>
        </header>
        <div className="topology-viewport" data-topology-viewport ref={viewportRef} tabIndex={0}
          aria-label={t.boardPan} aria-describedby={id + "-board-help"} {...viewportEvents}>
          <div className="topology-sheet" style={{ width: sheetWidth, height: sheetHeight }}>
            <svg data-topology-svg role="group" aria-label={t.board}
              width={sheetWidth} height={sheetHeight} viewBox={`0 0 ${layout.width} ${layout.height}`}>
              {layout.wires.map(({ id, points }) => (
                <polyline key={id} className="topology-wire" data-topology-wire={id}
                  points={points.map(({ x, y }) => `${x},${y}`).join(" ")} />
              ))}
              {layout.components.map(({ id, x, y }) => {
                const component = devices.get(id)!;
                const kind = partKind(component);
                const nominal = valueText(component, language);
                const highlighted = selectedDevice === id;
                function chooseDevice() {
                  setSelectedDevice(highlighted ? "" : id);
                  setFirst("");
                  setNotice(undefined);
                }
                return <g key={id} role="button" tabIndex={ready ? 0 : -1} aria-label={id + " " + (t.labels[kind as ProductPart] ?? component.kind)}
                  aria-pressed={highlighted} onClick={chooseDevice} onKeyDown={event => {
                    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); chooseDevice(); }
                  }} data-topology-component={id} data-topology-kind={kind}
                  data-topology-highlighted={highlighted || undefined} transform={`translate(${x} ${y})`}>
                  <title>{id + " · " + (t.labels[kind as ProductPart] ?? component.kind) + (nominal ? " · " + nominal : "")}</title>
                  {highlighted && <rect className="topology-glyph-highlight" x={-58} y={-37} width={116} height={75} rx={9} />}
                  <Glyph component={component} />
                  <text className="topology-component-name" x={0} y={-26}>{compact(id, 12)}</text>
                  {nominal && <text className="topology-component-value" x={0} y={37}>{compact(nominal, 15)}</text>}
                </g>;
              })}
              {[...visibleJunctions].map(junctionId => {
                const { x, y } = layout.endpoints.get(junctionId)!;
                return <circle key={junctionId} data-topology-junction={junctionId} className="topology-junction" cx={x} cy={y} r={4}>
                  <title>{junctionId}</title>
                </circle>;
              })}
            </svg>
            {markerLayout.map(({ descriptor, point, label }) => {
              const { id, netId, target } = descriptor;
              const chosen = id === first;
              const available = !selectedPoint || chosen || netId !== selectedPoint.netId;
              return <button key={id} type="button" className="topology-point" data-topology-hit data-topology-point={id}
                data-topology-point-terminal={target.kind === "terminal" ? target.terminalId : undefined}
                data-topology-point-available={available || undefined} disabled={!ready}
                aria-pressed={chosen} aria-label={label} title={label}
                style={{ left: point.x * zoom, top: point.y * zoom }} onClick={() => choosePoint(descriptor)}>
                <span data-topology-point-dot aria-hidden="true" />
              </button>;
            })}
          </div>
        </div>
        <div className="topology-board-footer">
          <span data-topology-count={graph.components.length}>{t.elements} {graph.components.length}</span>
          <span id={id + "-board-help"}>{t.boardHelp}</span>
        </div>
      </section>

      <section className="topology-insertion" aria-label={t.insertTitle}>
        <h2>{t.insertTitle}</h2>
        <label className="topology-field">{t.part}
          <select data-topology-part data-topology-hit disabled={!ready} value={part} onChange={event => {
            setPart(event.target.value as ProductPart | "");
            resetChoice();
          }}>
            <option value="">{t.wire}</option>
            {editableParts.map(value => <option key={value} value={value}>{t.labels[value]}</option>)}
          </select>
        </label>
        <button type="button" data-topology-edit-points data-topology-hit disabled={!ready} aria-pressed={showPoints} onClick={() => {
          setShowPoints(!showPoints);
          resetChoice();
        }}>{t.points}</button>
        <p className="topology-notice" role="status">{selectedPoint ? t.nextPoint : t.firstPoint}</p>
        {selectedPoint && <button type="button" data-topology-hit onClick={resetChoice}>{t.cancel}</button>}
        {selected && selected.kind !== "port" && <button type="button" data-topology-hit onClick={removeSelected}>{t.remove} {selected.id}</button>}
        <div className="topology-history">
          <button type="button" data-topology-undo data-topology-hit disabled={!session.canUndo} onClick={() => restore("undo")}>{t.undo}</button>
          <button type="button" data-topology-redo data-topology-hit disabled={!session.canRedo} onClick={() => restore("redo")}>{t.redo}</button>
          <button type="button" data-topology-export data-topology-hit disabled={!ready} onClick={() => exportDocument(session)}>{t.export}</button>
          <button type="button" data-topology-hit disabled={!ready} onClick={() => file.current?.click()}>{t.import}</button>
        </div>
        {ready && <input ref={file} type="file" hidden accept=".json,application/json" data-topology-import onChange={event => {
          const value = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (value) void upload(value);
        }} />}
        {notice && <p className="topology-notice" role={notice.kind === "error" ? "alert" : "status"}>{notice.message}</p>}
      </section>
    </div>
  </section>;
}
