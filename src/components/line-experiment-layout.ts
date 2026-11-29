import { layoutTopology, type Point, type TopologyLayout } from "../circuit/topology-layout";
import type { TopologyLabDocument } from "../circuit/topology-session";
import { netlist, removeDevicePreservingNets, type CircuitComponent, type CircuitTopology } from "../circuit/topology";
import type { SchematicGeometry } from "../circuit/schematic-geometry";

type Rotation = 0 | 90 | -90 | 180;
export type LineLayout = TopologyLayout & {
  rotations: ReadonlyMap<string, Rotation>;
  returnY?: number;
  append: Point;
  appendEndpoint?: string;
};

const upper = 106;
const lower = 254;
const terminalOffset = 52;

function samePoint(a: Point, b: Point) {
  return a.x === b.x && a.y === b.y;
}

function loopLayout({ topology }: TopologyLabDocument): LineLayout | undefined {
  // A simple source / line cascade / shunt loop has a conventional two-wire
  // drawing. Branched and disconnected graphs use the general topology layout.
  const membership = new Map(netlist(topology).flatMap((net, index) => net.map(id => [id, index] as const)));
  const components = topology.components;
  const lines = components.filter(part => part.kind === "line");
  const separateReturn = lines.some(part => part.terminals.length === 4);
  if (separateReturn && lines.some(part => part.terminals.length !== 4)) return;
  const source = components.find(part => part.kind === "current" || part.kind === "voltage");
  if (!source || topology.junctions.length || components.length < 3) return;
  const terminal = (part: CircuitComponent, index: number) => membership.get(part.terminals[index]);
  const inNet = terminal(source, 0);
  const returnNet = terminal(source, 1);
  if (inNet === returnNet) return;

  const path: Array<{ part: CircuitComponent; reversed: boolean }> = [];
  const visited = new Set([source.id]);
  const signalNets = new Set([inNet]);
  let right = inNet;
  while (separateReturn || right !== returnNet) {
    const next = components.filter(part => !visited.has(part.id) && (terminal(part, 0) === right || terminal(part, 1) === right));
    if (separateReturn && next.length === 0) break;
    if (next.length !== 1) return;
    const part = next[0];
    const reversed = terminal(part, 1) === right;
    path.push({ part, reversed });
    visited.add(part.id);
    right = terminal(part, reversed ? 0 : 1);
    if (separateReturn && signalNets.has(right)) return;
    signalNets.add(right);
  }
  const loadEntry = path.at(-1);
  const upperPath = path.slice(0, -1);
  if (visited.size !== components.length || !loadEntry || !upperPath.some(entry => entry.part.kind === "line")
    || loadEntry.part.kind === "line" || upperPath.some(({ part }) => part.kind === "current" || part.kind === "voltage")) return;

  const returnNets = new Set([returnNet]);
  if (separateReturn) {
    let precedingReturn = returnNet;
    for (const { part, reversed } of upperPath) {
      if (part.kind !== "line") continue;
      const inputReturn = terminal(part, reversed ? 3 : 2);
      const outputReturn = terminal(part, reversed ? 2 : 3);
      if (inputReturn !== precedingReturn || returnNets.has(outputReturn)) return;
      returnNets.add(outputReturn);
      precedingReturn = outputReturn;
    }
    if (right !== precedingReturn || [...returnNets].some(net => net !== right && signalNets.has(net))) return;
  }

  const firstX = 69;
  const load = loadEntry.part;
  const loadX = 150 + upperPath.length * 146;
  const middle = (upper + lower) / 2;
  const placements = [
    { id: source.id, x: firstX, y: middle },
    ...upperPath.map(({ part }, index) => ({ id: part.id, x: 176 + index * 146, y: upper })),
    { id: load.id, x: loadX, y: middle },
  ];
  const rotations = new Map<string, Rotation>([[source.id, 90], [load.id, loadEntry.reversed ? -90 : 90]]);
  const endpoints = new Map<string, Point>();
  function vertical(part: CircuitComponent, x: number, reversed: boolean) {
    endpoints.set(part.terminals[reversed ? 1 : 0], { x, y: middle - terminalOffset });
    endpoints.set(part.terminals[reversed ? 0 : 1], { x, y: middle + terminalOffset });
  }
  vertical(source, firstX, false);
  vertical(load, loadX, loadEntry.reversed);
  for (const [index, { part, reversed }] of upperPath.entries()) {
    const { x } = placements[index + 1];
    if (reversed) rotations.set(part.id, 180);
    endpoints.set(part.terminals[reversed ? 1 : 0], { x: x - terminalOffset, y: upper });
    endpoints.set(part.terminals[reversed ? 0 : 1], { x: x + terminalOffset, y: upper });
    if (part.kind === "line" && separateReturn) {
      endpoints.set(part.terminals[reversed ? 3 : 2], { x: x - terminalOffset, y: lower });
      endpoints.set(part.terminals[reversed ? 2 : 3], { x: x + terminalOffset, y: lower });
    }
  }

  const wires = topology.wires.map(({ id, from, to }) => {
    const a = endpoints.get(from)!;
    const b = endpoints.get(to)!;
    const lane = returnNets.has(membership.get(from)) ? lower : upper;
    const points = a.y === b.y && a.y === upper ? [a, b] : [a, { x: a.x, y: lane }, { x: b.x, y: lane }, b];
    return { id, points: points.filter((point, index) => index === 0 || !samePoint(point, points[index - 1])) };
  });
  const anchors = new Map(placements.map(({ id, x, y }) =>
    [id, { left: { x, y: y - 60 }, right: { x, y: y + 60 } }] as const));
  const end = upperPath.findLast(({ part }) => part.kind === "line");
  return { width: loadX + 69, height: 294, returnY: lower, append: { x: loadX, y: 42 },
    appendEndpoint: end?.part.terminals[end.reversed ? 0 : 1],
    components: placements, junctions: [], wires, endpoints, anchors, rotations };
}

/** Give a four-terminal cascade a shared pair of rails across a series/parallel output load. */
function parallelPhysicalLoadLayout(document: TopologyLabDocument): LineLayout | undefined {
  const { topology } = document;
  const lines = topology.components.filter(part => part.kind === "line");
  if (!lines.length || lines.some(part => part.terminals.length !== 4) || topology.junctions.length) return;
  const loadKinds = new Set(["r", "l", "c", "diode", "switch"]);
  const devices = topology.components.filter(part => loadKinds.has(part.kind));
  const membership = new Map(netlist(topology).flatMap((net, index) => net.map(id => [id, index] as const)));
  const terminalNet = (part: CircuitComponent, index: number) => membership.get(part.terminals[index]);
  const branchesFrom = (signal: number, reference: number) => {
    const starts = devices.filter(part => part.terminals.some(id => membership.get(id) === signal));
    if (starts.length < 2) return;
    const used = new Set<CircuitComponent>();
    const paths = [];
    for (const first of starts) {
      let part = first, net = signal;
      const path = [];
      for (;;) {
        if (used.has(part)) return;
        used.add(part);
        const reversed = terminalNet(part, 1) === net;
        path.push({ part, reversed });
        net = terminalNet(part, reversed ? 0 : 1)!;
        if (net === reference) break;
        if (net === signal) return;
        const next = devices.filter(candidate => candidate !== part && candidate.terminals.some(id => membership.get(id) === net));
        if (next.length !== 1) return;
        part = next[0];
      }
      paths.push(path);
    }
    const firstDirect = paths.findIndex(path => path.length === 1);
    if (firstDirect < 0) return;
    const [direct] = paths.splice(firstDirect, 1);
    return { direct: direct[0], paths };
  };

  for (const line of lines) for (const index of [1, 0]) {
    const signal = terminalNet(line, index)!;
    const reference = terminalNet(line, index + 2)!;
    if (signal === reference) continue;
    const loads = branchesFrom(signal, reference);
    if (!loads) continue;
    const remaining = loads.paths.flat().reduce((graph, { part }) => removeDevicePreservingNets(graph, part.id), topology);
    const base = loopLayout({ ...document, topology: remaining });
    if (!base || base.appendEndpoint !== line.terminals[index]) continue;
    const rotations = new Map(base.rotations);
    const endpoints = new Map(base.endpoints);
    const components = [...base.components];
    const { part: direct, reversed } = loads.direct;
    const firstPosition = components.findIndex(item => item.id === direct.id);
    const startX = components[firstPosition].x;
    function vertical(part: CircuitComponent, reverse: boolean, x: number) {
      const y = upper + terminalOffset;
      rotations.set(part.id, reverse ? -90 : 90);
      endpoints.set(part.terminals[reverse ? 1 : 0], { x, y: upper });
      endpoints.set(part.terminals[reverse ? 0 : 1], { x, y: y + terminalOffset });
      return { id: part.id, x, y };
    }
    components[firstPosition] = vertical(direct, reversed, startX);
    let x = startX;
    for (const path of loads.paths) for (const [partIndex, entry] of path.entries()) {
      x += 146;
      const { part, reversed } = entry;
      if (partIndex + 1 === path.length) {
        components.push(vertical(part, reversed, x));
      } else {
        rotations.set(part.id, reversed ? 180 : 0);
        endpoints.set(part.terminals[reversed ? 1 : 0], { x: x - terminalOffset, y: upper });
        endpoints.set(part.terminals[reversed ? 0 : 1], { x: x + terminalOffset, y: upper });
        components.push({ id: part.id, x, y: upper });
      }
    }
    if (topology.wires.some(wire => !endpoints.has(wire.from) || !endpoints.has(wire.to))) continue;
    const wires = topology.wires.map(wire => {
      const a = endpoints.get(wire.from)!, b = endpoints.get(wire.to)!;
      const lane = membership.get(wire.from) === reference ? lower : undefined;
      const points = lane === undefined
        ? a.x === b.x || a.y === b.y ? [a, b] : [a, { x: b.x, y: a.y }, b]
        : [a, { x: a.x, y: lane }, { x: b.x, y: lane }, b];
      return { id: wire.id, points: points.filter((point, pointIndex) => pointIndex === 0 || !samePoint(point, points[pointIndex - 1])) };
    });
    return { ...base, width: x + 69, components, endpoints, wires, rotations };
  }
}

/** Walk the electrical chain from a to b. Each real wire keeps its insertion target. */
function seriesPortLayout({ topology }: TopologyLabDocument, port: CircuitComponent): LineLayout | undefined {
  type Edge = { id: string; end: string; device: boolean };
  const edges = new Map<string, Edge[]>();
  function connect(id: string, a: string, b: string, device: boolean) {
    edges.set(a, [...(edges.get(a) ?? []), { id, end: b, device }]);
    edges.set(b, [...(edges.get(b) ?? []), { id, end: a, device }]);
  }
  for (const { id, from, to } of topology.wires) connect(id, from, to, false);
  for (const part of topology.components) {
    if (part !== port) connect(part.id, part.terminals[0], part.terminals[1], true);
  }
  const endpoints = new Map<string, Point>();
  const wires = [];
  const components = [];
  const visited = new Set<string>();
  let endpoint = port.terminals[0];
  let x = 35;
  const y = 248;
  endpoints.set(endpoint, { x, y });
  while (endpoint !== port.terminals[1]) {
    const next = (edges.get(endpoint) ?? []).filter(edge => !visited.has(edge.id));
    if (next.length !== 1) return;
    const edge = next[0];
    visited.add(edge.id);
    const start = { x, y };
    x += edge.device ? 2 * terminalOffset : 46;
    if (edge.device) components.push({ id: edge.id, x: x - terminalOffset, y });
    else wires.push({ id: edge.id, points: [start, { x, y }] });
    endpoint = edge.end;
    endpoints.set(endpoint, { x, y });
  }
  if (visited.size !== topology.wires.length + topology.components.length - 1) return;
  const junctions = topology.junctions.map(id => ({ id, ...endpoints.get(id)! }));
  components.push({ id: port.id, x: 35, y });
  return { width: x + 35, height: y + 74, components, junctions, endpoints, wires,
    anchors: new Map(), rotations: new Map(), append: { x, y: 32 } };
}

export function layoutLineExperiment(document: TopologyLabDocument): LineLayout {
  const saved = document.geometry;
  if (saved && document.topology.components.every(part => {
    if (!part.terminals.every(id => Object.hasOwn(saved.pins, id))) return false;
    const pins = part.terminals.map(id => saved.pins[id]);
    if (part.kind !== "line" || pins.length !== 4) return true;
    const [a, b, returnIn, returnOut] = pins;
    return a.x !== b.x && a.y === b.y && a.x === returnIn.x && b.x === returnOut.x &&
        returnIn.y === returnOut.y && a.y !== returnIn.y
      || a.y !== b.y && a.x === b.x && a.y === returnIn.y && b.y === returnOut.y &&
        returnIn.x === returnOut.x && a.x !== returnIn.x;
  })
    && document.topology.junctions.every(id => Object.hasOwn(saved.pins, id))) {
    const endpoints = new Map(Object.entries(saved.pins));
    const rotations = new Map<string, Rotation>();
    const components = document.topology.components.map(part => {
      const [a, b] = part.terminals.map(id => endpoints.get(id)!);
      rotations.set(part.id, a.y === b.y ? (a.x <= b.x ? 0 : 180) : (a.y < b.y ? 90 : -90));
      return { id: part.id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    });
    const wires = document.topology.wires.map(({ id, from, to }) => {
      const a = endpoints.get(from)!;
      const b = endpoints.get(to)!;
      const turns = saved.bends[id] ?? (a.x === b.x || a.y === b.y ? [] : [{ x: b.x, y: a.y }]);
      return { id, points: [a, ...turns, b] };
    });
    const points = [...endpoints.values(), ...wires.flatMap(wire => wire.points)];
    const lines = document.topology.components.filter(part => part.kind === "line");
    const physicalRails = lines.filter(part => part.terminals.length === 4);
    const actualReturnY = physicalRails.length ? endpoints.get(physicalRails[0].terminals[2])!.y : saved.returnY;
    const hasCommonRail = actualReturnY !== undefined && physicalRails.every(({ terminals }) =>
      endpoints.get(terminals[2])!.y === actualReturnY && endpoints.get(terminals[3])!.y === actualReturnY
      && endpoints.get(terminals[0])!.y < actualReturnY && endpoints.get(terminals[1])!.y < actualReturnY);
    const returnY = saved.returnY !== undefined && hasCommonRail ? actualReturnY : undefined;
    const last = lines
      .sort((a, b) => endpoints.get(a.terminals[1])!.x - endpoints.get(b.terminals[1])!.x).at(-1);
    return { components, junctions: document.topology.junctions.map(id => ({ id, ...endpoints.get(id)! })),
      endpoints, wires, rotations, anchors: new Map(), append: { x: 30, y: 30 },
      appendEndpoint: last?.terminals[1], returnY,
      width: Math.max(275, ...points.map(p => p.x + 66)), height: Math.max(235, ...points.map(p => p.y + 65)) };
  }
  const loop = loopLayout(document);
  if (loop) return loop;
  const withParallelLoad = parallelPhysicalLoadLayout(document);
  if (withParallelLoad) return withParallelLoad;
  const port = document.topology.components.find(part => part.kind === "port");
  const chain = port && document.topology.components.every(part => part.terminals.length === 2) && seriesPortLayout(document, port);
  if (chain) return chain;
  const layout = layoutTopology(document, port?.id);
  const kinds = new Map(document.topology.components.map(part => [part.id, part]));
  const last = layout.components.findLast(({ id }) => kinds.get(id)?.kind === "line");
  return { ...layout, width: Math.max(layout.width, 330), rotations: new Map(),
    append: { x: Math.max(layout.width, 330) - 40, y: 34 },
    appendEndpoint: last && kinds.get(last.id)?.terminals[1] };
}

export function captureLineGeometry(topology: CircuitTopology, diagram: LineLayout): SchematicGeometry {
  const pins = Object.fromEntries(diagram.endpoints);
  const active = new Map(topology.wires.map(wire => [wire.id, wire]));
  const bends = Object.fromEntries(diagram.wires.map(wire => {
    const endpoint = active.get(wire.id)?.from;
    const from = endpoint && pins[endpoint];
    const points = from && samePoint(wire.points[0], from) ? wire.points : [...wire.points].reverse();
    return [wire.id, points.slice(1, -1)];
  }));
  return { pins, bends, returnY: diagram.returnY };
}

export function lineLabelPosition(diagram: LineLayout, center: Point, vertical: boolean, name: string) {
  const options = vertical
    ? [{ x: 31, y: 5, anchor: "start" }, { x: -31, y: 5, anchor: "end" }] as const
    : [{ x: 0, y: -21, anchor: "middle" }, { x: 0, y: 36, anchor: "middle" }] as const;
  const width = name.length * 8;
  return options.find(({ x, y, anchor }) => {
    const start = center.x + x - (anchor === "middle" ? width / 2 : anchor === "end" ? width : 0);
    const top = center.y + y - 13;
    const bottom = center.y + y + 3;
    return !diagram.wires.some(({ points }) => points.slice(1).some((last, index) => {
      const first = points[index];
      return Math.min(first.x, last.x) <= start + width && Math.max(first.x, last.x) >= start
        && Math.min(first.y, last.y) <= bottom && Math.max(first.y, last.y) >= top;
    }));
  }) ?? options[0];
}

export function wireTarget(points: readonly Point[]): Point {
  let longest = -1;
  let middle = points[0];
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1];
    const b = points[index];
    const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    if (length > longest) {
      longest = length;
      middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return middle;
}

export type LcCanvasTarget = { id: string; points: readonly Point[] };
type LcCanvasMarker = { id: string; point: Point; anchor?: Point };

export function placeLcCanvasTargets(targets: readonly LcCanvasTarget[], width: number, height: number, scale: number, reserved: readonly Point[] = []) {
  // The buttons live in CSS pixels, even while the schematic is scaled.
  const pitch = 48 / scale;
  const edge = 24 / scale;
  const markers: LcCanvasMarker[] = [];
  let fieldHeight = height;

  function available({ x, y }: Point) {
    return x >= edge && x <= width - edge && y >= edge && y <= fieldHeight - edge
      && reserved.every(point => Math.abs(x - point.x) >= pitch || Math.abs(y - point.y) >= pitch)
      && markers.every(({ point }) => Math.abs(x - point.x) >= pitch || Math.abs(y - point.y) >= pitch);
  }

  function onWire(points: readonly Point[]) {
    const preferred = wireTarget(points);
    if (available(preferred)) return preferred;
    // Start at the middle of each segment, then try other positions on that wire.
    for (const [index, start] of points.slice(0, -1).entries()) {
      const end = points[index + 1];
      const length = Math.abs(start.x - end.x) + Math.abs(start.y - end.y);
      const steps = Math.max(1, Math.ceil(length / (pitch / 2)));
      for (let offset = 0; offset <= steps / 2; offset++) {
        for (const direction of offset ? [-1, 1] : [0]) {
          const fraction = .5 + direction * offset / steps;
          const point = { x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction };
          if (available(point)) return point;
        }
      }
    }
  }

  const nearOffsets = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
  function nextPoint(anchor: Point): Point {
    for (const radius of [pitch / 2, pitch, pitch * 1.5]) {
      for (const [dx, dy] of nearOffsets) {
        const point = { x: anchor.x + dx * radius, y: anchor.y + dy * radius };
        if (available(point)) return point;
      }
    }
    // Dense cases retain every slot. Reserve a new row within the scrollable
    // canvas when its existing free space has no full-size marker cell left.
    let nearest: Point | undefined;
    for (let y = edge; y <= fieldHeight - edge; y += pitch) {
      for (let x = edge; x <= width - edge; x += pitch) {
        const point = { x, y };
        if (available(point) && (!nearest ||
            Math.hypot(x - anchor.x, y - anchor.y) < Math.hypot(nearest.x - anchor.x, nearest.y - anchor.y))) nearest = point;
      }
    }
    if (nearest) return nearest;
    const point = { x: edge, y: fieldHeight + edge };
    fieldHeight += pitch;
    return point;
  }

  for (const { id, points } of targets) {
    const onPath = onWire(points);
    if (onPath) {
      markers.push({ id, point: onPath });
    } else {
      const anchor = wireTarget(points);
      markers.push({ id, point: nextPoint(anchor), anchor });
    }
  }
  return { height: fieldHeight, markers };
}
