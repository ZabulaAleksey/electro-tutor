import { defaultBoard, makeDrawingComponent, type Drawing, type PartKind, type Placement, type Point } from "./drawing";
import { addComponent, netlist, removeComponent } from "./topology";
import { clearGeometry, drawingPorts, routeDrawing, type Routing } from "./routing";
import { componentsAffectedByConnection, normalizeEditableRlc } from "./topology-edit-reduction";
import {
  connectTopologyPoints, listTopologyConnectionPoints, removeOpenTopologyDevice, topologyConnectionPointId,
  type TopologyConnectionPoint, type TopologyConnectionTarget, type TopologyPointConnection,
} from "./topology-point-connection";

type DrawingConnectionPoint = TopologyConnectionPoint & Readonly<{ anchor: Point; marker: Point; direction: Point }>;
type DrawingConnectionRequest = Readonly<{
  first: TopologyConnectionTarget;
  second: TopologyConnectionTarget;
  kind?: PartKind;
  detachedComponentId?: string;
  grid?: number;
  normalize?: boolean;
  observedEndpoints?: readonly string[];
}>;

type ConnectionResult = {
  drawing: Drawing;
  routing: Routing;
  componentId?: string;
  action: TopologyPointConnection["action"];
};

function delta(a: Point, b: Point): Point {
  return { x: b.x - a.x, y: b.y - a.y };
}

function axisOf(a: Point, b: Point): Point {
  const { x, y } = delta(a, b);
  return Math.abs(x) >= Math.abs(y) ? { x: Math.sign(x) || 1, y: 0 } : { x: 0, y: Math.sign(y) };
}

function add(point: Point, direction: Point, length: number): Point {
  return { x: point.x + direction.x * length, y: point.y + direction.y * length };
}

const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function listDrawingConnectionPoints(drawing: Drawing, routing: Routing): readonly DrawingConnectionPoint[] {
  const ports = drawingPorts(drawing);
  const sources = listTopologyConnectionPoints(drawing.topology);
  const board = drawing.board ?? defaultBoard;
  const placed: DrawingConnectionPoint[] = [];
  // The transparent hit area in CircuitEditor has radius 10 in SVG coordinates.
  // Keep each selectable marker distinct without moving its electrical anchor.
  const markerSpacing = 22;
  const available = ({ x, y }: Point) => x >= 10 && x <= board.width - 10 && y >= 10 && y <= board.height - 10
    && placed.every(({ marker }) => Math.hypot(x - marker.x, y - marker.y) >= markerSpacing);
  const around = (anchor: Point) => [1, 2, 3].flatMap(distance =>
    [[1, 0], [0, 1], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]
      .map(([x, y]) => add(anchor, { x, y }, distance * markerSpacing)));
  function conductorMarkers(id: string, anchor: Point): Point[] {
    return drawing.topology.wires.flatMap(wire => {
      const path = routing.paths[wire.id];
      if (!path || wire.from !== id && wire.to !== id) return [];
      const outward = wire.from === id ? path : path.toReversed();
      return outward.slice(1).flatMap((next, index) => {
        const start = outward[index];
        const span = Math.abs(next.x - start.x) + Math.abs(next.y - start.y);
        const direction = axisOf(start, next);
        return [markerSpacing, 2 * markerSpacing].map(distance => add(start, direction, Math.min(distance, span)));
      }).filter(point => Math.hypot(point.x - anchor.x, point.y - anchor.y) <= 3 * markerSpacing);
    }).toSorted((a, b) => Math.hypot(a.x - anchor.x, a.y - anchor.y) - Math.hypot(b.x - anchor.x, b.y - anchor.y));
  }

  for (const point of sources) {
    const { target } = point;
    if (target.kind === "wire") continue;
    const id = target.kind === "terminal" ? target.terminalId : target.junctionId;
    const port = ports.get(id);
    if (!port) continue;
    const direction = port.owner ? axisOf(port.pin, port.escape) : { x: 0, y: 0 };
    const preferred = port.owner ? add(port.pin, direction, 7) : port.pin;
    const marker = available(preferred) ? preferred :
      conductorMarkers(id, port.pin).find(available) ?? around(port.pin).find(available) ?? preferred;
    placed.push({ ...point, anchor: port.pin, marker, direction });
  }
  for (const point of sources) {
    if (point.target.kind !== "wire") continue;
    const path = routing.paths[point.target.wireId];
    if (!path?.length) continue;
    const segments = path.slice(1).map((to, index) => {
      const from = path[index];
      return { from, to, length: Math.abs(to.x - from.x) + Math.abs(to.y - from.y) };
    }).sort((a, b) => b.length - a.length);
    for (const { from, to, length } of segments) {
      if (length < 18) break;
      const axis = axisOf(from, to);
      const anchor = [0.5, 0.3, 0.7].map(fraction => add(from, axis, fraction * length)).find(({ x, y }) =>
        x >= 40 && x <= board.width - 40 && y >= 40 && y <= board.height - 40
        && available({ x, y }));
      if (!anchor) continue;
      placed.push({ ...point, anchor, marker: anchor, direction: axis });
      break;
    }
  }
  return placed;
}

function restrictGeometry(drawing: Drawing, topology: Drawing["topology"],
  junctions: Readonly<Record<string, Point>> = {}): Drawing {
  const ports = drawingPorts(drawing);
  return {
    ...drawing, topology,
    positions: Object.fromEntries(topology.components.flatMap(({ id }) => drawing.positions[id] ? [[id, drawing.positions[id]]] : [])),
    junctionPositions: Object.fromEntries(topology.junctions.map(id => [id, junctions[id] ?? ports.get(id)!.pin])),
  };
}

const copyableKinds = new Set<string>(["r", "l", "c", "voltage", "current", "switch", "diode"]);

export function copyDetachedDrawingComponent(drawing: Drawing, id: string, point: Point): Drawing {
  const source = drawing.topology.components.find(part => part.id === id);
  const placement = drawing.positions[id];
  if (!source || !copyableKinds.has(source.kind) || !placement) throw Error("unsupported-copy-component");
  const part = { ...makeDrawingComponent(drawing, source.kind as PartKind), parameters: { ...source.parameters } };
  return {
    ...drawing, topology: addComponent(drawing.topology, part),
    positions: { ...drawing.positions, [part.id]: { ...point, rotation: placement.rotation } },
  };
}

export function removeDrawingDeviceOpen(drawing: Drawing, id: string): Drawing {
  const topology = removeOpenTopologyDevice(drawing.topology, id);
  if (topology === drawing.topology) return drawing;
  const next = restrictGeometry(drawing, topology);
  return drawing.equivalents ? { ...next, equivalents: drawing.equivalents.filter(item => item.componentId !== id) } : next;
}

function positionsNear(center: Point, direction: Point, grid: number): Placement[] {
  const rotation = direction.x ? direction.x === 1 ? 0 : 180 : direction.y === 1 ? 90 : 270;
  const flank = { x: -direction.y, y: direction.x };
  const lanes = [0, 64, -64, 112, -112, 164, -164];
  return lanes.flatMap(lane => [0, 52, -52].map(offset => {
    const { x, y } = add(add(center, flank, lane), direction, offset);
    return { x: Math.round(x / grid) * grid, y: Math.round(y / grid) * grid, rotation };
  }));
}

export function connectDrawingPoints(drawing: Drawing, routing: Routing, request: DrawingConnectionRequest): ConnectionResult {
  const { first, second, kind, detachedComponentId, grid = 1, normalize = true, observedEndpoints = [] } = request;
  if (kind === "line") throw Error("line-two-blank-points");
  const detached = detachedComponentId ? drawing.topology.components.find(part => part.id === detachedComponentId) : undefined;
  if (detachedComponentId && (!detached || kind || drawing.topology.wires.some(wire =>
    detached.terminals.includes(wire.from) || detached.terminals.includes(wire.to)))) throw Error("invalid-detached-component");
  const component = detached ?? (kind ? makeDrawingComponent(drawing, kind) : undefined);
  const base = detached ? removeComponent(drawing.topology, detached.id) : drawing.topology;
  const result = connectTopologyPoints(base, { first, second, component });
  if (result.action === "noop") return { drawing, routing, action: "noop" };
  const points = new Map(listDrawingConnectionPoints(drawing, routing).map(item => [item.id, item]));
  const a = points.get(topologyConnectionPointId(first)), b = points.get(topologyConnectionPointId(second));
  if (!a || !b) throw Error("missing-point-geometry");
  const newJunctions = Object.fromEntries(result.taps.map(({ wireId, junctionId }) => [junctionId, points.get("wire:" + wireId)!.anchor]));
  const reduction = normalize ? normalizeEditableRlc(result.topology, {
    observedEndpoints, brokenWires: [], equivalents: drawing.equivalents ?? [], boundaryEndpoints: result.branchBoundaries,
    affectedComponentIds: component ? new Set([component.id]) : componentsAffectedByConnection(drawing.topology, result.topology),
  }) : undefined;
  const topology = reduction?.topology ?? result.topology;
  if (topology.components.length > 100 || topology.junctions.length > 80 || topology.wires.length > 128) {
    throw Error("document-limit");
  }
  const draft = restrictGeometry(drawing, topology, newJunctions);
  const equivalents = reduction?.equivalents ?? drawing.equivalents;
  if (equivalents?.length || drawing.equivalents) draft.equivalents = equivalents;
  const activeComponent = component && topology.components.some(({ id }) => id === component.id) ? component : undefined;

  function build(next: Drawing): ConnectionResult | undefined {
    if (!clearGeometry(next)) return;
    const nextRouting = routeDrawing(next, next.topology.wires, routing);
    if (nextRouting.unrouted.length) return;
    return { drawing: next, routing: nextRouting, action: result.action, componentId: activeComponent?.id };
  }

  if (!activeComponent) {
    const committed = build(draft);
    if (committed) return committed;
    throw Error("no-routable-placement");
  }
  if (detached) {
    const preservedPlacement = build(draft);
    if (preservedPlacement) return preservedPlacement;
  }
  const rawBoard = drawing.board ?? defaultBoard;
  let center = midpoint(a.anchor, b.anchor);
  let direction = axisOf(a.anchor, b.anchor);
  const layouts = [draft];
  if (result.action === "series" && first.kind === "terminal") {
    const firstLead = activeComponent.terminals[0];
    const directsOut = result.topology.wires.some(({ from, to }) =>
      from === first.terminalId && to === firstLead || from === firstLead && to === first.terminalId);
    direction = directsOut ? a.direction : { x: -a.direction.x, y: -a.direction.y };
    center = add(a.anchor, a.direction, 48);

    // An archived junction can coincide with the terminal escape while they
    // belong to one net. Once split, that junction blocks the other net's
    // first conductor segment. Give only that junction enough room to route.
    const { pin, escape } = drawingPorts(drawing).get(first.terminalId)!;
    const selectedNet = new Set(netlist(topology).find(net => net.includes(first.terminalId)));
    const obstructing = Object.entries(draft.junctionPositions).filter(([id, point]) => !selectedNet.has(id)
      && point.x >= Math.min(pin.x, escape.x) - 2 && point.x <= Math.max(pin.x, escape.x) + 2
      && point.y >= Math.min(pin.y, escape.y) - 2 && point.y <= Math.max(pin.y, escape.y) + 2);
    if (obstructing.length) {
      const side = { x: -a.direction.y, y: a.direction.x };
      for (const offset of [18, 28, 42]) {
        for (const bearing of [a.direction, side, { x: -side.x, y: -side.y }]) {
          const moved = obstructing.map(([id, point]) => [id, add(point, bearing, offset)] as const);
          if (moved.some(([, point]) => point.x < 40 || point.y < 40
            || point.x > rawBoard.width - 40 || point.y > rawBoard.height - 40)) continue;
          layouts.push({ ...draft, junctionPositions: { ...draft.junctionPositions, ...Object.fromEntries(moved) } });
        }
      }
    }
  }
  const expanded = { width: Math.min(4096, rawBoard.width + 192), height: Math.min(8192, rawBoard.height + 192) };
  for (const size of [rawBoard, expanded]) {
    const positions = positionsNear(center, direction, grid);
    for (const layout of layouts) for (const position of positions) {
      if (position.x < 40 || position.y < 40 || position.x > size.width - 40 || position.y > size.height - 40) continue;
      const next = { ...layout, positions: { ...layout.positions, [activeComponent.id]: position },
        ...(size === rawBoard ? {} : { board: size }) };
      const committed = build(next);
      if (committed) return committed;
    }
  }
  throw Error("no-routable-placement");
}
