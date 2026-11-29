import { reduceRlc, type RlcEquivalent } from "../circuit/rlc-reduction";
import { emptyDrawing } from "../circuit/drawing";
import { defaultCircuitSettings, parseCircuit, serializeCircuit } from "../circuit/document";
import { archivedAnchors, archivedLineEvents, archivedSelection, circuitToArchivedNetwork, isArchivedCircuit, networkToCircuit, preserveArchivedPositions } from "./circuit-archive";
import type { Layout } from "./NetworkEditor";
import { contactsOf, DEFAULT_NETWORK, hasLineLoss, inputContact, validateNetwork, type Network } from "./network";
import { transmissionCircuitAdapter } from "./circuit-adapter";
import { readDetached, type DetachedPart } from "./network-edit";
import { readInkDocument } from "./network-ink";
import { graphNetworkFromTopology, GraphSimulationError } from "./graph-network";
import { makeCircuitDiagnostic } from "../circuit/diagnostic";
import { netlist, type CircuitComponent, type CircuitTopology, type CircuitWire } from "../circuit/topology";

export const lineArchiveByteLimit = 320_000;
export const lineArchiveSize = (text: string) => new TextEncoder().encode(text).byteLength;
const versions = ["electrotutor-line-v2", "electrotutor-line-v3", "electrotutor-line-v4", "electrotutor-line-v5"];
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered);
  if (!object(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
}

export function sameNetwork(a: Network, b: Network): boolean {
  return JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
}

export function readLayout(input: unknown): Layout {
  if (!object(input)) return {};
  const entries = Object.entries(input).filter((entry): entry is [string, number] => {
    const [id, value] = entry;
    return /^@?[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(id) && typeof value === "number" &&
      Number.isFinite(value) && Math.abs(value) <= 1e6;
  });
  return Object.fromEntries(entries);
}

export function requiresV4(model: Network): boolean {
  return model.load.kind === "diode" ||
    contactsOf(model).some(link => link.resistanceOhm === undefined && !link.switch);
}

export function isLineArchiveGraph(text: string): boolean {
  return isArchivedCircuit(parseCircuit(text).drawing);
}

const distributedOverride = ["inductanceHenryM", "capacitanceFaradM", "conductanceSiemensM",
  "initialVoltageLeftV", "initialVoltageRightV", "initialCurrentLeftA", "initialCurrentRightA"];

export function hasDistributedLineOverrides(topology: CircuitTopology) {
  return topology.components.some(part => part.kind === "line"
    && distributedOverride.some(key => Object.hasOwn(part.parameters, key)));
}

function embeddedElectricalInput(text: string, detached: readonly DetachedPart[]) {
  const { drawing } = parseCircuit(text);
  const { topology } = drawing;
  const loose = new Set(detached.map(part => part.id));
  const linked = new Set(topology.wires.flatMap(({ from, to }) => [from, to]));
  const components = topology.components.filter(part => !loose.has(part.id) || part.terminals.some(pin => linked.has(pin)))
    .map(part => part.kind === "switch" && Object.hasOwn(part.parameters, "atS") && archivedSelection(drawing, part.id)?.kind === "contact"
      ? { ...part, parameters: { ...part.parameters, scheduled: true } } : part);
  const sources = components.filter(part => part.kind === "voltage" || part.kind === "current");
  const reference = archivedAnchors(drawing)?.reference ?? (sources.length === 1 ? sources[0].terminals[1] : undefined);
  return { topology: { ...topology, components }, reference, events: archivedLineEvents(drawing) };
}

export function sameEmbeddedLineCircuit(
  before: string, beforeDetached: readonly DetachedPart[], after: string, afterDetached: readonly DetachedPart[],
) {
  return before === after && beforeDetached === afterDetached ||
    JSON.stringify(embeddedElectricalInput(before, beforeDetached)) === JSON.stringify(embeddedElectricalInput(after, afterDetached));
}

/** The legacy diode inspector can replace a true, simple output short. */
export function matchesMountedOutputShort(text: string, model: Network, detached: readonly DetachedPart[]) {
  if (model.load.kind !== "open" && model.load.kind !== "wire" || !isLineArchiveGraph(text)) return false;
  const { topology, events } = embeddedElectricalInput(text, detached);
  if (JSON.stringify(ordered(events)) !== JSON.stringify(ordered(model.events))) return false;
  const original = networkToCircuit({ ...model, load: { id: model.load.id, kind: "open" } }).topology;
  const pins = original.components.flatMap(part => part.terminals);
  const index = (drawing: CircuitTopology) => new Map(netlist(drawing).flatMap((net, i) => net.map(pin => [pin, i] as const)));
  const expected = index(original), actual = index(topology);
  const load = original.components.find(part => part.id === model.load.id)!;
  const [a,b] = load.terminals;
  const groups = [expected.get(a),expected.get(b)];
  const canonical = (pin: string) => groups.includes(expected.get(pin)) ? groups[0] : expected.get(pin);
  const orderedComponents = (drawing: CircuitTopology) => ordered([...drawing.components].sort((a,b)=>a.id.localeCompare(b.id)));
  return JSON.stringify(orderedComponents(topology)) === JSON.stringify(orderedComponents(original)) &&
    pins.every(pin=>pins.every(other=>(canonical(pin)===canonical(other))===(actual.get(pin)===actual.get(other))));
}

/** Archived two-pin sections have one explicitly bound return conductor. */
export function projectEmbeddedLineGraph(text: string, durationS: number, detached: readonly DetachedPart[]) {
  const { topology, reference, events } = embeddedElectricalInput(text, detached);
  const { components } = topology;
  const lines = components.filter(part => part.kind === "line" && part.terminals.length === 2);
  if (lines.length && !reference) {
    throw new GraphSimulationError(makeCircuitDiagnostic("transient-line", "graph-implicit-return", "unsupported", "editing"));
  }
  const used = new Set([...topology.junctions, ...topology.wires.map(wire => wire.id),
    ...topology.components.flatMap(part => [part.id, ...part.terminals])]);
  const added: CircuitWire[] = [];
  const junctions = [...topology.junctions];
  const explicit = components.flatMap<CircuitComponent>(part => {
    if (part.kind === "open") {
      junctions.push(...part.terminals);
      return [];
    }
    if (part.kind === "bridge") return part.parameters.closed === false
      ? { ...part, kind: "switch", parameters: { closed: false } }
      : { ...part, kind: "r", parameters: { ohm: 0 } };
    if (part.kind !== "line" || part.terminals.length !== 2) return part;
    const pins = ["in", "out"].map(role => part.id + ":return-" + role);
    if (pins.some(pin => used.has(pin))) throw new GraphSimulationError(makeCircuitDiagnostic(
      "transient-line", "graph-implicit-return", "unsupported", "editing", { elementIds: [part.id], terminalIds: [...part.terminals] }));
    for (const pin of pins) {
      used.add(pin);
      let index = 1;
      while (used.has("returnLead" + index)) index++;
      const id = "returnLead" + index;
      used.add(id);
      added.push({ id, from: pin, to: reference! });
    }
    return { ...part, terminals: [...part.terminals, ...pins] };
  });
  const graph = graphNetworkFromTopology({ ...topology, components: explicit, junctions, wires: [...topology.wires, ...added] }, durationS);
  if (events.length > 64 || events.some(event => !event || typeof event.target !== "string" ||
    typeof event.atS !== "number" || !Number.isFinite(event.atS) || event.atS < 0 ||
    !(event.kind === "switch" ? event.value === 0 || event.value === 1 :
      event.kind === "resistance" && typeof event.value === "number" && Number.isFinite(event.value) && event.value >= 0))) {
    throw new GraphSimulationError(makeCircuitDiagnostic("transient-line", "graph-invalid-archived-event", "parameter", "editing"));
  }
  graph.devices = graph.devices.map(device => {
    if (device.kind !== "r" && device.kind !== "switch") return device;
    const kind = device.kind === "r" ? "resistance" : "switch";
    const changes = events.filter(event => event.target === device.id && event.kind === kind && event.atS <= durationS)
      .map(({ atS, value }) => ({ atS, value }));
    return changes.length ? { ...device, changes } : device;
  });
  return graph;
}

type LineCircuitAnalysis = {
  model: Network;
  equivalents: ReadonlyMap<string, RlcEquivalent>;
  resultPolarity: ReadonlyMap<string, 1 | -1>;
};

export function analyzeLineCircuit(text: string, acceptedModel?: Network): LineCircuitAnalysis {
  const { drawing } = parseCircuit(text);
  if (isArchivedCircuit(drawing)) {
    return { model: circuitToArchivedNetwork(drawing), equivalents: new Map(), resultPolarity: new Map() };
  }
  const matches = (model: Network) => acceptedModel && sameNetwork({ ...model, durationS: acceptedModel.durationS }, acceptedModel);
  const reduce = (): LineCircuitAnalysis => {
    const { topology } = drawing;
    const reduced = reduceRlc(topology);
    if (!reduced.ok) throw Error("inconsistent-initial-state:" + reduced.conflict.components.join(","));
    try {
      const { model, resultPolarity } = transmissionCircuitAdapter.convert(reduced.topology);
      return { model, resultPolarity, equivalents: reduced.equivalents };
    } catch (error) {
      // An equivalent can exceed the solver limits even when its members fit.
      if (!reduced.equivalents.size || !/component-out-of-range|invalid-component/.test(String(error))) throw error;
      const { model, resultPolarity } = transmissionCircuitAdapter.convert(topology);
      return { model, resultPolarity, equivalents: new Map() };
    }
  };
  if (!acceptedModel) return reduce();

  let current: LineCircuitAnalysis | undefined;
  let diagnostic: unknown;
  try {
    current = reduce();
    if (matches(current.model)) return current;
  } catch (error) {
    diagnostic = error;
  }
  // Retain a saved result from versions that had neither physical RLC
  // reduction nor L/C initial conditions in the free-graph adapter.
  const { topology } = drawing;
  try {
    const legacy = transmissionCircuitAdapter.convert({
      ...topology,
      components: topology.components.map(component => {
        if (component.kind !== "l" && component.kind !== "c" || !Object.hasOwn(component.parameters, "initial")) return component;
        const parameters = { ...component.parameters };
        delete parameters.initial;
        return { ...component, parameters };
      }),
    });
    if (matches(legacy.model)) return { model: legacy.model, resultPolarity: new Map(), equivalents: new Map() };
  } catch {
    // Only a graph that exactly reproduces the saved result is accepted.
  }
  if (current) return current;
  throw diagnostic;
}

export function decodeLineCircuit(text: string): Network {
  return analyzeLineCircuit(text).model;
}

export function matchesLineCircuit(text: string, model: Network): boolean {
  try {
    return sameNetwork({ ...analyzeLineCircuit(text, model).model, durationS: model.durationS }, model);
  } catch {
    return false;
  }
}

export function readLineArchive(text: string, draft = false) {
  if (lineArchiveSize(text) > lineArchiveByteLimit) throw Error("file-limit");
  const input: unknown = JSON.parse(text);
  if (!object(input)) throw Error("schema");
  const version = draft ? 5 : versions.indexOf(String(input.schema)) + 2;
  if (version < 2) throw Error("schema");
  const errors = validateNetwork(input.model);
  if (errors.length) throw Error(errors.join("; "));
  const archived = input.model as Network;
  if (version < 5 && (inputContact(archived) || archived.source.currentA !== undefined || hasLineLoss(archived) || contactsOf(archived).some(link => link.component)) ||
      version === 2 && contactsOf(archived).length || version < 4 && requiresV4(archived)) {
    throw Error("schema");
  }
  const empty = version === 5 && input.empty === true;
  const model = empty ? structuredClone(DEFAULT_NETWORK) : archived;
  const layout = readLayout(input.layout);
  const detached = version === 5 ? readDetached(input.detached) : [];
  let existing: string | undefined;
  if (typeof input.circuit === "string") {
    if (!empty && matchesLineCircuit(input.circuit, model)) {
      existing = input.circuit;
    } else if (draft || input.schema === "electrotutor-line-v5") {
      try {
        parseCircuit(input.circuit);
        existing = input.circuit;
      } catch {
        // Older drafts may have optional editor data that cannot be read.
      }
    }
  }
  if (version === 5 && input.pointMounted === true && existing === undefined) throw Error("invalid-document");
  const circuit = existing ?? serializeLineCircuit(model, layout, detached, empty);
  // Confirm that geometry is usable before changing the editor or Worker.
  if (!existing) parseCircuit(circuit);
  const pointMounted = version === 5 && input.pointMounted === true && existing !== undefined;
  const { ink, links: inkLinks } = version === 5 ? readInkDocument(input.ink, input.inkLinks, model, detached, empty,
    pointMounted ? parseCircuit(circuit).drawing : undefined) : { ink: [], links: [] };
  return { model, layout, detached, ink, inkLinks, empty, circuit, ...(pointMounted ? { pointMounted: true } : {}) };
}


export function serializeLineCircuit(model: Network, layout: Layout, detached: DetachedPart[], empty: boolean, previous?: string): string {
  const drawing = empty ? emptyDrawing() : networkToCircuit(model, layout, detached);
  if (previous && !empty) {
    const prior = parseCircuit(previous);
    return serializeCircuit(preserveArchivedPositions(drawing, prior.drawing), prior.settings, prior.title);
  }
  return serializeCircuit(drawing, defaultCircuitSettings);
}
