import { netlist, type CircuitComponent, type CircuitTopology } from "../circuit/topology";
import { CircuitDiagnosticError, makeCircuitDiagnostic, type CircuitDiagnostic } from "../circuit/diagnostic";
import {
  createDistributedLine, hasDistributedCoupling, lineInitialAt, lineLossRates,
  type DistributedLineField, type LineFieldFrame, type PhysicalGraphSection,
} from "./graph-distributed-line";
import type { WaveRun } from "./network";

type Link = { id: string; a: number; b: number; terminals: readonly string[] };
type TimedSource = { value: number; onS: number; offS: number };
type SettingChange = { atS: number; value: number };
export type GraphDevice = Link & (
  | { kind: "r"; value: number; changeAtS: number; nextOhm: number; changes?: readonly SettingChange[] }
  | { kind: "l" | "c"; value: number; initial: number }
  | { kind: "voltage"; resistance: number; source: TimedSource }
  | { kind: "current"; source: TimedSource }
  | { kind: "switch"; closed: boolean; atS: number; closes: boolean; resistance: number;
      scheduled?: boolean; changes?: readonly SettingChange[] }
);
export type GraphNetwork = {
  kind: "graph-network";
  sections: PhysicalGraphSection[];
  durationS: number;
  nets: string[][];
  portNets: Link[];
  devices: GraphDevice[];
};
export type GraphDiagnostic = CircuitDiagnostic;
export type GraphWaveRun = Omit<WaveRun, "config"> & {
  config: GraphNetwork;
  diagnostics: GraphDiagnostic[];
  distributedFields?: Array<DistributedLineField | null>;
  /** Actual time reached, including a valid partial run on an event failure. */
  completedS: number;
};

export class GraphSimulationError extends CircuitDiagnosticError {
  constructor(diagnostic: GraphDiagnostic, readonly partialRun?: GraphWaveRun) {
    const { code, category, phase, scope, ...details } = diagnostic;
    super(makeCircuitDiagnostic(scope ?? "transient-line", code, category, phase, details));
  }
}

export function graphNetworkFromTopology(topology: CircuitTopology, durationS: number): GraphNetwork {
  const malformed = topology.components.find(part => Object.values(part.parameters)
    .some(value => typeof value === "number" && !Number.isFinite(value)));
  if (malformed) throw new GraphSimulationError({ code: "graph-invalid-parameter", category: "parameter",
    severity: "error", phase: "editing", elementIds: [malformed.id], terminalIds: [...malformed.terminals], netIds: [] });
  const nets = netlist(topology);
  const netOf = new Map(nets.flatMap((net, index) => net.map(id => [id, index] as const)));
  const devices: GraphDevice[] = [];
  const sections: PhysicalGraphSection[] = [];
  const portNets: Link[] = [];
  const diagnostic = (code: string, category: GraphDiagnostic["category"], part?: CircuitComponent) => {
    return new GraphSimulationError({
      code, category, severity: "error", phase: "editing", elementIds: part ? [part.id] : [],
      terminalIds: part ? [...part.terminals] : [],
      netIds: [...new Set(part?.terminals.map(id => nets[netOf.get(id)!]?.[0]).filter(Boolean))],
    });
  };
  const invalid = (part: CircuitComponent) => diagnostic("graph-invalid-parameter", "parameter", part);
  function readNumber(part: CircuitComponent, name: string, fallback?: number) {
    const value = part.parameters[name] ?? fallback;
    if (typeof value !== "number" || !Number.isFinite(value)) throw invalid(part);
    return value;
  }
  function readBoolean(part: CircuitComponent, name: string, fallback: boolean) {
    const value = part.parameters[name] ?? fallback;
    if (typeof value !== "boolean") throw invalid(part);
    return value;
  }
  function readResistance(part: CircuitComponent, name: string, fallback?: number) {
    const value = readNumber(part, name, fallback);
    if (value < 0 || value !== 0 && !Number.isFinite(1 / value)) throw invalid(part);
    return value;
  }
  function pair(part: CircuitComponent, a: string, b: string): Link {
    return { id: part.id, a: netOf.get(a)!, b: netOf.get(b)!, terminals: [a, b] };
  }

  if (!Number.isFinite(durationS) || durationS < 1e-9 || durationS > 10) {
    throw diagnostic("graph-invalid-duration", "parameter");
  }
  if (topology.components.length > 48 || nets.length > 64) throw diagnostic("graph-size-limit", "unsupported");

  // Legacy 2-terminal lines omitted explicit return leads. All of them use
  // the single original source return; mixing representations is ambiguous.
  const lines = topology.components.filter(part => part.kind === "line");
  const implicitReturns = lines.some(part => part.terminals.length === 2);
  const sources = topology.components.filter(part => part.kind === "voltage" || part.kind === "current");
  const returnTerminal = sources[0]?.terminals[1];
  if (!lines.length) throw diagnostic("graph-missing-line", "editing");
  if (lines.length > 6) throw diagnostic("graph-size-limit", "unsupported");
  if (implicitReturns && (!returnTerminal || sources.length !== 1 || lines.some(part => part.terminals.length !== 2))) {
    throw diagnostic("graph-implicit-return", "unsupported");
  }

  for (const part of topology.components) {
    const [a, b, returnIn, returnOut] = part.terminals;
    if (part.kind === "line") {
      if (part.terminals.length !== (implicitReturns ? 2 : 4)) throw invalid(part);
      const lengthM = readNumber(part, "lengthM");
      const resistanceOhmM = readNumber(part, "resistanceOhmM", 0);
      const explicitL = part.parameters.inductanceHenryM !== undefined;
      const explicitC = part.parameters.capacitanceFaradM !== undefined;
      const usesPhysicalLC = explicitL || explicitC;
      const needsLegacyLC = !explicitL || !explicitC;
      const legacyVelocity = needsLegacyLC ? readNumber(part, "velocityMS") : 0;
      const legacyImpedance = needsLegacyLC ? readNumber(part, "impedanceOhm") : 0;
      const inductanceHenryM = readNumber(part, "inductanceHenryM", legacyImpedance / legacyVelocity);
      const capacitanceFaradM = readNumber(part, "capacitanceFaradM", 1 / (legacyImpedance * legacyVelocity));
      const velocityMS = usesPhysicalLC ? 1 / Math.sqrt(inductanceHenryM) / Math.sqrt(capacitanceFaradM) : legacyVelocity;
      const impedanceOhm = usesPhysicalLC ? Math.sqrt(inductanceHenryM) / Math.sqrt(capacitanceFaradM) : legacyImpedance;
      const conductanceSiemensM = readNumber(part, "conductanceSiemensM", resistanceOhmM / impedanceOhm ** 2);
      if (lengthM < 0.001 || lengthM > 1e9 || !(velocityMS >= 1 && velocityMS <= 3e8) ||
          !(impedanceOhm >= 0.001 && impedanceOhm <= 1e6) || resistanceOhmM < 0 || conductanceSiemensM < 0 ||
          !Number.isFinite(resistanceOhmM / inductanceHenryM) ||
          !Number.isFinite(conductanceSiemensM / capacitanceFaradM)) throw invalid(part);
      const initialProfile = {
        voltageLeftV: readNumber(part, "initialVoltageLeftV", 0),
        voltageRightV: readNumber(part, "initialVoltageRightV", 0),
        currentLeftA: readNumber(part, "initialCurrentLeftA", 0),
        currentRightA: readNumber(part, "initialCurrentRightA", 0),
      };
      if (Object.values(initialProfile).some(value => Math.abs(value) > 1e6)) throw invalid(part);
      sections.push({
        id: part.id, lengthM, velocityMS, impedanceOhm, resistanceOhmM,
        physical: { inductanceHenryM, capacitanceFaradM, resistanceOhmM, conductanceSiemensM },
        ...(Object.values(initialProfile).some(value => value !== 0) ? { initialProfile } : {}),
      });
      portNets.push(pair(part, a, returnIn ?? returnTerminal), pair(part, b, returnOut ?? returnTerminal));
      continue;
    }
    if (part.terminals.length !== 2) throw invalid(part);
    const link = pair(part, a, b);
    switch (part.kind) {
      case "r": {
        const value = readResistance(part, "ohm");
        const changeAtS = readNumber(part, "changeAtS", 0);
        const nextOhm = readResistance(part, "nextOhm", value);
        if (changeAtS < 0 || changeAtS > durationS) throw invalid(part);
        devices.push({ ...link, kind: "r", value, changeAtS, nextOhm });
        break;
      }
      case "l":
      case "c": {
        const value = readNumber(part, part.kind === "l" ? "henry" : "farad");
        const initial = readNumber(part, "initial", 0);
        if (value <= 0 || !Number.isFinite(1 / value) || Math.abs(initial) > 1e6) throw invalid(part);
        devices.push({ ...link, kind: part.kind, value, initial });
        break;
      }
      case "switch": {
        const closed = readBoolean(part, "closed", true);
        const closes = readBoolean(part, "closes", closed);
        const atS = readNumber(part, "atS", 0);
        if (atS < 0 || atS > durationS) throw invalid(part);
        const scheduled = readBoolean(part, "scheduled", false);
        devices.push({ ...link, kind: "switch", closed, closes, atS, scheduled, resistance: readResistance(part, "contactOhm", 0) });
        break;
      }
      case "voltage":
      case "current": {
        const onS = readNumber(part, "onS", 0);
        const offS = readNumber(part, "offS", 0);
        const value = readNumber(part, part.kind === "voltage" ? "voltageV" : "currentA");
        if (onS < 0 || onS > durationS || offS < 0 || offS > durationS ||
            (offS !== 0 && offS <= onS) || Math.abs(value) > 1e6) throw invalid(part);
        const source = { onS, offS, value };
        devices.push(part.kind === "voltage" ?
          { ...link, kind: "voltage", source, resistance: readResistance(part, "resistanceOhm", 0) } :
          { ...link, kind: "current", source });
        break;
      }
      default:
        throw diagnostic("graph-unsupported-component", "unsupported", part);
    }
  }
  return { kind: "graph-network", sections, durationS, nets, devices, portNets };
}


type State = { voltage: number; current: number };
type Direction = "left" | "right";
type PortHistory = { times: number[]; values: number[] };
type Norton = { link: Link; conductance: number; bias: number };
type PortCompanion = Omit<Norton, "link">;
type VoltageConstraint = { link: Link; voltage: number; capacitance?: number };

const clockTolerance = (a: number, b: number) =>
  32 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b), Number.MIN_VALUE);
const sameTime = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= clockTolerance(a, b);
const atOrAfter = (t: number, event: number, side: Direction) => t > event + clockTolerance(t, event) ||
  (side === "right" && sameTime(t, event));
const scheduledSwitch = (device: Extract<GraphDevice, { kind: "switch" }>) =>
  device.closed !== device.closes && (device.scheduled || device.atS > 0 || device.closes);
function changedSetting(
  initial: number, ownChange: SettingChange | undefined, changes: readonly SettingChange[] | undefined, time: number, side: Direction,
) {
  let actual = ownChange && atOrAfter(time, ownChange.atS, side) ? ownChange : undefined;
  for (const change of changes ?? []) {
    if ((!actual || change.atS >= actual.atS) && atOrAfter(time, change.atS, side)) actual = change;
  }
  return actual?.value ?? initial;
}
const switchClosed = (device: Extract<GraphDevice, { kind: "switch" }>, time: number, side: Direction) => changedSetting(
  Number(device.closed), scheduledSwitch(device) ? { atS: device.atS, value: Number(device.closes) } : undefined,
  device.changes, time, side) === 1;
export function graphSwitchClosed(model: GraphNetwork, id: string, time: number) {
  const device = model.devices.find(item => item.id === id);
  return device?.kind === "switch" ? switchClosed(device, time, "right") : undefined;
}
const sourceValue = (source: TimedSource, time: number, side: Direction) =>
  atOrAfter(time, source.onS, side) && (source.offS === 0 || !atOrAfter(time, source.offS, side)) ? source.value : 0;
const voltageDrop = (voltages: readonly number[], link: Link) => voltages[link.a] - voltages[link.b];
const scaledTolerance = (scale: number, count: number) => 128 * Number.EPSILON * Math.max(scale, Number.MIN_VALUE) * (1 + count);

function setOf(count: number) {
  const parent = Array.from({ length: count }, (_, index) => index);
  function root(index: number): number {
    if (parent[index] !== index) parent[index] = root(parent[index]);
    return parent[index];
  }
  return {
    root,
    join(a: number, b: number) {
      const u = root(a), v = root(b);
      if (u === v) return false;
      parent[Math.max(u, v)] = Math.min(u, v);
      return true;
    },
  };
}

type LinearLink = { a: number; b: number; g: number };
type Failure = (code: string, category: GraphDiagnostic["category"], links?: readonly Link[],
  numbers?: Pick<GraphDiagnostic, "measured" | "expected" | "unit" | "impulse">) => never;

/** One mathematical reference per conductively connected component. */
function conductanceSystem(count: number, links: readonly LinearLink[], rhs: readonly number[], fail: Failure) {
  const sets = setOf(count);
  for (const { a, b, g } of links) if (g > 0) sets.join(a, b);
  const islands = Array.from({ length: count }, (_, index) => sets.root(index));
  const nodes = islands.flatMap((island, node) => island === node ? [] : [node]);
  const rowOf = new Map(nodes.map((node, row) => [node, row]));
  const matrix = nodes.map(() => Array<number>(nodes.length).fill(0));
  const add = (i: number | undefined, j: number | undefined, value: number) => {
    if (i !== undefined && j !== undefined) matrix[i][j] += value;
  };
  for (const { a, b, g } of links) {
    if (a === b || g === 0) continue;
    const i = rowOf.get(a), j = rowOf.get(b);
    add(i, i, g); add(j, j, g); add(i, j, -g); add(j, i, -g);
  }
  const scales = matrix.map((row, i) => Math.sqrt(row[i]));
  const y = nodes.map((node, i) => rhs[node] / scales[i]);
  // Symmetric diagonal scaling followed by Cholesky on a grounded Laplacian.
  for (let i = 0; i < nodes.length; i++) {
    for (let j = 0; j <= i; j++) {
      let value = matrix[i][j] / scales[i] / scales[j];
      for (let k = 0; k < j; k++) value -= matrix[i][k] * matrix[j][k];
      if (i === j && !(value > scaledTolerance(1, nodes.length))) fail("graph-numerical-rank", "numerical");
      matrix[i][j] = i === j ? Math.sqrt(value) : value / matrix[j][j];
    }
    for (let j = 0; j < i; j++) y[i] -= matrix[i][j] * y[j];
    y[i] /= matrix[i][i];
  }
  for (let i = nodes.length - 1; i >= 0; i--) {
    for (let j = i + 1; j < nodes.length; j++) y[i] -= matrix[j][i] * y[j];
    y[i] /= matrix[i][i];
  }
  const values = islands.map((_, node) => {
    const row = rowOf.get(node);
    return row === undefined ? 0 : y[row] / scales[row];
  });
  if (values.some(value => !Number.isFinite(value))) fail("graph-numerical-range", "numerical");
  return { values, islands };
}

type ForestEdge = { constraint: VoltageConstraint; to: number; voltageDelta: number };

function voltageForest(count: number, fixed: readonly VoltageConstraint[], onConflict: (
  cycle: readonly VoltageConstraint[], measured: number, expected: number,
) => never) {
  const sets = setOf(count);
  const edges: ForestEdge[][] = Array.from({ length: count }, () => []);
  const nonunique = new Set<VoltageConstraint>();
  function path(from: number, to: number, parent = -1): ForestEdge[] | undefined {
    if (from === to) return [];
    for (const edge of edges[from]) {
      if (edge.to === parent) continue;
      const suffix = path(edge.to, to, from);
      if (suffix) return [edge, ...suffix];
    }
  }
  // Establish ideal-source/short constraints before the stored C voltages.
  for (const constraint of fixed) {
    const { link, voltage } = constraint;
    if (sets.join(link.a, link.b)) {
      edges[link.a].push({ constraint, to: link.b, voltageDelta: -voltage });
      edges[link.b].push({ constraint, to: link.a, voltageDelta: voltage });
      continue;
    }
    const related = path(link.a, link.b)!;
    const imposed = related.reduce((sum, edge) => sum - edge.voltageDelta, 0);
    const scale = Math.abs(voltage) + related.reduce((sum, edge) => sum + Math.abs(edge.voltageDelta), 0);
    const cycle = [...related.map(edge => edge.constraint), constraint];
    if (Math.abs(imposed - voltage) > scaledTolerance(scale, cycle.length)) onConflict(cycle, voltage, imposed);
    for (const edge of cycle) nonunique.add(edge);
  }
  const groups = Array.from({ length: count }, (_, index) => sets.root(index));
  const offsets = Array<number>(count).fill(0);
  function update(node: number, parent: number) {
    for (const { to, voltageDelta } of edges[node]) {
      if (to === parent) continue;
      offsets[to] = offsets[node] + voltageDelta;
      update(to, node);
    }
  }
  for (const [index, root] of groups.entries()) if (index === root) update(index, -1);
  return { groups, offsets, edges, nonunique };
}

function calendar(devices: readonly GraphDevice[]) {
  return devices.flatMap(device => {
    switch (device.kind) {
      case "r": return [...device.changeAtS ? [device.changeAtS] : [], ...(device.changes ?? []).map(event => event.atS)];
      case "voltage":
      case "current": return device.source.offS ? [device.source.onS, device.source.offS] : [device.source.onS];
      case "switch": return [...scheduledSwitch(device) ? [device.atS] : [], ...(device.changes ?? []).map(event => event.atS)];
      default: return [];
    }
  });
}

function solveBoundary(
  model: GraphNetwork, time: number, side: Direction, companions: readonly PortCompanion[],
  previous: ReadonlyMap<string, State>, step: number, fail: Failure, warn: (links: readonly Link[]) => void,
) {
  const ordinary: Norton[] = [];
  const ideal: VoltageConstraint[] = [];
  const capacitors: VoltageConstraint[] = [];
  const inductorCurrents: Extract<GraphDevice, { kind: "l" | "c" }>[] = [];
  const openSwitches: Link[] = [];
  const count = model.nets.length;
  const norton = (link: Link, conductance: number, bias = 0) => ordinary.push({ link, conductance, bias });
  const resistance = (link: Link, value: number, voltage = 0) => {
    if (value === 0) ideal.push({ link, voltage });
    else norton(link, 1 / value, -voltage / value);
  };
  for (const [port, link] of model.portNets.entries()) {
    const { conductance, bias } = companions[port];
    norton(link, conductance, bias);
  }
  for (const device of model.devices) {
    switch (device.kind) {
      case "r":
        resistance(device, changedSetting(device.value, device.changeAtS ?
          { atS: device.changeAtS, value: device.nextOhm } : undefined, device.changes, time, side));
        break;
      case "switch":
        if (switchClosed(device, time, side)) resistance(device, device.resistance);
        else {
          openSwitches.push(device);
          norton(device, 0);
        }
        break;
      case "voltage":
        resistance(device, device.resistance, sourceValue(device.source, time, side));
        break;
      case "current":
        // Positive source current points from b to a, as in the legacy solver.
        norton(device, 0, -sourceValue(device.source, time, side));
        break;
      case "c":
      case "l": {
        const old = previous.get(device.id);
        if (device.kind === "c") {
          if (step === 0) capacitors.push({ link: device, voltage: old?.voltage ?? device.initial, capacitance: device.value });
          else {
            const g = 2 * device.value / step;
            norton(device, g, -g * old!.voltage - old!.current);
          }
        } else if (step === 0) {
          inductorCurrents.push(device);
          norton(device, 0, old?.current ?? device.initial);
        } else {
          const g = step / (2 * device.value);
          norton(device, g, old!.current + g * old!.voltage);
        }
        break;
      }
    }
  }

  const forest = voltageForest(count, [...ideal, ...capacitors], (cycle, measured, expected) => {
    const links = cycle.map(constraint => constraint.link);
    const storedCaps = cycle.filter(constraint => constraint.capacitance !== undefined);
    if (!storedCaps.length) fail("graph-ideal-voltage-conflict", "contradiction", links, { measured, expected, unit: "V" });
    const impulse = storedCaps.length === 1 ?
      { value: storedCaps[0].capacitance! * (expected - measured), unit: "C" as const } : undefined;
    fail("graph-capacitor-voltage-impulse", "impulse", links, { measured, expected, unit: "V", impulse });
  });
  const { groups, offsets } = forest;
  const rhs = Array<number>(count).fill(0);
  const projected: LinearLink[] = [];
  const islandOf = setOf(count);
  for (const { link, conductance: g, bias } of ordinary) {
    const a = groups[link.a], b = groups[link.b];
    if (a === b) continue;
    if (g > 0) {
      projected.push({ a, b, g });
      islandOf.join(a, b);
    }
    const known = g * voltageDrop(offsets, link) + bias;
    rhs[a] -= known;
    rhs[b] += known;
  }
  // A prescribed current crossing a conductive island must balance another
  // prescribed current. Grounding the island must not silently absorb it.
  function currentCuts(island: (net: number) => number) {
    const cuts = new Map<number, Norton[]>();
    for (const term of ordinary) {
      const { link, bias } = term;
      const a = island(link.a), b = island(link.b);
      if (a === b || bias === 0) continue;
      for (const root of [a, b]) {
        const crossing = cuts.get(root);
        if (crossing) crossing.push(term);
        else cuts.set(root, [term]);
      }
    }
    return [...cuts].flatMap(([root, cut]) => {
      const imbalance = cut.reduce((sum, term) => sum + (island(term.link.a) === root ? term.bias : -term.bias), 0);
      const scale = cut.reduce((sum, { bias }) => sum + Math.abs(bias), 0);
      if (Math.abs(imbalance) <= scaledTolerance(scale, cut.length)) return [];
      const keys = openSwitches.filter(link => (island(link.a) === root) !== (island(link.b) === root));
      return [{ root, cut, imbalance, links: [...cut.map(term => term.link), ...keys] }];
    });
  }
  const conductingIsland = (net: number) => islandOf.root(groups[net]);
  if (inductorCurrents.length) {
    // If a source-only cut is contradictory even after allowing an arbitrary
    // inductor current change, an impulse cannot resolve that larger cut.
    const potentiallyConducting = setOf(count);
    for (const { a, b } of inductorCurrents) potentiallyConducting.join(conductingIsland(a), conductingIsland(b));
    for (const { imbalance, links } of currentCuts(net => potentiallyConducting.root(conductingIsland(net)))) {
      fail("graph-ideal-current-balance", "contradiction", links, { measured: imbalance, expected: 0, unit: "A" });
    }
  }
  for (const { root, cut, imbalance, links } of currentCuts(conductingIsland)) {
    const coils = inductorCurrents.filter(coil =>
      (conductingIsland(coil.a) === root) !== (conductingIsland(coil.b) === root));
    if (coils.length > 1) {
      fail("graph-inductor-current-impulse", "impulse", [...links, ...coils], { measured: imbalance, expected: 0, unit: "A" });
    }
    if (coils.length === 1) {
      const coil = coils[0];
      const current = cut.find(term => term.link === coil)?.bias ?? 0;
      const expected = current - imbalance * (conductingIsland(coil.a) === root ? 1 : -1);
      fail("graph-inductor-current-impulse", "impulse", [...links, ...coils], { measured: current, expected, unit: "A",
        impulse: { value: coil.value * (expected - current), unit: "V·s" } });
    }
    fail("graph-ideal-current-balance", "contradiction", links, { measured: imbalance, expected: 0, unit: "A" });
  }
  const solution = conductanceSystem(count, projected, rhs, fail);
  let voltages = offsets.map((offset, net) => offset + solution.values[groups[net]]);
  let gauges = groups.map(group => solution.islands[group]);
  if (inductorCurrents.length) {
    // Differentiated KCL on the remaining islands determines L voltages for
    // compatible current cuts. One arbitrary common gauge per island remains.
    const derivativeRhs = Array<number>(count).fill(0);
    const inductances = inductorCurrents.flatMap(link => {
      const a = solution.islands[groups[link.a]], b = solution.islands[groups[link.b]];
      if (a === b) return [];
      const g = 1 / link.value, fixed = g * voltageDrop(voltages, link);
      derivativeRhs[a] -= fixed;
      derivativeRhs[b] += fixed;
      return [{ a, b, g }];
    });
    if (inductances.length) {
      const correction = conductanceSystem(count, inductances, derivativeRhs, fail);
      voltages = voltages.map((voltage, net) => voltage + correction.values[gauges[net]]);
      gauges = gauges.map(gauge => correction.islands[gauge]);
    }
  }

  const sums = Array<number>(count).fill(0);
  const scales = Array<number>(count).fill(0);
  const physicalScales = Array<number>(count).fill(0);
  const states = new Map<string, State>();
  function record(link: Link, current: number, scale = Math.abs(current), observe = true) {
    if (!Number.isFinite(current) || !Number.isFinite(scale)) fail("graph-numerical-range", "numerical", [link]);
    sums[link.a] += current; sums[link.b] -= current;
    scales[link.a] += scale; scales[link.b] += scale;
    physicalScales[link.a] += Math.abs(current); physicalScales[link.b] += Math.abs(current);
    // A voltage across independent gauge islands is arbitrary, even when the
    // branch current is imposed. No numerical reading is published for it.
    if (observe && gauges[link.a] === gauges[link.b]) states.set(link.id, { voltage: voltageDrop(voltages, link), current });
  }
  ordinary.forEach(({ link, conductance, bias }, index) => {
    const branch = conductance * voltageDrop(voltages, link);
    record(link, branch + bias, Math.abs(branch) + Math.abs(bias), index >= model.portNets.length);
  });
  const physical = capacitors.length ? voltageForest(count, ideal, () => fail("graph-numerical-rank", "numerical")) : forest;
  if (capacitors.length) {
    // I_C = C d(Ua-Ub)/dt. Contract the real ideal-voltage constraints,
    // then use differentiated KVL to avoid assigning capacitor current to
    // an arbitrary spanning tree when C constraints are redundant.
    const derivativeRhs = Array<number>(count).fill(0);
    for (const [net, current] of sums.entries()) derivativeRhs[physical.groups[net]] -= current;
    const capacity = capacitors.map(({ link, capacitance }) => ({
      a: physical.groups[link.a], b: physical.groups[link.b], g: capacitance!,
    }));
    const derivative = conductanceSystem(count, capacity, derivativeRhs, fail).values;
    capacitors.forEach(({ link }, index) => {
      const { a, b, g } = capacity[index];
      record(link, g * (derivative[a] - derivative[b]));
    });
  }
  if (physical.nonunique.size) warn([...physical.nonunique].map(constraint => constraint.link));
  function recover(net: number, parent: number, upstream?: ForestEdge): number {
    let subtotal = sums[net];
    for (const edge of physical.edges[net]) if (edge.to !== parent) subtotal += recover(edge.to, net, edge);
    if (upstream) {
      const { constraint } = upstream;
      const { link } = constraint;
      record(link, (link.a === net ? -1 : 1) * subtotal,
        Math.abs(subtotal), !physical.nonunique.has(constraint));
    }
    return subtotal;
  }
  // Children of a given node may mutate sums[net] while recovering currents.
  // Capture the original subtotal on entry, then explicitly add child totals.
  for (const [net, root] of physical.groups.entries()) if (net === root) recover(net, -1);

  let maxResidual = 0;
  for (const [net, value] of sums.entries()) {
    const residual = Math.abs(value);
    maxResidual = Math.max(maxResidual, residual);
    // The conductance/history terms of a companion can be large while the
    // physical current is small. Check roundoff against both scales.
    const algorithmicTolerance = scaledTolerance(scales[net], count * 8) + 1e-11;
    const observableTolerance = scaledTolerance(physicalScales[net], count * 8) + 1e-10;
    if (residual > Math.min(algorithmicTolerance, observableTolerance)) {
      fail("graph-numerical-residual", "numerical", ordinary.filter(({ link }) => link.a === net || link.b === net)
        .map(({ link }) => link), { measured: residual, expected: 0, unit: "A" });
    }
  }
  if (voltages.some(value => !Number.isFinite(value))) fail("graph-numerical-range", "numerical");
  const portVoltage = model.portNets.map(link => voltageDrop(voltages, link));
  const portCurrent = companions.map(({ conductance, bias }, port) => conductance * portVoltage[port] + bias);
  const outgoing = portVoltage.map((voltage, port) =>
    (voltage + model.sections[port >> 1].impedanceOhm * portCurrent[port]) / 2);
  return { states, outgoing, maxResidual, portVoltage, portCurrent };
}


function readWave(history: PortHistory, time: number, side: Direction) {
  if (time < 0 || !history.times.length) return 0;
  let lo = 0, hi = history.times.length;
  while (lo < hi) {
    const middle = (lo + hi) >>> 1;
    if (atOrAfter(time, history.times[middle], side)) lo = middle + 1;
    else hi = middle;
  }
  if (!lo) return 0;
  const index = lo - 1;
  const leftTime = history.times[index], leftValue = history.values[index];
  if (lo === history.times.length || time <= leftTime) return leftValue;
  const rightTime = history.times[lo], rightValue = history.values[lo];
  return sameTime(time, rightTime) ? rightValue :
    leftValue + (rightValue - leftValue) * (time - leftTime) / (rightTime - leftTime);
}

function eventQueue() {
  const values: number[] = [];
  return {
    next: () => values[0] ?? Infinity,
    push(time: number) {
      let i = values.push(time) - 1;
      while (i) {
        const parent = (i - 1) >>> 1;
        if (values[parent] <= time) break;
        values[i] = values[parent];
        i = parent;
      }
      values[i] = time;
    },
    remove() {
      const time = values[0], last = values.pop()!;
      if (!values.length) return time;
      let i = 0;
      while (2 * i + 1 < values.length) {
        let child = 2 * i + 1;
        if (child + 1 < values.length && values[child + 1] < values[child]) child++;
        if (values[child] >= last) break;
        values[i] = values[child];
        i = child;
      }
      values[i] = last;
      return time;
    },
  };
}

function trace() {
  return { times: [] as number[], values: [] as number[] };
}

export function simulateGraphNetwork(
  model: GraphNetwork,
  options: { resolution?: number; progress?: (fraction: number) => void; reportDevices?: boolean; stopAfterInitialization?: boolean } = {},
): GraphWaveRun {
  const times: number[] = [];
  const ports = model.portNets.map(() => ({ times, values: [] as number[] }));
  const energy = { times, values: [] as number[] };
  const diagnostics = new Map<string, GraphDiagnostic>();
  const deviceTraces = new Map<string, { voltage: PortHistory; current: PortHistory }>();
  const unobservable = new Set<string>();
  const delays = model.sections.map(line => line.lengthM / line.velocityMS);
  const attenuation = model.sections.map(line => Math.exp(-(line.resistanceOhmM ?? 0) * line.lengthM / line.impedanceOhm));
  const queue = eventQueue(), eventTimes = [0];
  const { durationS } = model;
  const resolution = options.resolution ?? 100;
  const distributedFlags = model.sections.map(hasDistributedCoupling);
  const hasDistributed = distributedFlags.some(Boolean);
  const dynamic = hasDistributed || model.sections.some(section => section.initialProfile) ||
    model.devices.some(device => device.kind === "c" || device.kind === "l");
  const requestedCells = Math.min(256, Math.max(8, Math.ceil(resolution)));
  const cellsByLine = model.sections.map((section, index) => {
    if (!distributedFlags[index]) return 0;
    const rates = lineLossRates(section)!;
    return Math.max(requestedCells, Math.ceil(4 * delays[index] * Math.max(rates.voltage, rates.current)));
  });
  const distributed = model.sections.map((section, index) => {
    const cells = cellsByLine[index];
    return cells >= 8 && cells <= 256 ? createDistributedLine(section, cells) : null;
  });
  const totalFieldNodes = cellsByLine.reduce((total, cells) => total + (cells ? cells + 1 : 0), 0);
  const fieldLimit = 1_500_000;
  const minimumResistance = Math.min(...model.sections.map(section => section.impedanceOhm));
  const maximumResistance = Math.max(...model.sections.map(section => section.impedanceOhm));
  const storageTime = model.devices.flatMap(device => device.kind === "c" ? [minimumResistance * device.value] :
    device.kind === "l" ? [device.value / maximumResistance] : []);
  const lumpedStepS = Math.min(...delays, durationS / 6, ...storageTime.map(time => time * 10)) / resolution;
  const cellDelayS = Math.min(...distributed.flatMap(line => line ? [line.delayS] : []));
  // An integer number of integration steps per shortest characteristic cell
  // avoids linear-interpolation diffusion on a uniform line. Off-grid events
  // and other section delays still use the exact departure time and limit.
  const stepS = !dynamic ? 0 : Number.isFinite(cellDelayS)
    ? cellDelayS / Math.max(1, Math.ceil(cellDelayS / lumpedStepS)) : lumpedStepS;
  const stepLimit = 240_000, eventLimit = 50_000;
  let completedS = 0, maxResidual = 0, lastDeviceSample = -Infinity;
  let timeS = 0, phase: GraphDiagnostic["phase"] = "t=0-";
  function detail(
    code: string, category: GraphDiagnostic["category"], severity: GraphDiagnostic["severity"],
    links: readonly Link[], numbers?: Parameters<Failure>[3],
  ): GraphDiagnostic {
    return makeCircuitDiagnostic("transient-line", code, category, phase, {
      severity, timeS,
      elementIds: links.map(link => link.id),
      terminalIds: links.flatMap(link => link.terminals),
      netIds: links.flatMap(link => [model.nets[link.a][0], model.nets[link.b][0]]),
      ...numbers,
    });
  }
  function result(): GraphWaveRun {
    let minimumU = 0, maximumU = 0, minimumI = 0, maximumI = 0;
    function bounds(values: Iterable<number>) {
      let min = 0, max = 0;
      for (const value of values) { min = Math.min(value, min); max = Math.max(value, max); }
      return [min, max];
    }
    const distributedFields = distributed.map(line => line?.data() ?? null);
    for (const [index, section] of model.sections.entries()) {
      const field = distributedFields[index];
      if (field) {
        const [minU, maxU] = bounds(field.voltages), [minI, maxI] = bounds(field.currents);
        minimumU = Math.min(minimumU, minU); maximumU = Math.max(maximumU, maxU);
        minimumI = Math.min(minimumI, minI); maximumI = Math.max(maximumI, maxI);
        continue;
      }
      const left = lineInitialAt(section, 0), right = lineInitialAt(section, section.lengthM);
      const [forwardMin, forwardMax] = bounds([
        ...ports[index * 2].values, (left.u + section.impedanceOhm * left.i) / 2, (right.u + section.impedanceOhm * right.i) / 2,
      ]);
      const [backwardMin, backwardMax] = bounds([
        ...ports[index * 2 + 1].values, (left.u - section.impedanceOhm * left.i) / 2, (right.u - section.impedanceOhm * right.i) / 2,
      ]);
      minimumU = Math.min(minimumU, forwardMin + backwardMin);
      maximumU = Math.max(maximumU, forwardMax + backwardMax);
      minimumI = Math.min(minimumI, (forwardMin - backwardMax) / section.impedanceOhm);
      maximumI = Math.max(maximumI, (forwardMax - backwardMin) / section.impedanceOhm);
    }
    const sampleTimes = Float64Array.from(times);
    return {
      config: model, ports: ports.map(({ values }) => ({ times: sampleTimes, values: Float64Array.from(values) })),
      events: eventTimes, method: hasDistributed ? "distributed-characteristics" : dynamic ? "characteristics-trapezoid" : "exact-fronts",
      ...(hasDistributed ? { distributedFields } : {}),
      stepS, deviceEnergy: { times: sampleTimes, values: Float64Array.from(energy.values) },
      maxResidual, completedS, diagnostics: [...diagnostics.values()],
      ...(options.reportDevices ? { deviceTraces: Object.fromEntries(deviceTraces) } : {}),
      rangeU: [minimumU, maximumU], rangeI: [minimumI, maximumI],
    };
  }
  const fail: Failure = (code, category, links = [], numbers) => {
    throw new GraphSimulationError(detail(code, category, "error", links, numbers),
      ports[0]?.times.length ? result() : undefined);
  };
  function warn(links: readonly Link[]) {
    if (phase === "t=0-") return;
    const ids = [...new Set(links.map(link => link.id))].sort();
    const key = ids.join();
    if (!diagnostics.has(key)) diagnostics.set(key, detail("graph-nonunique-ideal-current", "nonunique", "warning", links));
    for (const id of ids) { unobservable.add(id); deviceTraces.delete(id); }
  }
  if (!Number.isFinite(resolution) || resolution < 2 || resolution > 10_000) {
    phase = "editing";
    fail("graph-invalid-resolution", "parameter");
  }
  const overBudget = cellsByLine.findIndex(cells => cells > 256);
  if (overBudget !== -1 || hasDistributed && totalFieldNodes * (1 + Math.ceil(durationS / stepS)) > fieldLimit) {
    phase = "editing";
    fail("graph-resolution-limit", "unsupported", overBudget === -1 ? [] : model.portNets.slice(overBudget * 2, overBudget * 2 + 2));
  }
  if (dynamic && Math.ceil(durationS / stepS) > stepLimit) {
    phase = "editing";
    fail("graph-resolution-limit", "unsupported", [], { measured: stepS, expected: durationS / stepLimit, unit: "s" });
  }

  let arrivals = 0;
  function enqueue(time: number) {
    if (time <= durationS) {
      if (++arrivals > eventLimit) fail("graph-event-limit", "unsupported");
      queue.push(time);
    }
  }
  for (const time of calendar(model.devices)) if (time > 0) enqueue(time);
  function incidentAt(t: number, side: Direction, port: number) {
    const index = port >> 1, section = model.sections[index];
    const direction = port % 2 ? 1 : -1;
    const travelS = delays[index];
    if (t < travelS && !sameTime(t, travelS) || sameTime(t, travelS) && side === "left") {
      const distance = Math.min(t, travelS) * section.velocityMS;
      const initial = lineInitialAt(section, direction === 1 ? section.lengthM - distance : distance);
      return (initial.u + direction * section.impedanceOhm * initial.i) / 2 *
        Math.exp(-(section.resistanceOhmM ?? 0) * distance / section.impedanceOhm);
    }
    const sourceTime = sameTime(t, travelS) ? 0 : t - travelS;
    const history = ports[port ^ 1];
    const value = dynamic ? readWave(history, sourceTime, side) : readExact(history, sourceTime, side);
    return value * attenuation[index];
  }

  function solveAt(time: number, side: Direction, states: ReadonlyMap<string, State>, h: number) {
    const prepared = distributed.map(line => line?.prepare(time, side));
    const companions = model.portNets.map((_, port) => {
      const section = port >> 1;
      if (prepared[section]) return prepared[section].companions[port % 2];
      const conductance = 1 / model.sections[section].impedanceOhm;
      return { conductance, bias: -2 * conductance * incidentAt(time, side, port) };
    });
    const boundary = solveBoundary(model, time, side, companions, states, h, fail, warn);
    const fieldFrames = prepared.map((line, index) => {
      const a = index * 2, b = a + 1;
      return line?.finalize(boundary.portVoltage[a], boundary.portVoltage[b], boundary.portCurrent[a], boundary.portCurrent[b]);
    });
    if (fieldFrames.some(frame => frame && (!frame.u.every(Number.isFinite) || !frame.i.every(Number.isFinite)))) {
      fail("graph-numerical-range", "numerical");
    }
    return { ...boundary, fieldFrames };
  }
  function readExact(history: PortHistory, time: number, side: Direction) {
    let lo = 0, hi = history.times.length;
    while (lo < hi) {
      const middle = (lo + hi) >>> 1;
      if (atOrAfter(time, history.times[middle], side)) lo = middle + 1;
      else hi = middle;
    }
    return lo ? history.values[lo - 1] : 0;
  }
  function storeBoundary(solved: ReturnType<typeof solveAt>) {
    if (hasDistributed && totalFieldNodes * (times.length + 1) > fieldLimit) fail("graph-resolution-limit", "unsupported");
    for (const [index, field] of solved.fieldFrames.entries()) {
      if (field) distributed[index]!.store(timeS, field);
    }
    times.push(timeS);
    for (const [port, value] of solved.outgoing.entries()) ports[port].values.push(value);
    const sampled = phase !== "integration" || timeS === durationS || timeS - lastDeviceSample >= durationS / 4000;
    if (options.reportDevices && sampled) {
      lastDeviceSample = timeS;
      for (const [id, state] of solved.states) {
        if (unobservable.has(id)) continue;
        const item = deviceTraces.get(id) ?? { voltage: trace(), current: trace() };
        item.voltage.times.push(timeS); item.voltage.values.push(state.voltage);
        item.current.times.push(timeS); item.current.values.push(state.current);
        deviceTraces.set(id, item);
      }
    }
    const storage = model.devices.reduce((sum, device) => {
      if (device.kind !== "c" && device.kind !== "l") return sum;
      const { voltage, current } = solved.states.get(device.id)!;
      return sum + device.value * (device.kind === "c" ? voltage ** 2 : current ** 2) / 2;
    }, 0);
    energy.values.push(storage);
    maxResidual = Math.max(maxResidual, solved.maxResidual);
    completedS = timeS;
  }
  function scheduleArrivals(
    before: readonly number[], after: readonly number[],
    fieldBefore: ReadonlyArray<LineFieldFrame | undefined>, fieldAfter: ReadonlyArray<LineFieldFrame | undefined>,
  ) {
    for (const [port, jump] of after.entries()) {
      if (distributed[port >> 1]) continue;
      const scale = Math.max(Math.abs(jump), Math.abs(before[port]));
      if (Math.abs(jump - before[port]) > scaledTolerance(scale, model.nets.length)) {
        enqueue(timeS + delays[port >> 1]);
      }
    }
    for (const [index, line] of distributed.entries()) {
      if (line && line.jumped(fieldBefore[index]!, fieldAfter[index]!)) enqueue(timeS + line.delayS);
    }
  }

  const before = solveAt(0, "left", new Map(), 0);
  phase = "t=0+";
  let solved = solveAt(0, "right", before.states, 0);
  storeBoundary(solved);
  if (options.stopAfterInitialization) return result();
  const initialOutgoing = model.portNets.map((_, port) => {
    const section = model.sections[port >> 1], left = port % 2 === 0;
    const initial = lineInitialAt(section, left ? 0 : section.lengthM);
    return (initial.u + (left ? 1 : -1) * section.impedanceOhm * initial.i) / 2;
  });
  scheduleArrivals(initialOutgoing, solved.outgoing, distributed.map(line => line?.initialFrame), solved.fieldFrames);
  let steps = 0;
  while (timeS < durationS) {
    const nextEvent = queue.next();
    const boundary = Math.min(nextEvent, durationS);
    const remaining = boundary - timeS;
    // Split the last two steps before a known boundary evenly. An almost
    // coincident regular step would leave a tiny trapezoidal companion step
    // and lose significant digits in the current through C.
    const regularEnd = timeS + stepS;
    const reachesBoundary = !dynamic || remaining <= stepS || sameTime(regularEnd, boundary);
    const next = reachesBoundary ? boundary
      : remaining < 2 * stepS ? timeS + remaining / 2 : regularEnd;
    const event = reachesBoundary && sameTime(nextEvent, boundary);
    const elapsed = next - timeS;
    phase = event ? "event" : "integration";
    timeS = next;
    if (++steps > stepLimit || elapsed <= 0) fail("graph-resolution-limit", "unsupported");
    if (dynamic) {
      solved = solveAt(next, event ? "left" : "right", solved.states, elapsed);
      storeBoundary(solved);
    }
    if (event || !dynamic) {
      if (event) {
        while (sameTime(queue.next(), next)) queue.remove();
        eventTimes.push(next);
      }
      const preJump = solved;
      solved = solveAt(next, "right", solved.states, 0);
      scheduleArrivals(preJump.outgoing, solved.outgoing, preJump.fieldFrames, solved.fieldFrames);
      storeBoundary(solved);
    }
    if (steps % 256 === 0) options.progress?.(completedS / durationS);
  }
  if (eventTimes.at(-1) !== durationS) eventTimes.push(durationS);
  options.progress?.(1);
  return result();
}
