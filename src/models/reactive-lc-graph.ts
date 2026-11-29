import { CircuitDiagnosticError, diagnosticOf, makeCircuitDiagnostic } from "../circuit/diagnostic";
import { netlist, type CircuitComponent, type CircuitTopology, type ElementId } from "../circuit/topology";
import {
  add, exactQuotient, gcd, multiply, reduce, scale, shift,
  type Fraction, type Polynomial,
} from "./lc-polynomial";
import { isNominal, MAX_VALUE, MIN_VALUE } from "./reactive-two-port";
import { readExactLcNominal, type LcTicks } from "./lc-nominal";
export type { LcTicks } from "./lc-nominal";

export const MAX_LC_GRAPH_COMPONENTS = 24;
export const MAX_LC_GRAPH_NETS = 12;

export function lcNominalDiagnostic(part: CircuitComponent, value: unknown, code = "invalid-lc-value") {
  const inductive = part.kind === "l";
  const scale = inductive ? 1000 : 1_000_000;
  const minimum = MIN_VALUE / scale;
  const maximum = MAX_VALUE / scale;
  const measured = typeof value === "number" && Number.isFinite(value) ? value : undefined;
  const expected = measured === undefined ? undefined : measured < minimum ? minimum : measured > maximum ? maximum : undefined;
  return makeCircuitDiagnostic("reactive-lc", code, "parameter", "editing", {
    elementIds: [part.id], terminalIds: [...part.terminals], measured, expected, unit: inductive ? "H" : "F",
  });
}

export function lcNominalTicks(part: CircuitComponent): LcTicks {
  const { kind, parameters } = part;
  const value = kind === "l" ? parameters.henry : parameters.farad;
  let exact: LcTicks | undefined;
  try {
    exact = readExactLcNominal(part);
  } catch (error) {
    if (error instanceof Error && error.message === "invalid-lc-exact-value") {
      throw new CircuitDiagnosticError(lcNominalDiagnostic(part, value, error.message));
    }
    throw error;
  }
  if (exact) return exact;
  const nominal = typeof value === "number" ? value * (kind === "l" ? 1000 : 1_000_000) : undefined;
  if (!isNominal(nominal)) throw new CircuitDiagnosticError(lcNominalDiagnostic(part, value));
  return { numerator: BigInt(Math.round(nominal * 1000)), denominator: 1n };
}

export function lcBranchTicks(part: CircuitComponent,
  readTicks: (part: CircuitComponent) => LcTicks = lcNominalTicks, netIds: string[] = []): LcTicks {
  if ((part.kind !== "l" && part.kind !== "c") || part.terminals.length !== 2) {
    throw new CircuitDiagnosticError(makeCircuitDiagnostic("reactive-lc", "invalid-lc-component", "unsupported", "editing", {
      elementIds: [part.id], terminalIds: [...part.terminals], netIds,
    }));
  }
  const value = part.parameters[part.kind === "l" ? "henry" : "farad"];
  try {
    const ticks = readTicks(part);
    if (ticks.numerator <= 0n || ticks.denominator <= 0n) {
      throw new CircuitDiagnosticError(lcNominalDiagnostic(part, value));
    }
    return ticks;
  } catch (error) {
    const known = diagnosticOf(error);
    if (known) throw new CircuitDiagnosticError({ ...known, netIds });
    throw error;
  }
}

function graphLimit(measured: number, expected: number) {
  return new CircuitDiagnosticError(makeCircuitDiagnostic("reactive-lc", "lc-graph-limit", "unsupported", "frequency", {
    severity: "warning", measured, expected, unit: "1",
  }));
}

export type LcPortAnalysis =
  | { kind: "open" | "short" }
  | { kind: "finite"; impedance: Fraction; nodeCount: number };

function determinant(matrix: readonly Polynomial[][]): Polynomial {
  const count = matrix.length;
  if (count === 0) return [1n];
  const work = matrix.map(row => row.slice());
  let previous: Polynomial = [1n];
  // At real q > 0 the connected grounded Laplacian is positive definite,
  // as is every leading principal minor. No symbolic pivot can vanish identically.
  for (let k = 0; k < count - 1; k++) {
    const pivot = work[k][k];
    for (let i = k + 1; i < count; i++) {
      for (let j = k + 1; j < count; j++) {
        const numerator = add(multiply(work[i][j], pivot),
          scale(multiply(work[i][k], work[k][j]), -1n));
        work[i][j] = exactQuotient(numerator, previous);
      }
    }
    previous = pivot;
  }
  return work[count - 1][count - 1];
}

/**
 * Uses exact nominal ticks shared with the LC tree. The internal variable
 * t = q², q = s/(1000 rad/s), keeps the grounded matrix degree small.
 */
export function analyzeLcTopology(
  topology: CircuitTopology, port: readonly [ElementId, ElementId],
  readTicks: (part: CircuitComponent) => LcTicks = lcNominalTicks,
): LcPortAnalysis {
  if (topology.components.length > MAX_LC_GRAPH_COMPONENTS) {
    throw graphLimit(topology.components.length, MAX_LC_GRAPH_COMPONENTS);
  }
  // A non-finite physical value would otherwise fail generic topology
  // validation before its owner can be identified.
  const malformed = topology.components.find(part => {
    if (part.kind !== "l" && part.kind !== "c") return false;
    const value = part.parameters[part.kind === "l" ? "henry" : "farad"];
    return typeof value === "number" && !Number.isFinite(value);
  });
  if (malformed) lcBranchTicks(malformed, readTicks);
  const nets = netlist(topology);
  const netOf = new Map(nets.flatMap((net, index) => net.map(endpoint => [endpoint, index] as const)));
  const source = netOf.get(port[0]);
  const reference = netOf.get(port[1]);
  if (source === undefined || reference === undefined || port[0] === port[1]) {
    throw new CircuitDiagnosticError(makeCircuitDiagnostic("reactive-lc", "invalid-lc-port", "editing", "editing", {
      terminalIds: port.filter(id => netOf.has(id)),
    }));
  }

  const branches = topology.components.map(part => {
    const { kind, terminals } = part;
    const ticks = lcBranchTicks(part, readTicks, [...new Set(terminals.map(id => nets[netOf.get(id)!][0]))]);
    const n = kind === "l" ? 1000n * ticks.denominator : ticks.numerator;
    const d = kind === "l" ? ticks.numerator : 1_000_000n * ticks.denominator;
    const common = gcd(n, d);
    return { from: netOf.get(terminals[0])!, to: netOf.get(terminals[1])!, kind,
      numerator: n / common, denominator: d / common };
  }).filter(branch => branch.from !== branch.to);
  if (source === reference) return { kind: "short" };
  const connected = new Set([source]);
  for (const node of connected) {
    for (const branch of branches) {
      if (branch.from === node) connected.add(branch.to);
      if (branch.to === node) connected.add(branch.from);
    }
  }
  if (!connected.has(reference)) return { kind: "open" };
  if (connected.size > MAX_LC_GRAPH_NETS) throw graphLimit(connected.size, MAX_LC_GRAPH_NETS);
  const active = branches.filter(branch => connected.has(branch.from));
  const nodes = [source, ...[...connected].filter(node => node !== source && node !== reference)];
  const rowOf = new Map(nodes.map((node, index) => [node, index]));

  // qY_L = 1000/ticks; qY_C = t*ticks/1_000_000. Clear the
  // rational denominators, including derived nominal values between ticks.
  const weight = active.reduce((common, branch) =>
    common / gcd(common, branch.denominator) * branch.denominator, 1n);
  const matrix = nodes.map(() => nodes.map<Polynomial>(() => [0n]));
  for (const { from, to, kind, numerator, denominator } of active) {
    const coefficient = numerator * (weight / denominator);
    const branch = kind === "l" ? [coefficient] : [0n, coefficient];
    const a = rowOf.get(from);
    const b = rowOf.get(to);
    if (a !== undefined) matrix[a][a] = add(matrix[a][a], branch);
    if (b !== undefined) matrix[b][b] = add(matrix[b][b], branch);
    if (a !== undefined && b !== undefined) {
      matrix[a][b] = add(matrix[a][b], scale(branch, -1n));
      matrix[b][a] = matrix[a][b];
    }
  }

  const atQ = (polynomial: Polynomial): Polynomial =>
    polynomial.flatMap((coefficient, i) => i ? [0n, coefficient] : [coefficient]);
  const minor = determinant(matrix.slice(1).map(row => row.slice(1)));
  const impedance = reduce(shift(scale(atQ(minor), weight), 1), atQ(determinant(matrix)));
  return { kind: "finite", impedance, nodeCount: connected.size };
}
