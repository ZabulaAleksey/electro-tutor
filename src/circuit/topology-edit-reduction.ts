import { exactLcParameters, type LcTicks } from "../models/lc-nominal";
import { lcNominalTicks } from "../models/reactive-lc-graph";
import { reduceRlcPair } from "./rlc-reduction";
import { netlist, type CircuitComponent, type CircuitTopology, type CircuitWire } from "./topology";
import { removeOpenTopologyDevice } from "./topology-point-connection";

const nominal = { r: "ohm", l: "henry", c: "farad" } as const;
type Kind = keyof typeof nominal;
type PassivePart = CircuitComponent & { kind: Kind };

export type RlcEditStep = Readonly<{
  componentId: string;
  connection: "series" | "parallel";
  members: readonly [CircuitComponent, CircuitComponent];
  polarities: readonly [1 | -1, 1 | -1];
}>;

export type RlcEditEquivalent = Readonly<{ componentId: string; steps: readonly RlcEditStep[] }>;

type GeometryStep = Readonly<{
  before: readonly CircuitWire[];
  after: readonly CircuitWire[];
  bypassTerminals?: readonly string[];
}>;

type Options = {
  observedEndpoints: readonly string[];
  brokenWires: readonly CircuitWire[];
  equivalents: readonly RlcEditEquivalent[];
  affectedComponentIds?: ReadonlySet<string>;
  boundaryEndpoints?: readonly string[];
};

function eligible(part: CircuitComponent, protectedEndpoints: ReadonlySet<string>): part is PassivePart {
  const { kind } = part;
  if (kind !== "r" && kind !== "l" && kind !== "c" || part.terminals.length !== 2 ||
      part.terminals.some(id => protectedEndpoints.has(id))) return false;
  const value = part.parameters[nominal[kind]];
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return false;
  const keys = Object.keys(part.parameters);
  if (kind === "r") {
    return (part.parameters.changeAtS ?? 0) === 0 && keys.every(key => ["ohm", "changeAtS", "nextOhm"].includes(key));
  }
  return keys.every(key => [nominal[kind], "initial", "lcExact"].includes(key));
}

function exactPair(a: PassivePart, b: PassivePart, sum: boolean): LcTicks {
  const x = lcNominalTicks(a), y = lcNominalTicks(b);
  const cross = x.numerator * y.denominator + y.numerator * x.denominator;
  return sum
    ? { numerator: cross, denominator: x.denominator * y.denominator }
    : { numerator: x.numerator * y.numerator, denominator: cross };
}

/** Find the device terminals on nets the new conductor actually joined. */
export function componentsAffectedByConnection(before: CircuitTopology, after: CircuitTopology): ReadonlySet<string> {
  const original = new Map(netlist(before).flatMap(net => net.map(id => [id, net[0]] as const)));
  const joined = new Set(netlist(after).flatMap(net => {
    const origins = new Set(net.flatMap(id => original.has(id) ? [original.get(id)] : []));
    return origins.size > 1 ? net : [];
  }));
  return new Set(after.components.filter(part => part.terminals.some(id => joined.has(id))).map(({ id }) => id));
}

export function reducedComponentIds(equivalents: readonly RlcEditEquivalent[]): string[] {
  return equivalents.flatMap(({ steps }) => steps.flatMap(({ members }) =>
    members.flatMap(({ id, terminals }) => [id, ...terminals])));
}

function replaceSeries(topology: CircuitTopology, a: CircuitComponent, b: CircuitComponent,
  shared: readonly string[], parameters: CircuitComponent["parameters"]): CircuitTopology {
  const interior = new Set(shared);
  const retained = a.terminals.find(terminal => interior.has(terminal))!;
  const transferred = b.terminals.find(terminal => !interior.has(terminal))!;
  return {
    components: topology.components.filter(part => part !== b)
      .map(part => part === a ? { ...a, parameters } : part),
    junctions: topology.junctions.filter(id => !interior.has(id)),
    wires: topology.wires.filter(({ from, to }) => !interior.has(from) && !interior.has(to)).map(wire =>
      wire.from === transferred || wire.to === transferred ? {
        ...wire, from: wire.from === transferred ? retained : wire.from,
        to: wire.to === transferred ? retained : wire.to,
      } : wire),
  };
}

/** Preserve the original branch orientation, stable representative and unaffected wire identities. */
export function normalizeEditableRlc(original: CircuitTopology, options: Options) {
  const { observedEndpoints, brokenWires } = options;
  // The selected boundaries of a branch can remain observable even when no port
  // symbol is present. They only exclude a series merge through their net.
  const branchBoundaries = new Set(options.boundaryEndpoints ?? []);
  const protectedEndpoints = new Set([...observedEndpoints, ...brokenWires.flatMap(({ from, to }) => [from, to])]);
  const provenance = new Map(options.equivalents.map(item => [item.componentId, item]));
  const affected = options.affectedComponentIds && new Set(options.affectedComponentIds);
  const geometrySteps: GeometryStep[] = [];
  const analyticLc = original.components.some(part => part.kind === "port") &&
    original.components.every(part => ["port", "l", "c"].includes(part.kind));
  const coupledInductors = original.components.some(part => part.kind === "l" &&
    Object.keys(part.parameters).some(key => !["henry", "initial", "lcExact"].includes(key)));
  let topology = original;

  function advance(next: CircuitTopology, bypassTerminals?: readonly string[]) {
    geometrySteps.push({ before: topology.wires, after: next.wires, bypassTerminals });
    topology = next;
  }

  function step(): boolean {
    const nets = netlist(topology);
    const membership = new Map(nets.flatMap((net, index) => net.map(id => [id, index] as const)));
    const parts = topology.components.map(part => ({ part, nodes: part.terminals.map(id => membership.get(id)!) }));
    const incidence = new Map<number, number>();
    for (const { nodes } of parts) {
      for (const node of nodes) incidence.set(node, (incidence.get(node) ?? 0) + 1);
    }
    const candidates = parts.flatMap(({ part, nodes }) => (part.kind !== "l" || !coupledInductors) && eligible(part, protectedEndpoints)
      ? [{ part, nodes: [nodes[0], nodes[1]] as const }]
      : []);
    const canTouch = (id: string) => !affected || affected.has(id);

    for (const { part, nodes: [a, b] } of candidates) {
      if (a !== b || !canTouch(part.id) || (part.parameters.initial ?? 0) !== 0) continue;
      advance(removeOpenTopologyDevice(topology, part.id, observedEndpoints, brokenWires));
      provenance.delete(part.id);
      return true;
    }

    for (const [index, a] of candidates.entries()) {
      if (a.nodes[0] === a.nodes[1]) continue;
      for (const b of candidates.slice(index + 1)) {
        if (a.part.kind !== b.part.kind || b.nodes[0] === b.nodes[1] || !canTouch(a.part.id) && !canTouch(b.part.id)) continue;
        const parallel = a.nodes.every(node => b.nodes.includes(node));
        const shared = parallel ? undefined : a.nodes.find(node =>
          b.nodes.includes(node) && incidence.get(node) === 2 && nets[node].every(id => !protectedEndpoints.has(id) && !branchBoundaries.has(id)));
        if (!parallel && shared === undefined) continue;
        let equivalent: ReturnType<typeof reduceRlcPair>;
        try {
          equivalent = reduceRlcPair(a.part, b.part, a.nodes, b.nodes, shared);
        } catch (error) {
          // A valid original circuit can exceed the range of a representable numeric equivalent.
          if (!(error instanceof Error) || !error.message.startsWith("invalid-rlc-equivalent:")) throw error;
          continue;
        }
        if (!equivalent || "conflict" in equivalent) continue;
        const kind = a.part.kind;
        const [first, second] = equivalent.equation.members;
        const initial = first.polarity * equivalent.initial;
        const parameters = { ...a.part.parameters, [nominal[kind]]: equivalent.equation.value };
        if (kind !== "r") {
          if (analyticLc || Object.hasOwn(a.part.parameters, "lcExact") || Object.hasOwn(b.part.parameters, "lcExact")) {
            try {
              Object.assign(parameters, exactLcParameters(kind, exactPair(a.part, b.part, (shared !== undefined) !== (kind === "c"))));
            } catch (error) {
              if (!(error instanceof Error) || !["invalid-lc-value", "invalid-lc-exact-value"].includes(error.message)) throw error;
              continue;
            }
          }
          parameters.initial = initial;
        }
        const { part: retain } = a;
        const { part: remove } = b;
        const prior = [...provenance.get(retain.id)?.steps ?? [], ...provenance.get(remove.id)?.steps ?? []];
        provenance.set(retain.id, { componentId: retain.id, steps: [...prior, {
          componentId: retain.id,
          connection: equivalent.equation.connection,
          members: [retain, remove],
          polarities: [1, first.polarity * second.polarity as 1 | -1],
        }] });
        provenance.delete(remove.id);
        affected?.add(retain.id);
        if (shared === undefined) {
          const pruned = removeOpenTopologyDevice(topology, remove.id, observedEndpoints, brokenWires);
          advance({ ...pruned, components: pruned.components.map(part => part === retain ? { ...retain, parameters } : part) });
        } else {
          advance(replaceSeries(topology, retain, remove, nets[shared], parameters), remove.terminals);
        }
        return true;
      }
    }
    return false;
  }

  while (step()) { /* Each pass consumes one device. */ }
  return { topology, equivalents: [...provenance.values()], geometrySteps };
}
