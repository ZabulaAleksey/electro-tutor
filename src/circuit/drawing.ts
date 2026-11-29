import { readExactLcNominal } from "../models/lc-nominal";
import { reducedComponentIds, type RlcEditEquivalent } from "./topology-edit-reduction";
import { addComponent, addJunction, connect, disconnect, emptyCircuit, type CircuitComponent, type CircuitTopology } from "./topology";

export type Point = { x: number; y: number };
export type Placement = Point & { rotation: number; span?: number; pinned?: boolean };
export type BoardSize = { width: number; height: number };
export const defaultBoard: BoardSize = { width: 540, height: 360 };
export type Drawing = {
  topology: CircuitTopology;
  positions: Record<string, Placement>;
  junctionPositions: Record<string, Point>;
  board?: BoardSize;
  equivalents?: readonly RlcEditEquivalent[];
  extension?: { adapter: string; data: unknown };
};
export const parts = {
  r: { prefix: "R", parameters: { ohm: 100, changeAtS: 0, nextOhm: 100 } },
  l: { prefix: "L", parameters: { henry: 0.01, initial: 0 } },
  c: { prefix: "C", parameters: { farad: 0.0001, initial: 0 } },
  current: { prefix: "I", parameters: { currentA: 0.1, onS: 0, offS: 0 } },
  switch: { prefix: "S", parameters: { closed: true, atS: 0, closes: false, contactOhm: 0 } },
  voltage: { prefix: "V", parameters: { voltageV: 12, resistanceOhm: 0, onS: 0, offS: 0 } },
  line: { prefix: "TL", parameters: { lengthM: 500_000, impedanceOhm: 50, velocityMS: 200_000_000, resistanceOhmM: 0 } },
  diode: { prefix: "D", parameters: { saturationA: 1e-12, ideality: 1.5, reversed: false } },
  bridge: { prefix: "B", parameters: {} },
  open: { prefix: "O", parameters: {} },
  port: { prefix: "P", parameters: {} },
  "power-source": { prefix: "S", parameters: {} },
  "power-line": { prefix: "L", parameters: {} },
  "power-transformer": { prefix: "T", parameters: {} },
  "power-load": { prefix: "D", parameters: {} },
};
export type PartKind = keyof typeof parts;
const optionalLineNumbers = [
  "inductanceHenryM", "capacitanceFaradM", "conductanceSiemensM",
  "initialVoltageLeftV", "initialVoltageRightV", "initialCurrentLeftA", "initialCurrentRightA",
] as const;
const signedLineNumbers = new Set<string>(["initialVoltageLeftV", "initialVoltageRightV", "initialCurrentLeftA", "initialCurrentRightA"]);
const positiveLineNumbers = new Set<string>(["inductanceHenryM", "capacitanceFaradM"]);
const optionalLineShape = Object.fromEntries(optionalLineNumbers.map(key => [key, 0]));
const optionalPartParameters = new Set(["onS", "offS", "atS", "closes", "resistanceOhm", "resistanceOhmM", "changeAtS",
  "nextOhm", "initial", "saturationA", "ideality", "reversed", "contactOhm", "closed", "scheduled", ...optionalLineNumbers]);

export function validPartParameter(name: string, value: number) {
  return Number.isFinite(value) && (name === "voltageV" || name === "currentA" || name === "initial" || signedLineNumbers.has(name)
    || (name === "ohm" && value === 0)
    || (optionalPartParameters.has(name) && name !== "nextOhm" && !positiveLineNumbers.has(name) ? value >= 0 : value > 0));
}

export function checkPartParameters(part: CircuitComponent) {
  if (!Object.hasOwn(parts, part.kind)) throw Error("unsupported-component");
  const defaults = parts[part.kind as PartKind].parameters as Record<string, unknown>;
  const shape = part.kind === "line" ? { ...defaults, ...optionalLineShape }
    : part.kind === "switch" ? { ...defaults, scheduled: false } : defaults;
  readExactLcNominal(part);
  if (Object.keys(defaults).some(key => !optionalPartParameters.has(key) && !Object.hasOwn(part.parameters, key))
    || Object.entries(part.parameters).filter(([key]) => key !== "lcExact").some(([key, parameter]) =>
      !Object.hasOwn(shape, key) || typeof parameter !== typeof shape[key]
      || typeof parameter === "number" && !validPartParameter(key, parameter))) throw Error("invalid-parameter");
}

export const emptyDrawing = (): Drawing => ({ topology: emptyCircuit(), positions: {}, junctionPositions: {} });

export function makeDrawingComponent(drawing: Drawing, kind: PartKind): CircuitComponent {
  const { prefix, parameters } = parts[kind];
  const id = unusedId(drawing, prefix, true);
  return { id, kind, terminals: [id + ":a", id + ":b"], parameters };
}

export function placeComponent(drawing: Drawing, kind: PartKind, point: Point): Drawing {
  const component = makeDrawingComponent(drawing, kind);
  const { id } = component;
  return {
    ...drawing,
    topology: addComponent(drawing.topology, component),
    positions: { ...drawing.positions, [id]: { ...point, rotation: 0 } },
  };
}

export function canPlace(drawing: Drawing, point: Point, except?: string, clearance = 76): boolean {
  return Object.values(drawing.junctionPositions).every(junction =>
    Math.abs(junction.x - point.x) >= 40 || Math.abs(junction.y - point.y) >= 40) && Object.entries(drawing.positions).every(([id, other]) =>
    id === except || Math.abs(other.x - point.x) >= clearance || Math.abs(other.y - point.y) >= clearance);
}

export function demoDrawing() {
  const placements: [PartKind, number, number][] = [
    ["voltage", 90, 150], ["r", 210, 90], ["l", 330, 90], ["c", 450, 150],
  ];
  let drawing = placements.reduce((draft, [kind, x, y]) => placeComponent(draft, kind, { x, y }), emptyDrawing());
  for (const [from, to] of [["V1:b", "R1:a"], ["R1:b", "L1:a"], ["L1:b", "C1:a"], ["C1:b", "V1:a"]]) {
    drawing = wireDrawing(drawing, from, to);
  }
  return drawing;
}

function unusedId(drawing: Drawing, prefix: string, withTerminals = false) {
  const taken = new Set([
    ...drawing.topology.junctions,
    ...drawing.topology.wires.map(wire => wire.id),
    ...reducedComponentIds(drawing.equivalents ?? []),
    ...drawing.topology.components.flatMap(part => [part.id, ...part.terminals]),
  ]);
  let number = 1;
  const available = (id: string) => !taken.has(id) &&
    (!withTerminals || !taken.has(id + ":a") && !taken.has(id + ":b"));
  while (!available(prefix + number)) number++;
  return prefix + number;
}

export function wireDrawing(drawing: Drawing, from: string, to: string): Drawing {
  const id = unusedId(drawing, "W");
  return { ...drawing, topology: connect(drawing.topology, id, from, to) };
}

export function junctionAt(drawing: Drawing, point: Point): Drawing {
  const id = unusedId(drawing, "J");
  return {
    ...drawing, topology: addJunction(drawing.topology, id),
    junctionPositions: { ...drawing.junctionPositions, [id]: point },
  };
}


export function insertInWire(drawing: Drawing, wireId: string, kind: PartKind, point: Point, rotation: number): Drawing {
  const wire = drawing.topology.wires.find(item => item.id === wireId);
  if (!wire) throw Error("unknown-wire");
  const placed = placeComponent(drawing, kind, point);
  const component = placed.topology.components.at(-1)!;
  const [first, second] = component.terminals;
  const draft = { ...placed, topology: disconnect(placed.topology, wireId), positions: {
    ...placed.positions, [component.id]: { ...point, rotation },
  } };
  return wireDrawing(wireDrawing(draft, wire.from, first), second, wire.to);
}


export function lineDemoDrawing(): Drawing {
  let drawing = placeComponent(emptyDrawing(), "voltage", { x: 100, y: 140 });
  drawing = placeComponent(drawing, "line", { x: 270, y: 140 });
  drawing = placeComponent(drawing, "r", { x: 440, y: 140 });
  drawing = { ...drawing, topology: {
    ...drawing.topology, components: drawing.topology.components.map(item =>
      item.kind === "r" ? { ...item, parameters: { ...item.parameters, ohm: 50 } } : item),
  } };
  for (const [from, to] of [["V1:a", "TL1:a"], ["TL1:b", "R1:a"], ["R1:b", "V1:b"]]) {
    drawing = wireDrawing(drawing, from, to);
  }
  return drawing;
}


export function placeLine(drawing: Drawing, first: Point, second: Point): Drawing {
  const vertical = Math.abs(second.y - first.y) > Math.abs(second.x - first.x);
  const delta = vertical ? second.y - first.y : second.x - first.x;
  const span = Math.abs(delta);
  if (span < 60) throw Error("line-span");
  const center = vertical ? { x: first.x, y: first.y + delta / 2 } : { x: first.x + delta / 2, y: first.y };
  const rotation = vertical ? (delta > 0 ? 90 : 270) : (delta > 0 ? 0 : 180);
  const next = placeComponent(drawing, "line", center);
  const id = next.topology.components.at(-1)!.id;
  return { ...next, positions: { ...next.positions, [id]: { ...center, rotation, span } } };
}


export function splitWireAt(drawing: Drawing, wireId: string, point: Point): Drawing {
  const wire = drawing.topology.wires.find(item => item.id === wireId);
  if (!wire) throw Error("unknown-wire");
  const joined = junctionAt({ ...drawing, topology: disconnect(drawing.topology, wireId) }, point);
  const id = joined.topology.junctions.at(-1)!;
  return wireDrawing(wireDrawing(joined, wire.from, id), id, wire.to);
}
