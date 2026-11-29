import { isGroup, readCircuit, type Circuit } from "../models/reactive-two-port";
import { analyzeLcTopology, lcBranchTicks, type LcPortAnalysis } from "../models/reactive-lc-graph";
import { CircuitDiagnosticError, diagnosticOf, makeCircuitDiagnostic, type CircuitDiagnostic } from "./diagnostic";
import { maxCircuitFileBytes, parseCircuit } from "./document";
import { splitReactivePort } from "./reactive-lc-mode";
import { sameLcPortResponse } from "./reactive-lc-simplification";
import { parseTopologyLabDocument, TopologySession, type TopologyLabDocument } from "./topology-session";
import type { TopologySlot } from "./topology-slots";
import { removeDevicePreservingNets, validateCircuit, type CircuitComponent, type CircuitTopology, type CircuitWire } from "./topology";

const treeArchiveFormat = "electrotutor-reactive-two-port-v1";
const treeArchiveByteLimit = 16_000;
const labArchiveKind = "electrotutor-topology-lab";
const port: CircuitComponent = { id: "P1", kind: "port", terminals: ["P1:a", "P1:b"], parameters: {} };
type SeriesSlot = Extract<TopologySlot, { kind: "series" }>;

function labDocument(topology: CircuitTopology): TopologyLabDocument {
  return parseTopologyLabDocument(JSON.stringify({
    kind: labArchiveKind, schemaVersion: 1, topology,
    observedEndpoints: splitReactivePort(topology).port, attachmentSides: [],
  }));
}

function topologyFromTree(circuit: Circuit): CircuitTopology {
  const components = [port];
  const junctions: string[] = [];
  const wires: CircuitWire[] = [];
  const counters = { l: 0, c: 0 };

  function place(node: Circuit, from: string, to: string) {
    if (isGroup(node)) {
      if (node.kind === "parallel") {
        place(node.left, from, to);
        place(node.right, from, to);
      } else {
        const middle = "J" + (junctions.length + 1);
        junctions.push(middle);
        place(node.left, from, middle);
        place(node.right, middle, to);
      }
      return;
    }
    const id = node.kind.toUpperCase() + ++counters[node.kind];
    const terminals = [id + ":a", id + ":b"];
    const parameters: CircuitComponent["parameters"] = node.kind === "l" ? { henry: node.value / 1000, initial: 0 }
      : { farad: node.value / 1_000_000, initial: 0 };
    components.push({ id, kind: node.kind, terminals, parameters });
    wires.push({ id: "W" + (wires.length + 1), from, to: terminals[0] });
    wires.push({ id: "W" + (wires.length + 1), from: terminals[1], to });
  }

  place(circuit, port.terminals[0], port.terminals[1]);
  return { components, junctions, wires };
}

export function newLcExperiment(circuit: Circuit = {
  kind: "series",
  left: { kind: "l", value: 10 },
  right: { kind: "c", value: 100 },
}): TopologyLabDocument {
  return labDocument(topologyFromTree(circuit));
}

function lcPortTopology(topology: CircuitTopology) {
  try { return splitReactivePort(topology); }
  catch (error) {
    if (error instanceof Error && error.message === "invalid-lc-port") {
      const ports = topology.components.filter(part => part.kind === "port");
      throw new CircuitDiagnosticError(makeCircuitDiagnostic("reactive-lc", error.message, "editing", "editing", {
        elementIds: ports.map(part => part.id), terminalIds: ports.flatMap(part => part.terminals),
      }));
    }
    throw error;
  }
}

export function analyzeLcExperiment(document: TopologyLabDocument): LcPortAnalysis {
  const { topology, port } = lcPortTopology(document.topology);
  return analyzeLcTopology(topology, port);
}

export type LcEditorAnalysis = LcPortAnalysis | { kind: "limit" };

export function evaluateLcEditorDocument(document: TopologyLabDocument): {
  result: LcEditorAnalysis; diagnostic?: CircuitDiagnostic;
} {
  const { topology, port } = lcPortTopology(document.topology);
  try { return { result: analyzeLcTopology(topology, port) }; }
  catch (error) {
    if (!(error instanceof Error) || error.message !== "lc-graph-limit") throw error;
    // The solver can refuse the matrix before reading components. Large
    // editable archives still have to contain supported, valid components.
    for (const part of topology.components) lcBranchTicks(part);
    return { result: { kind: "limit" }, diagnostic: diagnosticOf(error) };
  }
}

export function analyzeLcEditorDocument(document: TopologyLabDocument): LcEditorAnalysis {
  return evaluateLcEditorDocument(document).result;
}

/** Legacy geometry is validated by its reader and then replaced by SVG auto-layout. */
export function readLcExperiment(text: string): TopologyLabDocument {
  const size = new TextEncoder().encode(text).length;
  if (size > maxCircuitFileBytes) throw Error("file-limit");
  const raw: unknown = JSON.parse(text);
  if (!raw || typeof raw !== "object") throw Error("unsupported-version");
  let document: TopologyLabDocument;
  if ("kind" in raw && raw.kind === labArchiveKind) {
    try { document = parseTopologyLabDocument(text); }
    catch (error) {
      // A structurally valid draft can be rejected by the common parser
      // before the LC calculator sees its physical nominal.
      if (error instanceof Error && ["invalid-parameter", "invalid-lc-exact-value"].includes(error.message)
        && "topology" in raw && !validateCircuit(raw.topology).length) {
        const { topology, port } = lcPortTopology(raw.topology as CircuitTopology);
        try { analyzeLcTopology(topology, port); }
        catch (reason) {
          if (diagnosticOf(reason)?.category === "parameter") throw reason;
        }
        for (const part of topology.components) lcBranchTicks(part);
      }
      throw error;
    }
    const terminals = lcPortTopology(document.topology).port;
    if (terminals.some(terminal => !document.observedEndpoints.includes(terminal))) {
      document = parseTopologyLabDocument(JSON.stringify({
        ...document, observedEndpoints: [...new Set([...document.observedEndpoints, ...terminals])],
      }));
    }
  } else if ("schema" in raw && raw.schema === treeArchiveFormat) {
    if (size > treeArchiveByteLimit) throw Error("file-limit");
    const circuit = "circuit" in raw ? readCircuit(raw.circuit) : null;
    if (!circuit) throw Error("invalid-lc-value");
    document = labDocument(topologyFromTree(circuit));
  } else {
    document = labDocument(parseCircuit(text).drawing.topology);
  }
  analyzeLcEditorDocument(document);
  return document;
}

function prepareMove(document: TopologyLabDocument) {
  if (document.topology.components.some(part => (part.parameters.initial ?? 0) !== 0)) {
    throw Error("lc-move-initial-state");
  }
  const before = analyzeLcExperiment(document);
  if (before.kind !== "finite") throw Error("lc-move-equivalence");
  const session = new TopologySession(JSON.stringify(document));
  const slots = session.listSlots().filter((slot): slot is SeriesSlot => slot.kind === "series");
  return { before, session, slots };
}

function tryMove(session: TopologySession, before: LcPortAnalysis, componentId: string, slot: SeriesSlot) {
  session.apply({ type: "move-series-equivalent", slot, componentId, extra: 0 });
  if (!session.canUndo) throw Error("lc-move-noop");
  const next = session.document;
  if (!sameLcPortResponse(before, analyzeLcExperiment(next))) throw Error("lc-move-equivalence");
  return next;
}

export function moveLcExperiment(document: TopologyLabDocument, componentId: string, wireId: string): TopologyLabDocument {
  const { before, session, slots } = prepareMove(document);
  const slot = slots.find(target => target.wireId === wireId);
  if (!slot) throw Error("invalid-series-slot");
  return tryMove(session, before, componentId, slot);
}

export function lcMoveTargets(document: TopologyLabDocument, componentId: string): readonly string[] {
  if (!document.topology.components.some(part => part.id === componentId && part.kind === "l")) return [];
  try {
    const { before, session, slots } = prepareMove(document);
    return slots.flatMap(slot => {
      try {
        tryMove(session, before, componentId, slot);
        return [slot.wireId];
      } catch { return []; }
      finally { session.undo(); }
    });
  } catch { return []; }
}

export function removeLcPart(document: TopologyLabDocument, id: string): TopologyLabDocument {
  const removed = document.topology.components.find(part => part.id === id);
  if (!removed || removed.kind === "port") return document;
  const topology = removeDevicePreservingNets(document.topology, id, document.observedEndpoints);
  return parseTopologyLabDocument(JSON.stringify({
    ...document, topology,
    equivalents: document.equivalents?.filter(item => item.componentId !== id),
    attachmentSides: document.attachmentSides.filter(hint => hint.componentId !== id),
  }));
}
