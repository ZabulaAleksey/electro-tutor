import { geometryAfterRemoval, readSchematicGeometry, type SchematicGeometry } from "./schematic-geometry";
import { maxCircuitFileBytes } from "./document";
import { checkPartParameters } from "./drawing";
import { frozenComponent, readEditEquivalents } from "./topology-provenance";
import { moveSeriesEquivalent, reduceTopologyRlc } from "./topology-equivalence";
import { createCrossSlot, insertTopologyComponent, listTopologySlots, resolveTopologySlot, type TopologySide, type TopologySlot } from "./topology-slots";
import { removeDevicePreservingNets, validateCircuit, type CircuitComponent, type CircuitTopology, type CircuitWire } from "./topology";
import { removeParallelBranch } from "./topology-branch-removal";
import { componentsAffectedByConnection, normalizeEditableRlc, reducedComponentIds,
  type RlcEditEquivalent } from "./topology-edit-reduction";
import { connectTopologyPoints, listTopologyConnectionPoints, removeOpenTopologyDevice,
  type TopologyConnectionTarget, type TopologyPointConnection } from "./topology-point-connection";
import { breakTopologyWire, clearTopologyDevices, matchingOpenWire, planSeriesBypass, restoreTopologyWire } from "./topology-operations";

export type TopologyLabDocument = Readonly<{
  kind: "electrotutor-topology-lab";
  schemaVersion: 1 | 2 | 3;
  equivalents?: readonly RlcEditEquivalent[];
  brokenWires?: readonly CircuitWire[];
  topology: CircuitTopology;
  observedEndpoints: readonly string[];
  geometry?: SchematicGeometry;
  attachmentSides: readonly Readonly<{ componentId: string; side: TopologySide }>[];
}>;

export type TopologyCommand =
  | { type: "insert"; slot: TopologySlot; component: CircuitComponent }
  | { type: "connect-points"; first: TopologyConnectionTarget; second: TopologyConnectionTarget; component?: CircuitComponent;
    normalize?: boolean; protectedEndpoints?: readonly string[];
    geometry?: (result: TopologyPointConnection, normalized?: CircuitTopology) => SchematicGeometry | undefined }
  | { type: "normalize" }
  | { type: "move-series-equivalent"; slot: Extract<TopologySlot, { kind: "series" }>; componentId: string; extra: number }
  | { type: "remove"; componentId: string; mode: "device" | "branch" | "conductor" | "open"; protectedEndpoints?: readonly string[]; preserveObservations?: boolean; allowPortShort?: boolean }
  | { type: "break-wire" | "restore-wire"; wireId: string }
  | { type: "clear"; retainedIds: readonly string[] };

const historyLimit = 64;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const byId = (a: { id: string }, b: { id: string }) => compare(a.id, b.id);

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function checkBytes(text: string) {
  if (new TextEncoder().encode(text).length > maxCircuitFileBytes) throw Error("file-limit");
}

function checkComponent(part: CircuitComponent) {
  const fourTerminalLine = part.kind === "line" && part.terminals.length === 4
    && ["a", "b", "return-in", "return-out"].every((role, index) => part.terminals[index] === part.id + ":" + role);
  if (part.terminals.length !== 2 && !fourTerminalLine) throw Error("unsupported-component");
  checkPartParameters(part);
}

function normalizedOpenWires(input: Record<string, unknown>, graph: CircuitTopology): CircuitWire[] {
  if (input.schemaVersion === 1 || input.schemaVersion === 3 && input.brokenWires === undefined) return [];
  const stored = input.brokenWires;
  if (!Array.isArray(stored) || !stored.length || stored.length + graph.wires.length > 800) {
    throw Error("invalid-broken-wires");
  }
  const opened = (stored as unknown[]).map(item => {
    if (!isRecord(item) || Object.keys(item).length !== 3
      || typeof item.id !== "string" || typeof item.from !== "string" || typeof item.to !== "string") {
      throw Error("invalid-broken-wire");
    }
    return { id: item.id, from: item.from, to: item.to };
  });
  if (validateCircuit({ ...graph, wires: [...graph.wires, ...opened] }).length) throw Error("invalid-broken-wire");
  return opened.sort(byId);
}

// Insertion into a live graph can allocate the numeric ID of a broken wire.
// Keep reserved IDs with their breaks until the original wire is restored or removed.
export function avoidReservedWireIds(document: TopologyLabDocument, graph: CircuitTopology): CircuitTopology {
  if (!document.brokenWires?.length) return graph;
  const reserved = new Set(document.brokenWires.map(wire => wire.id));
  if (!graph.wires.some(wire => reserved.has(wire.id))) return graph;
  const used = new Set([
    ...reserved, ...graph.wires.map(wire => wire.id), ...graph.junctions,
    ...graph.components.flatMap(part => [part.id, ...part.terminals]),
  ]);
  let number = 1;
  const wires = graph.wires.map(wire => {
    if (!reserved.has(wire.id)) return wire;
    while (used.has("W" + number)) number++;
    const id = "W" + number++;
    used.add(id);
    return { ...wire, id };
  });
  return { ...graph, wires };
}

function validatedDocument(input: unknown): TopologyLabDocument {
  if (!isRecord(input) || input.kind !== "electrotutor-topology-lab" || (input.schemaVersion !== 1 && input.schemaVersion !== 2 && input.schemaVersion !== 3)) {
    throw Error("unsupported-version");
  }
  const { topology, observedEndpoints, attachmentSides } = input;
  const fields = ["kind", "schemaVersion", "topology", "observedEndpoints", "attachmentSides", "geometry"];
  if (input.schemaVersion >= 2) fields.push("brokenWires");
  if (input.schemaVersion === 3) fields.push("equivalents");
  if (Object.keys(input).some(key => !fields.includes(key)) || !Array.isArray(observedEndpoints) || !Array.isArray(attachmentSides)
    || validateCircuit(topology).length) {
    throw Error("invalid-topology-document");
  }
  const graph = topology as CircuitTopology;
  if (graph.components.length > 200 || graph.junctions.length > 400 || graph.wires.length > 800) {
    throw Error("topology-limit");
  }
  if (Object.keys(graph).length !== 3 || graph.wires.some((wire) => Object.keys(wire).length !== 3)
    || graph.components.some((part) => Object.keys(part).length !== 4)) {
    throw Error("invalid-topology-document");
  }
  graph.components.forEach(checkComponent);
  const opened = normalizedOpenWires(input, graph);
  const equivalents = readEditEquivalents(input.equivalents, graph, opened);
  const drawingGraph = opened.length ? { ...graph, wires: [...graph.wires, ...opened] } : graph;
  const endpoints = new Set([...graph.junctions, ...graph.components.flatMap((part) => part.terminals)]);
  const componentIds = new Set(graph.components.map(({ id }) => id));
  if (!observedEndpoints.every((id: unknown): id is string => typeof id === "string" && endpoints.has(id))
    || new Set(observedEndpoints).size !== observedEndpoints.length) {
    throw Error("invalid-observations");
  }
  const sides = new Set<string>();
  const hints = (attachmentSides as unknown[]).map((entry) => {
    if (!isRecord(entry) || Object.keys(entry).length !== 2 || typeof entry.componentId !== "string"
      || !componentIds.has(entry.componentId) || sides.has(entry.componentId)
      || (entry.side !== "left" && entry.side !== "right")) {
      throw Error("invalid-attachment-side");
    }
    sides.add(entry.componentId);
    return Object.freeze({ componentId: entry.componentId, side: entry.side });
  });
  const normalizedGraph = Object.freeze({
    components: Object.freeze([...graph.components].sort(byId).map(frozenComponent)),
    junctions: Object.freeze([...graph.junctions].sort(compare)),
    wires: Object.freeze([...graph.wires].sort(byId).map(({ id, from, to }) => Object.freeze({ id, from, to }))),
  });
  const document: TopologyLabDocument = Object.freeze({
    kind: "electrotutor-topology-lab",
    schemaVersion: input.schemaVersion,
    topology: normalizedGraph,
    ...(equivalents.length ? { equivalents } : {}),
    ...(opened.length ? { brokenWires: Object.freeze(opened.map(wire => Object.freeze(wire))) } : {}),
    observedEndpoints: Object.freeze([...observedEndpoints].sort(compare)),
    ...(input.geometry === undefined ? {} : { geometry: readSchematicGeometry(input.geometry, drawingGraph) }),
    attachmentSides: Object.freeze(hints.sort((a, b) => compare(a.componentId, b.componentId))),
  });
  checkBytes(JSON.stringify(document, null, 2));
  return document;
}

export function parseTopologyLabDocument(text: string): TopologyLabDocument {
  checkBytes(text);
  return validatedDocument(JSON.parse(text));
}

export class TopologySession {
  #document: TopologyLabDocument;
  #past: TopologyLabDocument[] = [];
  #future: TopologyLabDocument[] = [];

  constructor(text: string) {
    this.#document = parseTopologyLabDocument(text);
  }

  get document() { return this.#document; }
  get canUndo() { return this.#past.length > 0; }
  get canRedo() { return this.#future.length > 0; }

  listSlots() {
    return listTopologySlots(this.#document.topology, this.#document.observedEndpoints);
  }

  listConnectionPoints() {
    return listTopologyConnectionPoints(this.#document.topology);
  }

  crossSlot(from: string, to: string) {
    return createCrossSlot(this.#document.topology, from, to, this.#document.observedEndpoints);
  }

  reduction() {
    return reduceTopologyRlc(this.#document.topology, this.#document.observedEndpoints);
  }

  apply(command: TopologyCommand) {
    const { topology, observedEndpoints, attachmentSides } = this.#document;
    let next = topology;
    let sides = attachmentSides;
    let opened = this.#document.brokenWires ?? [];
    let geometry = this.#document.geometry;
    let equivalents = this.#document.equivalents ?? [];

    function reduce(pointDraft: CircuitTopology, protectedEndpoints: readonly string[], affectedComponentIds?: ReadonlySet<string>,
      boundaryEndpoints?: readonly string[]) {
      return normalizeEditableRlc(pointDraft, {
        observedEndpoints: protectedEndpoints, brokenWires: opened, equivalents, affectedComponentIds, boundaryEndpoints,
      });
    }

    function applyReduction(reduction: ReturnType<typeof normalizeEditableRlc>) {
      next = reduction.topology;
      equivalents = reduction.equivalents;
      if (!geometry) return;
      for (const step of reduction.geometrySteps) {
        geometry = geometryAfterRemoval(geometry, step.before, opened, [...step.after, ...opened], step.bypassTerminals);
      }
    }

    if (command.type === "insert") {
      next = avoidReservedWireIds(this.#document, insertTopologyComponent(topology, command.slot, command.component, observedEndpoints));
      if (command.slot.kind === "parallel") {
        sides = [...sides, { componentId: command.component.id, side: command.slot.side }];
      }
    } else if (command.type === "connect-points") {
      if (command.component) {
        checkComponent(command.component);
        const reserved = new Set(reducedComponentIds(equivalents));
        if ([command.component.id, ...command.component.terminals].some(id => reserved.has(id))) throw Error("reserved-component-id");
      }
      const result = connectTopologyPoints(topology, { ...command, brokenWires: opened });
      if (result.action === "noop") return;
      next = result.topology;
      if (result.restoredWireId) opened = opened.filter(({ id }) => id !== result.restoredWireId);
      const affected = command.component ? new Set([command.component.id]) : componentsAffectedByConnection(topology, next);
      const reduction = command.normalize === false ? undefined
        : reduce(next, [...observedEndpoints, ...(command.protectedEndpoints ?? [])], affected, result.branchBoundaries);
      geometry = command.geometry ? command.geometry(result, reduction?.geometrySteps.length ? reduction.topology : undefined)
        : geometry && geometryAfterRemoval(geometry, topology.wires, this.#document.brokenWires ?? [], [...next.wires, ...opened]);
      if (reduction) applyReduction(reduction);
    } else if (command.type === "normalize") {
      const reduction = reduce(topology, observedEndpoints);
      if (reduction.geometrySteps.length === 0) return;
      applyReduction(reduction);
    } else if (command.type === "move-series-equivalent") {
      const target = resolveTopologySlot(topology, command.slot, observedEndpoints);
      if (target.kind !== "series") throw Error("invalid-series-slot");
      next = avoidReservedWireIds(this.#document, moveSeriesEquivalent(topology, command.componentId, target.wireId, command.extra, observedEndpoints));
      if (next.wires !== topology.wires) {
        sides = sides.filter(({ componentId }) => componentId !== command.componentId);
      }
    } else if (command.type === "remove") {
      const removed = topology.components.find(part => part.id === command.componentId);
      if (!removed) return;
      const observed = command.preserveObservations ? observedEndpoints : [];
      const reserved = opened.map(wire => wire.id);
      if (command.mode === "conductor") {
        const planned = planSeriesBypass(topology, command.componentId, command.protectedEndpoints ?? observedEndpoints, command.allowPortShort);
        const restored = matchingOpenWire(opened, planned.wire);
        next = restoreTopologyWire(planned.topology, restored ?? planned.wire);
        if (restored) opened = opened.filter(wire => wire.id !== restored.id);
      } else if (command.mode === "branch") {
        next = removeParallelBranch(topology, command.componentId, observedEndpoints, reserved);
      } else if (command.mode === "open") {
        const protectedEndpoints = [...observedEndpoints, ...(command.protectedEndpoints ?? [])];
        next = removeOpenTopologyDevice(topology, command.componentId, protectedEndpoints, opened);
      } else {
        next = removeDevicePreservingNets(topology, command.componentId, observed, reserved);
      }
      const survivingIds = new Set(next.components.map(({ id }) => id));
      sides = sides.filter(({ componentId }) => survivingIds.has(componentId));
      const previousBreaks = this.#document.brokenWires ?? [];
      geometry = geometry && (command.mode === "open" || topology.components.some(part => part.kind === "port" ||
        part.kind === "line" && part.terminals.length === 4))
        ? geometryAfterRemoval(geometry, topology.wires, previousBreaks, [...next.wires, ...opened],
          command.mode === "conductor" ? removed.terminals : undefined)
        : undefined;
    } else if (command.type === "break-wire") {
      const cut = breakTopologyWire(topology, command.wireId);
      next = cut.topology;
      opened = [...opened, cut.wire];
    } else if (command.type === "restore-wire") {
      const wire = opened.find(item => item.id === command.wireId);
      if (!wire) throw Error("unknown-broken-wire");
      next = restoreTopologyWire(topology, wire);
      opened = opened.filter(item => item.id !== wire.id);
    } else if (command.type === "clear") {
      next = clearTopologyDevices(topology, command.retainedIds);
      sides = [];
      opened = [];
      geometry = undefined;
    } else {
      throw Error("unsupported-topology-command");
    }

    const endpoints = new Set([...next.junctions, ...next.components.flatMap(part => part.terminals)]);
    opened = opened.filter(wire => endpoints.has(wire.from) && endpoints.has(wire.to));
    const activeIds = new Set(next.components.map(({ id }) => id));
    equivalents = equivalents.filter(({ componentId }) => activeIds.has(componentId));
    const updated = validatedDocument({
      kind: this.#document.kind,
      schemaVersion: equivalents.length || this.#document.schemaVersion === 3 ? 3 : opened.length ? 2 : 1,
      topology: next,
      observedEndpoints: observedEndpoints.filter(endpoint => endpoints.has(endpoint)),
      attachmentSides: sides.filter(({ componentId }) => activeIds.has(componentId)),
      ...(equivalents.length ? { equivalents } : {}),
      ...(geometry ? { geometry } : {}),
      ...(opened.length ? { brokenWires: opened } : {}),
    });
    this.#commit(updated);
  }

  #commit(updated: TopologyLabDocument): boolean {
    if (JSON.stringify(updated) === JSON.stringify(this.#document)) return false;
    this.#past.push(this.#document);
    if (this.#past.length > historyLimit) this.#past.shift();
    this.#document = updated;
    this.#future = [];
    return true;
  }

  import(text: string) {
    return this.#commit(parseTopologyLabDocument(text));
  }

  undo() {
    const previous = this.#past.pop();
    if (!previous) return false;
    this.#future.push(this.#document);
    this.#document = previous;
    return true;
  }

  redo() {
    const next = this.#future.pop();
    if (!next) return false;
    this.#past.push(this.#document);
    this.#document = next;
    return true;
  }

  export() {
    return JSON.stringify(this.#document, null, 2);
  }
}
