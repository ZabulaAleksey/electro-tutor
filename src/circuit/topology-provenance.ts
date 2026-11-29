import { checkPartParameters } from "./drawing";
import type { RlcEditEquivalent, RlcEditStep } from "./topology-edit-reduction";
import { validateCircuit, type CircuitComponent, type CircuitTopology, type CircuitWire } from "./topology";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function frozenComponent(part: CircuitComponent): CircuitComponent {
  return Object.freeze({
    id: part.id, kind: part.kind, terminals: Object.freeze([...part.terminals]),
    parameters: Object.freeze(Object.fromEntries(Object.entries(part.parameters).sort(([a], [b]) => compare(a, b)))),
  });
}

export function readEditEquivalents(raw: unknown, graph: CircuitTopology,
  opened: readonly CircuitWire[] = []): readonly RlcEditEquivalent[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 200) throw Error("invalid-edit-equivalents");
  const seen = new Set<string>();
  const live = new Map(graph.components.map(part => [part.id, part]));
  const activeOwners = new Map(graph.components.flatMap(({ id, terminals }) => [id, ...terminals].map(key => [key, id] as const)));
  const structuralIds = new Set([...graph.junctions, ...graph.wires.map(({ id }) => id), ...opened.map(({ id }) => id)]);
  const familyOf = new Map<string, string>();
  const equivalents: RlcEditEquivalent[] = [];
  for (const entry of raw as unknown[]) {
    if (!isRecord(entry) || Object.keys(entry).length !== 2 || typeof entry.componentId !== "string" || seen.has(entry.componentId)
      || !Array.isArray(entry.steps) || entry.steps.length === 0 || entry.steps.length > 800) throw Error("invalid-edit-equivalent");
    seen.add(entry.componentId);
    const steps = (entry.steps as unknown[]).map((step): RlcEditStep => {
      if (!isRecord(step) || Object.keys(step).length !== 4 || typeof step.componentId !== "string"
        || (step.connection !== "series" && step.connection !== "parallel") || !Array.isArray(step.members) || step.members.length !== 2
        || !Array.isArray(step.polarities) || step.polarities.length !== 2 || step.polarities[0] !== 1
        || step.polarities[1] !== 1 && step.polarities[1] !== -1) throw Error("invalid-edit-equivalent-step");
      const [first, second] = step.members.map((member: unknown): CircuitComponent => {
        if (!isRecord(member) || Object.keys(member).length !== 4
          || validateCircuit({ components: [member], junctions: [], wires: [] }).length) throw Error("invalid-edit-equivalent-member");
        const part = member as CircuitComponent;
        if (part.terminals.length !== 2) throw Error("invalid-edit-equivalent-member");
        checkPartParameters(part);
        return frozenComponent(part);
      });
      if (first.id !== step.componentId || first.id === second.id || first.kind !== second.kind
        || !["r", "l", "c"].includes(first.kind)) throw Error("invalid-edit-equivalent-step");
      return Object.freeze({ componentId: step.componentId, connection: step.connection,
        members: Object.freeze([first, second] as const), polarities: Object.freeze([1, step.polarities[1]] as const) });
    });
    if (steps.at(-1)!.componentId !== entry.componentId) throw Error("invalid-edit-equivalent-step");
    const representative = live.get(entry.componentId);
    if (!representative) throw Error("invalid-edit-equivalent-representative");
    if (steps.at(-1)!.members[0].kind !== representative.kind) throw Error("invalid-edit-equivalent-step");
    for (const { members } of steps) for (const { id, terminals } of members) for (const key of [id, ...terminals]) {
      const previous = familyOf.get(key);
      const active = activeOwners.get(key);
      if (structuralIds.has(key) || previous !== undefined && previous !== representative.id
        || active !== undefined && active !== representative.id) throw Error("invalid-edit-equivalent-id-owner");
      familyOf.set(key, representative.id);
    }
    equivalents.push(Object.freeze({ componentId: entry.componentId, steps: Object.freeze(steps) }));
  }
  return Object.freeze(equivalents.sort((a, b) => compare(a.componentId, b.componentId)));
}
