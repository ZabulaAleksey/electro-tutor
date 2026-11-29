import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { CapacitorGlyph, DiodeGlyph, InductorGlyph, ResistorGlyph, SourceGlyph } from "../engineering/symbols";
import { ZigzagResistors } from "../engineering/symbol-style";
import type { Language } from "../types";
import { circuitCopy } from "./copy";
import { makeCircuitDiagnostic, type CircuitDiagnostic } from "./diagnostic";
import { freeCircuitMode, type CircuitEditorMode, type CircuitGlyph } from "./editor-mode";
import { maxCircuitFileBytes, parseCircuit, serializeCircuit, type CircuitSettings } from "./document";
import { canPlace, defaultBoard, demoDrawing, emptyDrawing, junctionAt, lineDemoDrawing, parts, placeComponent, placeLine, splitWireAt, validPartParameter, type Drawing, type PartKind, type Point } from "./drawing";
import { connectDrawingPoints, copyDetachedDrawingComponent, listDrawingConnectionPoints, removeDrawingDeviceOpen } from "./drawing-point-connection";
import { visibleJunctionIds } from "./topology-junctions";
import { clearGeometry, drawingPorts, optimizeDrawing, optimizeLayout, routeDrawing, type Routing } from "./routing";
import { disconnect, netlist, type Parameter } from "./topology";
import type { OptimizationRequest, OptimizationResult } from "./routing.worker";
import EquivalentCircuit from "./EquivalentCircuit";
import "./circuit-editor.css";

const storageKey = "electrotutor.circuit.v1";
type Snapshot = { drawing: Drawing; routing: Routing; settings: CircuitSettings; title: string };
type Gesture = { pointer: number; component: string | null; connection: string | null; wire: string | null; start: Point; origin: Point };
type EditorConflict = "collision" | "routeError" | "fileError" | "saved" | "sameNetPoint" | "chooseTerminalPoint" | "freeTerminalPoint" | "selectPointHandle";

export type CircuitDocumentChange =
  | Readonly<{ kind: "point-edit" | "import" | "geometry" }>
  | Readonly<{ kind: "detached-copy" | "attach-copy"; componentId: string }>;

function Glyph({ kind, span = 58, closed, reversed, ground, renderGlyph, negativeSource = false }: {
  kind: PartKind; span?: number; closed?: boolean; reversed?: boolean; ground?: boolean; renderGlyph?: CircuitGlyph; negativeSource?: boolean;
}) {
  const modeGlyph = renderGlyph?.({ kind, span, closed, reversed, ground, negativeSource });
  if (modeGlyph) return modeGlyph;
  switch (kind) {
    case "line": return <g>
      <path d={`M${-span / 2} 0H${span / 2}`} stroke="var(--ink)" strokeWidth="1.7" />
      <rect className="network-transmission-stroke" x={-span / 2 + 8} y="-2.6" width={span - 16} height="5.2" fill="var(--ink)" />
    </g>;
    case "r": return <ResistorGlyph x={-29} y={0} />;
    case "l": return <InductorGlyph x={-27} y={0} />;
    case "c": return <CapacitorGlyph x={0} y={0} terminalSpan={54} orientation="horizontal" />;
    case "diode": return <g transform={reversed ? "scale(-1 1)" : undefined}><DiodeGlyph x={-11.5} y={0} /></g>;
    case "power-line": return <path d="M-29 0H29" stroke="var(--ink)" strokeWidth="2.6"/>;
    case "power-transformer": return <g stroke="var(--ink)" fill="none" strokeWidth="1.7">
      <path d="M-29 0H-18M18 0H29"/><circle cx="-8" r="10"/><circle cx="8" r="10"/>
    </g>;
    case "power-load": return <path d="M-24 0H14M4 -6L14 0L4 6" stroke="var(--ink)" strokeWidth="1.8" fill="none"/>;
    case "power-source":
    case "voltage":
    case "current": return <g transform="rotate(-90)"><SourceGlyph x={0} y={0} current={kind === "current"} /></g>;
    case "port":
    case "open": return <g stroke="var(--ink)" strokeWidth="1.7"><path d="M-24 0H-8M8 0H24" />
      <circle cx="-8" cy="0" r="2" fill="var(--white)" /><circle cx="8" cy="0" r="2" fill="var(--white)" /></g>;
    case "bridge": return <g stroke="var(--ink)" strokeWidth="1.7" fill="none"><path d="M-24 0H24" />
      {ground && <path data-symbol="ground" d="M0 0V9M-10 9H10M-6 13H6M-3 17H3" />}</g>;
    case "switch": return <path d={closed ? "M-24 0H24" : "M-24 0H-10L10 -10M10 0H24"}
      stroke="var(--ink)" strokeWidth="1.7" fill="none" />;
  }
}

export type CircuitReading = { voltage: string; current?: string };

export type CircuitBoardExtension = {
  controls?: (drawing: Drawing) => ReactNode;
  inspector?: (drawing: Drawing, selected: string | null) => ReactNode;
  overlay?: (drawing: Drawing) => ReactNode;
  onTap?: (point: Point, drawing: Drawing) => boolean;
  onSelect?: (id: string | null, drawing: Drawing) => void;
  describePart?: (id: string, drawing: Drawing) => {
    "aria-label"?: string; "data-contact"?: string; "data-detached"?: string;
  };
  onCopy?: (id: string, drawing: Drawing, position: Point) => boolean;
  pointMounted?: boolean;
  pointDetachedPlacement?: boolean;
  observedPointEndpoints?: (drawing: Drawing) => readonly string[];
  detachedIds?: readonly string[];
  onCancel?: () => void;
  boardTool?: boolean;
  onBoardClick?: (id: string | null) => void;
  describeWire?: (id: string, drawing: Drawing) => { "data-load-lead"?: number };
  placing?: boolean;
  onHover?: (event: PointerEvent<SVGSVGElement>, point: Point | null) => void;
  groundPart?: (id: string) => boolean;
  partClosed?: (id: string, drawing: Drawing) => boolean | undefined;
  onStroke?: {
    start: (event: PointerEvent<SVGSVGElement>) => void;
    move: (event: PointerEvent<SVGSVGElement>) => void;
    finish: (event: PointerEvent<SVGSVGElement>) => void;
    cancel: (event: PointerEvent<SVGSVGElement>) => void;
  };
};

export default function CircuitEditor({ language, embedded = false, showTitle = true, mode = freeCircuitMode, initial, activeDocument, onCalculate, readings,
  extension, onDocumentChange, onClear, history, initialSelection, afterBoard, inspectOnly = false, selectedComponentId, inspection, diagnostic, diagnosticFocus }: {
  language: Language;
  embedded?: boolean;
  showTitle?: boolean;
  mode?: CircuitEditorMode;
  initial?: string;
  activeDocument?: string;
  onCalculate?: (document: string) => void | false;
  readings?: ReadonlyMap<string, CircuitReading>;
  extension?: CircuitBoardExtension;
  onDocumentChange?: (document: string, change?: CircuitDocumentChange) => boolean;
  onClear?: () => void;
  initialSelection?: string;
  inspectOnly?: boolean;
  inspection?: Snapshot;
  selectedComponentId?: string | null;
  diagnostic?: CircuitDiagnostic;
  diagnosticFocus?: boolean | number;
  afterBoard?: React.ReactNode;
  history?: { back: () => void; forward: () => void; canUndo: boolean; canRedo: boolean };
}) {
  const copy = circuitCopy(language);
  const positionsLocked = mode.lockComponentPositions === true;
  const [editableSnapshot, setSnapshot] = useState<Snapshot>(() => parseCircuit(initial ?? mode.createDefaultDocument()));
  const inspectionSnapshot = useMemo(() => inspectOnly
    ? inspection ?? (activeDocument ? parseCircuit(activeDocument) : null) : null, [inspectOnly, activeDocument, inspection]);
  const snapshot = inspectionSnapshot ?? editableSnapshot;
  const { drawing, routing, settings, title } = snapshot;
  const { width: boardWidth, height: boardHeight } = drawing.board ?? defaultBoard;
  const { grid, showGrid, zigzag, snap: alignToGrid } = settings;
  const importSequence = useRef(0);
  const undo = useRef<typeof snapshot[]>([]);
  const redo = useRef<typeof snapshot[]>([]);
  const [tool, setTool] = useState<PartKind | "junction" | null>(null);
  const [selection, setSelected] = useState<string | null>(initialSelection ?? null);
  const selected = selectedComponentId === undefined ? selection : selectedComponentId;
  const [selectionWire, setSelectionWire] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [ready, setReady] = useState(embedded);
  const [calculated, setCalculated] = useState(() => initial ? { topology: snapshot.drawing.topology, document: initial } : null);
  const [conflict, setConflict] = useState<EditorConflict | null>(null);
  const [parameterError, setParameterError] = useState<{ name: string; label: string; diagnostic: CircuitDiagnostic }>();
  const [lineStart, setLineStart] = useState<Point | null>(null);
  const [firstPoint, setFirstPoint] = useState("");
  const [attachmentId, setAttachmentId] = useState("");
  const attachment = extension?.detachedIds?.includes(attachmentId) ? attachmentId : undefined;
  const [showPoints, setShowPoints] = useState(false);
  const ports = useMemo(() => drawingPorts(drawing), [drawing]);
  const [preview, setPreview] = useState<(Point & { id: string }) | null>(null);
  const previewDrawing = useMemo(() => preview ? { ...drawing, positions: { ...drawing.positions,
    [preview.id]: { ...drawing.positions[preview.id], x: preview.x, y: preview.y },
  } } : null, [drawing, preview]);
  const previewRoutes = useMemo(() => previewDrawing && clearGeometry(previewDrawing)
    ? routeDrawing(previewDrawing, previewDrawing.topology.wires, routing) : null, [previewDrawing, routing]);
  const nets = useMemo(() => netlist(drawing.topology), [drawing.topology]);
  const points = useMemo(() => listDrawingConnectionPoints(drawing, routing), [drawing, routing]);
  const first = points.find(item => item.id === firstPoint);
  const structuralJunctions = useMemo(() => visibleJunctionIds(drawing.topology), [drawing.topology]);
  const connectedEndpoints = useMemo(() => new Set(drawing.topology.wires.flatMap(({ from, to }) => [from, to])), [drawing.topology]);
  const extensionActive = !!extension?.placing || !!extension?.onStroke;
  const pointEditing = !inspectOnly && !extensionActive && tool !== "junction" && tool !== "line";
  useEffect(() => {
    if (!extensionActive) return;
    setFirstPoint("");
    setAttachmentId("");
    setTool(null);
    setLineStart(null);
  }, [extensionActive]);
  const handlesExposed = showPoints || !!tool || !!first || !!attachment;

  function choosePoint(id: string) {
    if (!pointEditing) return;
    const target = points.find(item => item.id === id);
    if (!target) return;
    setSelectionWire(null);
    setConflict(null);
    if (!first) { setFirstPoint(id); return; }
    setFirstPoint("");
    try {
      const result = connectDrawingPoints(drawing, routing, {
        first: first.target, second: target.target, kind: tool ?? undefined, detachedComponentId: attachment,
        grid: alignToGrid ? grid : 1, observedEndpoints: extension?.observedPointEndpoints?.(drawing),
      });
      const change: CircuitDocumentChange = attachment ? { kind: "attach-copy", componentId: attachment } : { kind: "point-edit" };
      if (result.action === "noop" || !commit(result.drawing, result.routing, change)) return;
      if (attachment) setAttachmentId("");
      if (result.componentId) select(result.componentId, result.drawing);
      else if (selected && !result.drawing.positions[selected]) select(null, result.drawing);
      if (tool) setTool(null);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const explanation: Record<string, EditorConflict> = {
        "free-terminal-select-second": "freeTerminalPoint", "select-component-terminal": "chooseTerminalPoint", "same-net-branch": "sameNetPoint",
      };
      setConflict(explanation[code] ?? "routeError");
    }
  }

  function pasteGraphCopy(id: string, origin: Point) {
    const size=drawing.board??defaultBoard;
    const candidates=[80,120,160].flatMap(d=>[[0,d],[0,-d],[d,0],[-d,0],[d,d],[-d,d],[d,-d],[-d,-d]])
      .map(([x,y])=>({point:snap({x:origin.x+x,y:origin.y+y}),base:drawing}));
    if(size.height<=8032){
      const base={...drawing,board:{...size,height:size.height+160}};
      for(const x of [origin.x,100,size.width-100])candidates.push({point:snap({x,y:size.height+65}),base});
    }
    for (const {point,base} of candidates) {
      const board=base.board??defaultBoard;
      if(point.x<40||point.y<40||point.x>board.width-40||point.y>board.height-40||!canPlace(base,point))continue;
      try {
        const next = copyDetachedDrawingComponent(base,id,point);
        const componentId = next.topology.components.at(-1)!.id;
        if (!commit(next, undefined, { kind: "detached-copy", componentId })) continue;
        chooseSharedTool(null);
        select(componentId, next);
        return true;
      } catch {
        return false;
      }
    }
    setConflict("collision");
    return false;
  }

  function commit(next: Drawing, supplied?: Routing, change?: CircuitDocumentChange) {
    if (!clearGeometry(next)) {
      setConflict("collision");
      return false;
    }
    const planned = supplied ?? routeDrawing(next, next.topology.wires, routing);
    if (planned.unrouted.length) {
      setConflict("routeError");
      return false;
    }
    if (next === drawing && planned === routing) return true;
    return record({ ...snapshot, drawing: next, routing: planned }, change);
  }
  function record(next: Snapshot, change?: CircuitDocumentChange) {
    stopOptimization();
    if (onDocumentChange) {
      try {
        const document = serializeCircuit(next.drawing, next.settings, next.title);
        if (onDocumentChange(document, change)) setCalculated({ topology: next.drawing.topology, document });
      } catch {
        setConflict("fileError");
        return false;
      }
    }
    importSequence.current++;
    undo.current = [...undo.current.slice(-79), snapshot];
    redo.current = [];
    setSnapshot(next);
    setConflict(null);
    setParameterError(undefined);
    return true;
  }
  function updateSettings<Setting extends keyof CircuitSettings>(key: Setting, value: CircuitSettings[Setting]) {
    if (settings[key] !== value) record({ ...snapshot, settings: { ...settings, [key]: value } });
  }
  function travel(back: boolean) {
    if (history) {
      chooseTool(null);
      extension?.onCancel?.();
      (back ? history.back : history.forward)();
      return;
    }
    const source = back ? undo.current : redo.current;
    const target = back ? redo.current : undo.current;
    const previous = source.pop();
    if (!previous) return;
    importSequence.current++;
    target.push(snapshot);
    chooseTool(null);
    setSnapshot(previous);
    onDocumentChange?.(serializeCircuit(previous.drawing, previous.settings, previous.title));
  }
  function select(id: string | null, activeDrawing = drawing) {
    if (id !== selected) setParameterError(undefined);
    setSelected(id);
    extension?.onSelect?.(id, activeDrawing);
  }
  function chooseSharedTool(next: typeof tool) {
    if (extensionActive) extension?.onCancel?.();
    chooseTool(next);
  }
  function chooseTool(next: typeof tool) {
    stopOptimization();
    setParameterError(undefined);
    gesture.current = null;
    setPreview(null);
    setTool(next);
    setFirstPoint("");
    setAttachmentId("");
    setShowPoints(false);
    setLineStart(null);
    select(null);
    setSelectionWire(null);
    setConflict(null);
  }
  const drawingLayer = useRef<SVGGElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const touches = useRef(new Map<number, Point>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  function touchDistance() {
    const [first, second] = touches.current.values();
    return first && second ? Math.hypot(first.x - second.x, first.y - second.y) : 0;
  }
  const fileInput = useRef<HTMLInputElement>(null);
  const clipboard = useRef<string | null>(null);
  const confirmClear = useRef<HTMLDialogElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const lastDiagnosticFocus = useRef<boolean | number | undefined>(undefined);
  useEffect(() => {
    if (!diagnosticFocus) { lastDiagnosticFocus.current = undefined; return; }
    if (!ready || !diagnostic || diagnosticFocus === lastDiagnosticFocus.current) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const component = Array.from(viewport.querySelectorAll<SVGGElement>("[data-component-id]"))
      .find(item => diagnostic.elementIds.includes(item.getAttribute("data-component-id") ?? ""));
    const terminal = Array.from(viewport.querySelectorAll<SVGGElement>("[data-circuit-point-terminal]"))
      .find(item => diagnostic.terminalIds.includes(item.getAttribute("data-circuit-point-terminal") ?? ""));
    const target = component ?? terminal;
    if (!target) return;
    lastDiagnosticFocus.current = diagnosticFocus;
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
    target.focus({ preventScroll: true });
  }, [diagnostic, diagnosticFocus, ready]);
  const optimization = useRef<Worker | null>(null);
  const [optimizing, setOptimizing] = useState(false);
  useEffect(() => () => optimization.current?.terminate(), []);
  function stopOptimization() {
    if (!optimization.current) return;
    optimization.current.terminate();
    optimization.current = null;
    setOptimizing(false);
  }
  function optimize(layout: boolean) {
    stopOptimization();
    if (drawing.topology.wires.length <= 12 && drawing.topology.components.length <= 12) {
      const plan = layout ? optimizeLayout(drawing, routing, grid) : { drawing, routing: optimizeDrawing(drawing, routing) };
      commit(plan.drawing, plan.routing);
      return;
    }
    try {
      const worker = new Worker(new URL("./routing.worker.ts", import.meta.url), { type: "module" });
      optimization.current = worker;
      setOptimizing(true);
      worker.onmessage = (event: MessageEvent<OptimizationResult>) => {
        if (optimization.current !== worker) return;
        stopOptimization();
        const result = event.data;
        if ("error" in result) { setConflict("routeError"); return; }
        commit({ ...result.drawing, topology: drawing.topology }, result.routing);
      };
      worker.onerror = () => {
        if (optimization.current !== worker) return;
        stopOptimization();
        setConflict("routeError");
      };
      worker.postMessage({ drawing, routing, grid, layout } satisfies OptimizationRequest);
    } catch {
      stopOptimization();
      setConflict("routeError");
    }
  }
  const zoomAnchor = useRef<{ client: DOMPoint; anchor: DOMPoint } | null>(null);
  useLayoutEffect(() => {
    const container = viewportRef.current;
    const matrix = drawingLayer.current?.getScreenCTM();
    const pending = zoomAnchor.current;
    zoomAnchor.current = null;
    if (!container || !matrix || !pending) return;
    const position = pending.anchor.matrixTransform(matrix);
    container.scrollTo(container.scrollLeft + position.x - pending.client.x,
      container.scrollTop + position.y - pending.client.y);
  }, [zoom]);
  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) {
        if (embedded && event.deltaY && !event.deltaX && !event.shiftKey) {
          event.preventDefault();
          const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 16
            : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? event.deltaY * window.innerHeight : event.deltaY;
          window.scrollBy({ top: delta, behavior: "instant" });
        }
        return;
      }
      event.preventDefault();
      const matrix = drawingLayer.current?.getScreenCTM();
      if (!matrix) return;
      const client = new DOMPoint(event.clientX, event.clientY);
      const anchor = client.matrixTransform(matrix.inverse());
      const next = Math.max(1, Math.min(2.5, zoom * Math.exp(-event.deltaY * .0015)));
      if (next === zoom) return;
      zoomAnchor.current = { client, anchor };
      setZoom(next);
    };
    container.addEventListener("wheel", wheel, { passive: false });
    return () => container.removeEventListener("wheel", wheel);
  }, [embedded, zoom]);
  useEffect(() => {
    if (embedded) return;
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        setSnapshot(parseCircuit(saved));
      }
    } catch {
      setConflict("fileError");
    }
    setReady(true);
  }, [embedded]);

  function serialized() {
    return serializeCircuit(drawing, settings, title);
  }
  function saveLocal() {
    try {
      window.localStorage.setItem(storageKey, serialized());
      setConflict("saved");
    } catch {
      setConflict("fileError");
    }
  }
  function exportFile() {
    try {
      const url = URL.createObjectURL(new Blob([serialized()], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "circuit.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setConflict("fileError");
    }
  }
  async function importFile(file: File) {
    const sequence = ++importSequence.current;
    try {
      if (file.size > maxCircuitFileBytes) throw Error("file-limit");
      const parsed = parseCircuit(await file.text());
      if (sequence !== importSequence.current) return;
      if (record(parsed, { kind: "import" })) chooseTool(null);
    } catch {
      if (sequence === importSequence.current) setConflict("fileError");
    }
  }

  function point(event: PointerEvent<SVGSVGElement>) {
    const matrix = drawingLayer.current?.getScreenCTM();
    if (!matrix) return null;
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x, y };
  }

  function snap(at: Point) {
    const snapAxis = (value: number, max: number) => !alignToGrid ? Math.max(40, Math.min(max - 40, Math.round(value))) : grid * Math.max(
      Math.ceil(40 / grid), Math.min(Math.floor((max - 40) / grid), Math.round(value / grid)),
    );
    return { x: snapAxis(at.x, boardWidth), y: snapAxis(at.y, boardHeight) };
  }

  function start(event: PointerEvent<SVGSVGElement>) {
    if (inspectOnly) {
      gesture.current = null;
      if (event.button !== 0) return;
      const part = (event.target as Element).closest("[data-component-id]")?.getAttribute("data-component-id");
      const start = point(event);
      if (part && start) gesture.current = { pointer: event.pointerId, component: part, connection: null, wire: null, start, origin: start };
      return;
    }
    if (event.pointerType === "touch") {
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.current.size >= 2) {
        event.currentTarget.setPointerCapture(event.pointerId);
        if (!pinch.current) pinch.current = { distance: Math.max(1, touchDistance()), zoom };
        gesture.current = null;
        setPreview(null);
        return;
      }
    }
    if (event.button !== 0 || gesture.current) return;
    const at = point(event);
    if (!at) return;
    stopOptimization();
    const element = event.target as Element;
    if (element.closest("[data-line-start]")) return;
    const connection = element.closest("[data-circuit-point]")?.getAttribute("data-circuit-point") ?? null;
    const wire = element.closest("[data-circuit-wire]")?.getAttribute("data-circuit-wire") ?? null;
    const target = element.closest("[data-component-id]")?.getAttribute("data-component-id") ?? null;
    gesture.current = {
      pointer: event.pointerId, component: target, connection, wire, start: at, origin: target ? drawing.positions[target] : at,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setConflict(null);
    if (target) setSelectionWire(null);
  }

  function drag(event: PointerEvent<SVGSVGElement>) {
    if (inspectOnly) return;
    if (touches.current.has(event.pointerId)) {
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch.current && touches.current.size >= 2) {
        setZoom(Math.max(1, Math.min(2, pinch.current.zoom * touchDistance() / pinch.current.distance)));
        return;
      }
    }
    const held = gesture.current;
    const at = point(event);
    if (!held) extension?.onHover?.(event, at);
    if (positionsLocked || held?.connection || !held?.component || drawing.positions[held.component].pinned || held.pointer !== event.pointerId || !at) return;
    if (Math.hypot(at.x - held.start.x, at.y - held.start.y) < 4) {
      setPreview(null);
      return;
    }
    const destination = snap({ x: held.origin.x + at.x - held.start.x, y: held.origin.y + at.y - held.start.y });
    setPreview(point => point?.id === held.component && point.x === destination.x && point.y === destination.y
      ? point : { id: held.component!, ...destination });
    const id = held.component;
    const candidate = { ...drawing, positions: { ...drawing.positions,
      [id]: { ...drawing.positions[id], ...destination },
    } };
    setConflict(clearGeometry(candidate) ? null : "collision");
  }

  function finish(event: PointerEvent<SVGSVGElement>) {
    if (inspectOnly) {
      const held = gesture.current;
      const at = point(event);
      if (held?.pointer === event.pointerId) gesture.current = null;
      if (held?.pointer === event.pointerId && at && held.component &&
          Math.hypot(at.x - held.start.x, at.y - held.start.y) < 6) select(held.component);
      return;
    }
    const wasPinching = pinch.current !== null;
    releaseTouch(event.pointerId);
    if (wasPinching) return;
    const held = gesture.current;
    const at = point(event);
    if (!held || held.pointer !== event.pointerId) return;
    gesture.current = null;
    setPreview(null);
    if (!at) return;
    const moved = Math.hypot(at.x - held.start.x, at.y - held.start.y) >= 4;
    if (held.connection) {
      if (!moved) choosePoint(held.connection);
      return;
    }
    if (!moved && extension?.onTap?.(at, drawing)) return;
    if (!moved) {
      extension?.onBoardClick?.(held.component);
      if (held.component) select(held.component);
    }
    if (!positionsLocked && held.component && moved && !drawing.positions[held.component].pinned) {
      const id = held.component;
      const destination = snap({ x: held.origin.x + at.x - held.start.x, y: held.origin.y + at.y - held.start.y });
      if (destination.x !== held.origin.x || destination.y !== held.origin.y) {
        commit({ ...drawing, positions: { ...drawing.positions, [id]: { ...drawing.positions[id], ...destination } } });
      }
    }
    if (!held.component && !moved) {
      select(null);
      if (!tool) { setSelectionWire(held.wire); return; }
      const destination = snap(at);
      if (tool === "junction") {
        let location = destination;
        if (held.wire) {
          const path = routing.paths[held.wire];
          const segment = path.slice(1).map((end, i) => [path[i], end]).find(([a, b]) =>
            a.x === b.x ? Math.abs(at.x - a.x) < 8 && destination.y > Math.min(a.y, b.y) && destination.y < Math.max(a.y, b.y) :
              Math.abs(at.y - a.y) < 8 && destination.x > Math.min(a.x, b.x) && destination.x < Math.max(a.x, b.x));
          if (!segment) return setConflict("routeError");
          const [a, b] = segment;
          location = a.x === b.x ? { x: a.x, y: destination.y } : { x: destination.x, y: a.y };
        }
        const blocked = Object.values(drawing.positions).some(p => Math.abs(p.x - location.x) < 40 && Math.abs(p.y - location.y) < 40);
        const coincides = [...ports.values()].some(({ pin }) => pin.x === location.x && pin.y === location.y);
        if (blocked || coincides) return setConflict("collision");
        const next = held.wire ? splitWireAt(drawing, held.wire, location) : junctionAt(drawing, location);
        if (commit(next, undefined, { kind: "point-edit" })) setTool(null);
        return;
      }
      if (tool === "line") {
        if (!lineStart) { setLineStart(destination); return; }
        try {
          const next = placeLine(drawing, lineStart, destination);
          const componentId=next.topology.components.at(-1)!.id;
          const detached=extension?.pointMounted && extension.pointDetachedPlacement;
          if (commit(next, undefined, detached ? {kind:"detached-copy",componentId} : {kind:"point-edit"})) {
            setSelected(componentId);
            setLineStart(null);
          }
        } catch {
          setConflict("routeError");
        }
        return;
      }
      if (first || held.wire) return setConflict("selectPointHandle");
      if (!canPlace(drawing, destination)) return setConflict("collision");
      const next = placeComponent(drawing, tool, destination);
      const componentId = next.topology.components.at(-1)!.id;
      const detached = extension?.pointDetachedPlacement && !!drawing.extension;
      if (detached) next.positions[componentId] = { ...next.positions[componentId], pinned: true };
      if (!commit(next, undefined, detached ? { kind: "detached-copy", componentId } : { kind: "point-edit" })) return;
      setSelected(componentId);
    }
  }

  function releaseTouch(pointer: number) {
    touches.current.delete(pointer);
    if (!touches.current.size) pinch.current = null;
  }

  function cancel(event: PointerEvent<SVGSVGElement>) {
    releaseTouch(event.pointerId);
    if (gesture.current?.pointer !== event.pointerId) return;
    gesture.current = null;
    setPreview(null);
    setConflict(null);
  }

  function rotate() {
    if (!selected) return;
    const current = drawing.positions[selected];
    if (current.pinned) return;
    const rotation=(current.rotation+90)%360;
    const step=alignToGrid?grid:6;
    const offsets=[{x:0,y:0},...[step,2*step,3*step,4*step].flatMap(distance=>[
      {x:0,y:distance},{x:0,y:-distance},{x:distance,y:0},{x:-distance,y:0},
      {x:distance,y:distance},{x:-distance,y:distance},{x:distance,y:-distance},{x:-distance,y:-distance},
    ])];
    const size=drawing.board??defaultBoard;
    for(const offset of offsets){
      const x=current.x+offset.x,y=current.y+offset.y;
      if(x<40||y<40||x>size.width-40||y>size.height-40)continue;
      const next={...drawing,positions:{...drawing.positions,[selected]:{...current,x,y,rotation}}};
      if(!clearGeometry(next))continue;
      const route=routeDrawing(next,next.topology.wires,routing);
      if(!route.unrouted.length){commit(next,route,{kind:"geometry"});return;}
    }
    setConflict("routeError");
  }

  function remove() {
    if (!selected) return;
    try {
      if (commit(removeDrawingDeviceOpen(drawing, selected), undefined, { kind: "point-edit" })) select(null);
    } catch {
      setConflict("routeError");
    }
  }

  const selectedItem = drawing.topology.components.find(item => item.id === selected);
  const parameters = selectedItem ? Object.entries({ ...parts[selectedItem.kind as PartKind].parameters, ...selectedItem.parameters }) : [];
  const activeParameterError = parameterError?.diagnostic.elementIds[0] === selected ? parameterError : undefined;
  function parameterLabel(name: string) {
    return parameters.length === 1 || name === "ohm" ? copy.parameter : copy.parameterLabels[name as keyof typeof copy.parameterLabels];
  }
  function saveParameter(name: string, previous: Parameter, raw: string | boolean): boolean {
    if (!selectedItem) return false;
    const value = typeof raw === "boolean" ? raw : raw.trim() ? Number(raw) : NaN;
    if (typeof value === "number" && !validPartParameter(name, value)) {
      setParameterError({ name, label: parameterLabel(name) ?? name,
        diagnostic: makeCircuitDiagnostic("editor", "invalid-component-parameter", "parameter", "editing", {
          elementIds: [selectedItem.id], measured: Number.isFinite(value) ? value : undefined,
        }),
      });
      return false;
    }
    setParameterError(undefined);
    if (previous === value && Object.hasOwn(selectedItem.parameters, name)) return true;
    return commit({ ...drawing, topology: { ...drawing.topology, components: drawing.topology.components.map(item =>
      item === selectedItem ? { ...item, parameters: { ...item.parameters, [name]: value } } : item) } }, routing);
  }

  const availableParts=mode.availableParts(drawing).filter(kind=>kind!=="bridge"&&kind!=="open");
  if(extension?.pointMounted&&mode.id==="transient-line"&&!availableParts.includes("line")
    &&drawing.topology.components.filter(part=>part.kind==="line").length<6)availableParts.push("line");
  const mainTools = (
    <div className="circuit-toolbar circuit-main-tools" role="group" aria-label={copy.tools}>
      <button type="button" aria-pressed={tool === null && !extensionActive} onClick={() => chooseSharedTool(null)}>{copy.select}</button>
      {availableParts.map(kind =>
        <button type="button" key={kind} data-circuit-tool={kind} aria-pressed={tool === kind}
          onClick={() => chooseSharedTool(kind)}>{copy.kinds[kind]}</button>)}
      {pointEditing && <button type="button" data-circuit-edit-points aria-pressed={showPoints}
        onClick={() => { setFirstPoint(""); setShowPoints(!showPoints); setConflict(null); }}>{copy.showPoints}</button>}
      <button type="button" aria-pressed={tool === "junction"} onClick={() => chooseSharedTool(tool === "junction" ? null : "junction")}>{copy.junction}</button>
      {mode.example ? <button type="button" onClick={() => {
        const demo = parseCircuit(mode.createDefaultDocument());
        if (commit(demo.drawing, demo.routing)) chooseTool(null);
      }}>{mode.example[language]}</button> : <>
      <button type="button" onClick={() => {
        const demo = demoDrawing();
        if (commit(demo, routeDrawing(demo))) chooseTool(null);
      }}>{copy.demo}</button>
      <button type="button" onClick={() => {
        const demo = lineDemoDrawing();
        if (commit(demo, routeDrawing(demo))) chooseTool(null);
      }}>{copy.lineDemo}</button></>}
      <button type="button" disabled={optimizing || !drawing.topology.wires.length}
        onClick={() => optimize(false)}>{copy.optimize}</button>
      {!positionsLocked && <button type="button" disabled={optimizing || !drawing.topology.wires.length}
        onClick={() => optimize(true)}>{copy.arrange}</button>}
      {optimizing && <button type="button" onClick={stopOptimization}>
        {language === "ru" ? "Отменить оптимизацию" : "Скасувати оптимізацію"}
      </button>}
      <button type="button" aria-label={embedded ? language === "ru" ? "Отменить изменение" : "Скасувати зміну" : undefined} disabled={!(history?.canUndo ?? undo.current.length)} onClick={() => travel(true)}>{copy.undo}</button>
      <button type="button" aria-label={embedded ? language === "ru" ? "Повторить изменение" : "Повторити зміну" : undefined} disabled={!(history?.canRedo ?? redo.current.length)} onClick={() => travel(false)}>{copy.redo}</button>
      <button type="button" disabled={!drawing.topology.components.length && !drawing.topology.junctions.length}
        onClick={() => {
          if (onClear) { confirmClear.current?.showModal(); return; }
          if (!window.confirm(copy.confirm)) return;
          if (commit(emptyDrawing())) chooseTool(null); }}>{embedded ? language === "ru" ? "Очистить схему" : "Очистити схему" : copy.clear}</button>
      {onClear && <dialog ref={confirmClear} className="network-clear-dialog">
        <p>{language === "ru" ? "Очистить всю схему? Все размещённые элементы и соединения будут удалены."
          : "Очистити всю схему? Усі розміщені елементи та з’єднання буде видалено."}</p>
        <button type="button" onClick={() => confirmClear.current?.close()}>{language === "ru" ? "Отмена" : "Скасувати"}</button>
        <button type="button" onClick={() => { confirmClear.current?.close(); onClear(); }}>{language === "ru" ? "Очистить" : "Очистити"}</button>
      </dialog>}
    </div>
  );

  return <section className="circuit-editor" data-circuit-editor data-circuit-mode={mode.id} data-embedded={embedded || undefined} data-ready={ready} data-inspect-only={inspectOnly || undefined} data-positions-locked={positionsLocked || undefined} onKeyDown={event => {
    if (inspectOnly) return;
    if (event.key === "Escape") {
      if (first && !extensionActive) { setFirstPoint(""); setConflict(null); }
      else { chooseTool(null); extension?.onCancel?.(); }
    }
    if ((event.ctrlKey || event.metaKey) && !(event.target as Element).closest("input, textarea, [contenteditable]")) {
      const focusedPart = (event.target as Element).closest("[data-component-id]")?.getAttribute("data-component-id");
      if (event.key.toLowerCase() === "c") clipboard.current = focusedPart ?? selected;
      if (event.key.toLowerCase() === "v" && clipboard.current && !extensionActive) {
        const origin = drawing.positions[clipboard.current];
        const copied = origin && (extension?.pointMounted ? pasteGraphCopy(clipboard.current, origin) :
          extension?.onCopy?.(clipboard.current, drawing, snap({ x: origin.x, y: origin.y + 80 })));
        if (copied) event.preventDefault();
      }
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" &&
        !(event.target as Element).closest("input, textarea, [contenteditable]")) {
      event.preventDefault();
      travel(!event.shiftKey);
    }
  }}>
    {inspectOnly ? <h2>{language === "ru" ? "Схема сети" : "Схема мережі"}</h2>
      : embedded ? <h3>{language === "ru" ? "Универсальный редактор схем" : "Універсальний редактор схем"}</h3> : showTitle && <h1>{copy.title}</h1>}
    {extension?.controls?.(drawing)}
    {!inspectOnly && !embedded && mainTools}
    <div ref={viewportRef} className="circuit-viewport" data-circuit-nets={JSON.stringify(nets)}>
      <svg data-circuit-board data-network-canvas={embedded || undefined} data-zoom={zoom} data-placing={tool !== null || extension?.placing || undefined} aria-label={copy.board}
        viewBox={`0 0 ${boardWidth} ${boardHeight}`} preserveAspectRatio="xMinYMin meet" style={{ width: `${zoom * 100}%` }}
        onPointerDown={extension?.onStroke?.start ?? start}
        onPointerMove={extension?.onStroke?.move ?? drag}
        onPointerLeave={event => extension?.onHover?.(event, null)}
        onPointerUp={extension?.onStroke?.finish ?? finish}
        onPointerCancel={extension?.onStroke?.cancel ?? cancel}
        onLostPointerCapture={extension?.onStroke?.cancel ?? cancel}>
        <defs><pattern id="circuit-grid" width={grid} height={grid} patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r=".7" fill="#a6b4c4" />
        </pattern></defs>
        <g ref={drawingLayer} className={embedded ? "network-schematic-drawing" : undefined}>
          {lineStart && <circle cx={lineStart.x} cy={lineStart.y} r="5" fill="#117bb1" />}
          {showGrid && <rect width={boardWidth} height={boardHeight} fill="url(#circuit-grid)" />}
          {drawing.topology.wires.map(({ id, from, to }) => {
            const points = previewRoutes?.paths[id] ?? routing.paths[id];
            return points && <polyline key={id} data-circuit-wire={id}
              data-wire-endpoint={[from, to].find(value => value.includes(":"))} data-wire-selected={selectionWire === id}
              role={inspectOnly?undefined:"button"} tabIndex={inspectOnly?undefined:0}
              aria-label={inspectOnly?undefined:(language==="ru"?"Провод ":"Провід ")+id}
              onKeyDown={event=>{
                if(inspectOnly||event.key!=="Enter"&&event.key!==" ")return;
                event.preventDefault();
                chooseSharedTool(null);
                select(null);
                setSelectionWire(id);
              }}
              {...extension?.describeWire?.(id, drawing)} points={points.map(p => p.x + "," + p.y).join(" ")} />;
          })}
          <ZigzagResistors.Provider value={zigzag}>
            {drawing.topology.components.map(item => {
              const { rotation, span, ...stored } = drawing.positions[item.id];
              const reading = calculated?.topology === drawing.topology && calculated.document === activeDocument ? readings?.get(item.id) : undefined;
              const { x, y } = preview?.id === item.id ? preview : stored;
              const closed = extension?.partClosed?.(item.id, drawing) ?? (item.kind === "switch" ? item.parameters.closed === true : undefined);
              return <g key={item.id} data-component-id={item.id}
                data-circuit-diagnostic-element={(diagnostic?.severity === "error" && diagnostic.elementIds.includes(item.id)
                  || activeParameterError?.diagnostic.elementIds.includes(item.id)) || undefined}
                data-rotation={rotation} data-closed={closed}
                data-line-section={item.kind === "line" ? item.id : undefined}
                role="button" tabIndex={0} aria-label={item.kind === "line" ? item.id + (language === "ru" ? " · линия" : " · лінія") : item.id}
                onKeyDown={event => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault(); select(item.id);
                  }
                }}
                {...extension?.describePart?.(item.id, drawing)}
                transform={`translate(${x} ${y})`} className={selected === item.id ? "circuit-selected" : undefined}>
                <rect x="-36" y="-29" width="72" height="58" rx="8" className="circuit-component-hit"
                  style={item.kind==="open"&&nets.some(net=>item.terminals.every(pin=>net.includes(pin)))?{pointerEvents:"none"}:undefined} />
                <g transform={`rotate(${rotation})`} data-line-angle={item.kind === "line" ? rotation : undefined}><Glyph kind={item.kind as PartKind} span={span} ground={extension?.groundPart?.(item.id)} closed={closed}
                  reversed={item.parameters.reversed === true} renderGlyph={mode.renderGlyph}
                  negativeSource={Number(item.parameters.voltageV ?? item.parameters.currentA ?? 0) < 0} /></g>
                <text x="0" y="-25" textAnchor="middle">{item.id}</text>
                {reading && <text data-circuit-reading={item.id} x="0" y="31" textAnchor="middle">
                  {reading.current ? `${reading.voltage} · ${reading.current}` : reading.voltage}
                </text>}
              </g>;
            })}
          </ZigzagResistors.Provider>
          {!preview && !extension?.placing && !extension?.onStroke && [...structuralJunctions].map(id => {
            const pin = ports.get(id)?.pin;
            return pin && <circle key={id} data-circuit-junction={id} className="circuit-structural-point"
              cx={pin.x} cy={pin.y} r="3" pointerEvents="none" />;
          })}
          {extension?.overlay?.(drawing)}
          {pointEditing && !preview && points.map(({ id, netId, target, marker }) => {
            const endpoint = target.kind === "terminal" ? target.terminalId : target.kind === "junction" ? target.junctionId : undefined;
            if (attachment && target.kind === "terminal" && ports.get(target.terminalId)?.owner === attachment) return null;
            const affected = target.kind === "terminal" && diagnostic?.severity === "error" && diagnostic.terminalIds.includes(target.terminalId);
            if (!handlesExposed && !affected && (!endpoint || connectedEndpoints.has(endpoint) && !structuralJunctions.has(endpoint))) return null;
            const chosen = first?.id === id;
            const available = !first || chosen || netId !== first.netId;
            const label = `${target.kind === "terminal" ? copy.terminal : target.kind === "junction" ? copy.junction : copy.wire} ${endpoint ?? (target.kind === "wire" ? target.wireId : "")}`;
            return <g key={id} className="circuit-pin" role="button" tabIndex={0} aria-label={label} aria-pressed={chosen}
              data-circuit-point={id} data-circuit-point-terminal={target.kind === "terminal" ? target.terminalId : undefined}
              data-circuit-terminal={endpoint} data-circuit-point-selected={chosen || undefined}
              data-circuit-diagnostic-terminal={affected || undefined}
              data-circuit-point-available={available || undefined}
              onKeyDown={event => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  event.stopPropagation();
                  choosePoint(id);
                }
              }}>
              <title>{label}</title>
              <circle cx={marker.x} cy={marker.y} r="10" fill="transparent" />
              <circle cx={marker.x} cy={marker.y} r="3.5" className="circuit-point-dot" pointerEvents="none" />
            </g>;
          })}
        </g>
      </svg>
    </div>
    {afterBoard}
    {!inspectOnly && embedded && mainTools}
    {extension?.inspector?.(drawing, selected)}
    {!inspectOnly && <div className="circuit-toolbar circuit-file-tools">
      {!embedded && <button type="button" onClick={saveLocal}>{copy.save}</button>}
      {onCalculate && <button type="button" onClick={() => {
        try {
          const document = serialized();
          if (onCalculate(document) === false) return;
          setCalculated({ topology: drawing.topology, document });
        } catch {
          setConflict("fileError");
        }
      }}>{copy.calculate}</button>}
      <button type="button" onClick={exportFile}>{copy.exportFile}</button>
      <button type="button" onClick={() => fileInput.current?.click()}>{copy.importFile}</button>
      <input hidden ref={fileInput} aria-label={copy.importFile} type="file" accept="application/json,.json"
        onChange={event => {
          const file = event.currentTarget.files?.item(0);
          event.currentTarget.value = "";
          if (file) void importFile(file);
        }} />
    </div>}
    <div className="circuit-toolbar circuit-view-controls">
      {embedded && <button type="button" onClick={() => {setZoom(1);viewportRef.current?.scrollTo(0,0);}}>
        {language === "ru" ? "Показать всю схему" : "Показати всю схему"}
      </button>}
      <button type="button" aria-label={copy.zoomOut} disabled={zoom <= 1} onClick={() => setZoom(zoom / 1.25)}>−</button>
      <button type="button" aria-label={copy.zoomIn} disabled={zoom >= 1.95} onClick={() => setZoom(zoom * 1.25)}>+</button>
      {!inspectOnly && <><label>{copy.grid} <select value={grid} onChange={event => updateSettings("grid", Number(event.target.value))}>
        <option value={5}>5</option><option value={10}>10</option><option value={20}>20</option>
      </select></label>
      <label><input type="checkbox" checked={alignToGrid} onChange={event => updateSettings("snap", event.target.checked)} /> {copy.snap}</label>
      <label><input type="checkbox" checked={showGrid} onChange={event => updateSettings("showGrid", event.target.checked)} /> {copy.showGrid}</label>
      {embedded ? <label>{language === "ru" ? "УГО резисторов" : "УГП резисторів"} <select value={zigzag ? "ansi" : "iec"}
        onChange={event => updateSettings("zigzag", event.target.value === "ansi")}>
        <option value="iec">IEC</option><option value="ansi">ANSI</option>
      </select></label> : <label><input type="checkbox" checked={zigzag} onChange={event => updateSettings("zigzag", event.target.checked)} /> {copy.zigzag}</label>}</>}
    </div>
    {!inspectOnly && <div className="circuit-toolbar circuit-selection">
      <label>{copy.select} <select aria-label={copy.select} value={selected ?? ""} onChange={event => { setSelectionWire(null); select(event.target.value || null); }}>
        <option value="">—</option>
        {drawing.topology.components.map(item => <option value={item.id} key={item.id}>{item.id}</option>)}
      </select></label>
      {parameters.map(([name, value]) => typeof value === "boolean" ? <label key={selected + name}>
        <input type="checkbox" checked={value} onChange={event => saveParameter(name, value, event.target.checked)} /> {name === "closes" ? copy.closes : name === "reversed" ? copy.reversed : copy.closed}
      </label> : <form key={selected + name} onSubmit={event => {
        event.preventDefault();
        event.currentTarget.querySelector<HTMLInputElement>("input[name=nominal]")?.blur();
      }}>
        <label>{parameterLabel(name)}
          <input key={String(value)} name="nominal" type="number" step="any"
            defaultValue={String(value)} aria-invalid={activeParameterError?.name === name || undefined}
            onChange={() => { if (activeParameterError?.name === name) setParameterError(undefined); }}
            onBlur={event => {
              if (!saveParameter(name, value, event.target.value)) event.currentTarget.value = String(value);
            }} />
        </label>
      </form>)}
      {selectionWire && <button type="button" onClick={() => {
        if (commit({ ...drawing, topology: disconnect(drawing.topology, selectionWire) }, undefined, { kind: "point-edit" })) setSelectionWire(null);
      }}>{copy.remove} {selectionWire}</button>}
      {selected && extension?.detachedIds?.includes(selected) && <button type="button" data-circuit-attach-detached
        aria-pressed={attachment === selected} onClick={() => {
          chooseSharedTool(null);
          if (attachment !== selected) { setAttachmentId(selected); setSelected(selected); }
        }}>{language === "ru" ? "Подключить" : "Приєднати"}</button>}
      {selected && selectedItem && <><button type="button" disabled={drawing.positions[selected].pinned} onClick={rotate}>{copy.rotate}</button>
        {!positionsLocked && <button type="button" aria-pressed={!!drawing.positions[selected].pinned} onClick={() => {
          const p = drawing.positions[selected];
          commit({ ...drawing, positions: { ...drawing.positions, [selected]: { ...p, pinned: !p.pinned } } }, routing);
        }}>{copy.pin}</button>}
        <button type="button" onClick={remove}>{copy.remove}</button></>}
    </div>}
    {!inspectOnly && mode.id !== "power-system" && <EquivalentCircuit drawing={drawing} language={language} modeId={mode.id}
      renderCircuit={document => <CircuitEditor language={language} embedded inspectOnly activeDocument={document} />} />}
    {pointEditing && first && <div className="circuit-toolbar">
      <button type="button" onClick={() => { setFirstPoint(""); setConflict(null); }}>{copy.cancelPoints}</button>
    </div>}
    {activeParameterError && <p className="circuit-message" role="alert" data-circuit-diagnostic={activeParameterError.diagnostic.code}>
      {copy.invalidParameter(selected!, activeParameterError.label, activeParameterError.diagnostic.measured)}
    </p>}
    <p className="circuit-message" role="status">{conflict ? copy[conflict] : first ? copy.selectEnd :
      tool === "line" ? lineStart ? copy.selectEnd : copy.selectStart :
        pointEditing && handlesExposed ? copy.selectStart : drawing.topology.components.length ? "" : copy.blank}</p>
  </section>;
}
