import { matchingOpenWire } from "./topology-operations";
import { addComponent, netlist, removeDevicePreservingNets, validateCircuit,
  type CircuitComponent, type CircuitTopology, type CircuitWire } from "./topology";

export type TopologyConnectionTarget =
  | Readonly<{ kind: "terminal"; terminalId: string }>
  | Readonly<{ kind: "junction"; junctionId: string }>
  | Readonly<{ kind: "wire"; wireId: string }>;

export type TopologyConnectionPoint = Readonly<{
  id: string;
  netId: string;
  target: TopologyConnectionTarget;
}>;

type WireTap = Readonly<{ wireId: string; junctionId: string; newWireId: string }>;

export type TopologyPointConnection = Readonly<{
  action: "noop" | "wire" | "branch" | "series";
  topology: CircuitTopology;
  taps: readonly WireTap[];
  branchBoundaries?: readonly [string, string];
  restoredWireId?: string;
}>;

export type TopologyPointConnectionRequest = Readonly<{
  first: TopologyConnectionTarget;
  second: TopologyConnectionTarget;
  component?: CircuitComponent;
  brokenWires?: readonly CircuitWire[];
}>;

export function topologyConnectionPointId(target: TopologyConnectionTarget): string {
  switch (target.kind) {
    case "terminal": return "terminal:" + target.terminalId;
    case "junction": return "junction:" + target.junctionId;
    case "wire": return "wire:" + target.wireId;
  }
}

export function listTopologyConnectionPoints(topology: CircuitTopology): readonly TopologyConnectionPoint[] {
  const membership = new Map<string, string>();
  for (const net of netlist(topology)) {
    const netId = "net:" + net[0];
    for (const endpoint of net) membership.set(endpoint, netId);
  }
  const point = (target: TopologyConnectionTarget, endpoint: string): TopologyConnectionPoint =>
    ({ id: topologyConnectionPointId(target), netId: membership.get(endpoint)!, target });
  return [
    ...topology.components.flatMap(part => part.terminals.map(terminalId => point({ kind: "terminal", terminalId }, terminalId))),
    ...topology.junctions.map(junctionId => point({ kind: "junction", junctionId }, junctionId)),
    ...topology.wires.map(({ id: wireId, from }) => point({ kind: "wire", wireId }, from)),
  ];
}

/** Allocate editor IDs against live endpoints and the archive's broken-wire IDs. */
function idAllocator(topology: CircuitTopology, brokenWires: readonly CircuitWire[]) {
  const used = new Set([
    ...topology.junctions,
    ...topology.components.flatMap(({ id, terminals }) => [id, ...terminals]),
    ...topology.wires.map(({ id }) => id),
    ...brokenWires.map(({ id }) => id),
  ]);
  return (prefix: string) => {
    let index = 1;
    while (used.has(prefix + index)) index++;
    const id = prefix + index;
    used.add(id);
    return id;
  };
}

/** Find a pre-existing branch path without treating the two measurement pins as a conductor. */
function followsExistingBranch(topology: CircuitTopology, points: ReadonlyMap<string, TopologyConnectionPoint>,
  firstNet: string, secondNet: string): boolean {
  const neighbors = new Map<string, string[]>();
  function connect(a: string, b: string) {
    const first = points.get("terminal:" + a)!.netId, second = points.get("terminal:" + b)!.netId;
    if (first === second) return;
    neighbors.set(first, [...neighbors.get(first) ?? [], second]);
    neighbors.set(second, [...neighbors.get(second) ?? [], first]);
  }
  for (const { kind, terminals } of topology.components) {
    if (kind === "port" || kind === "open") continue;
    if (terminals.length === 2) connect(terminals[0], terminals[1]);
    if (kind === "line" && terminals.length === 4) {
      connect(terminals[0], terminals[1]);
      connect(terminals[2], terminals[3]);
    }
  }
  const reachable = new Set([firstNet]);
  for (const net of reachable) {
    if (net === secondNet) return true;
    for (const neighbor of neighbors.get(net) ?? []) reachable.add(neighbor);
  }
  return false;
}

export function connectTopologyPoints(topology: CircuitTopology,
  { first, second, component, brokenWires = [] }: TopologyPointConnectionRequest): TopologyPointConnection {
  const points = new Map(listTopologyConnectionPoints(topology).map(point => [point.id, point]));
  const start = points.get(topologyConnectionPointId(first));
  const end = points.get(topologyConnectionPointId(second));
  if (!start || !end) throw Error("unknown-connection-point");

  const samePoint = start.id === end.id;
  if (start.netId === end.netId) {
    if (!component) return { action: "noop", topology, taps: [] };
    if (!samePoint) throw Error("same-net-branch");
    if (first.kind !== "terminal") throw Error("select-component-terminal");
  }
  if (component && component.terminals.length !== 2) throw Error("invalid-connection-component");
  const draft = component ? addComponent(topology, component) : topology;
  const allocateId = idAllocator(draft, brokenWires);
  const makeWire = (from: string, to: string): CircuitWire => ({ id: allocateId("pointWire"), from, to });
  const taps: WireTap[] = [];
  let wires = [...draft.wires];
  const junctions = [...draft.junctions];
  let restoredWireId: string | undefined;
  let branchBoundaries: readonly [string, string] | undefined;

  function endpoint(target: TopologyConnectionTarget): string {
    if (target.kind === "terminal") return target.terminalId;
    if (target.kind === "junction") return target.junctionId;
    const index = wires.findIndex(({ id }) => id === target.wireId);
    const old = wires[index];
    const junctionId = allocateId("pointJunction");
    const newWire = makeWire(junctionId, old.to);
    junctions.push(junctionId);
    wires[index] = { ...old, to: junctionId };
    wires.push(newWire);
    taps.push({ wireId: old.id, junctionId, newWireId: newWire.id });
    return junctionId;
  }

  let action: Exclude<TopologyPointConnection["action"], "noop">;
  if (component && samePoint && first.kind === "terminal") {
    const { terminalId } = first;
    if (!wires.some(({ from, to }) => from === terminalId || to === terminalId)) throw Error("free-terminal-select-second");
    // Keep the selected pin ID and every other pin on the old net. A TL's
    // return pins follow the same input/output order as its signal pins.
    const owner = topology.components.find(part => part.terminals.includes(terminalId))!;
    const terminalIndex = owner.terminals.indexOf(terminalId);
    const input = terminalIndex === 0 || owner.kind === "line" && terminalIndex === 2;
    const [a, b] = component.terminals;
    const oldNetTerminal = input ? a : b;
    wires = wires.map(wire => ({
      id: wire.id,
      from: wire.from === terminalId ? oldNetTerminal : wire.from,
      to: wire.to === terminalId ? oldNetTerminal : wire.to,
    }));
    wires.push(input ? makeWire(b, terminalId) : makeWire(terminalId, a));
    action = "series";
  } else {
    const from = endpoint(first);
    const to = endpoint(second);
    if (component) {
      const [a, b] = component.terminals;
      wires.push(makeWire(from, a), makeWire(b, to));
      if (followsExistingBranch(topology, points, start.netId, end.netId)) branchBoundaries = [from, to];
      action = "branch";
    } else {
      const broken = matchingOpenWire(brokenWires, { id: "", from, to });
      wires.push(broken ?? makeWire(from, to));
      restoredWireId = broken?.id;
      action = "wire";
    }
  }

  const next = { components: draft.components, junctions, wires };
  const issues = validateCircuit(next);
  if (issues.length) throw Error(issues.join(", "));
  return { action, topology: next, taps, ...(restoredWireId ? { restoredWireId } : {}),
    ...(branchBoundaries ? { branchBoundaries } : {}) };
}

/** Open only the selected device's branch and clean conductor stubs on the touched nets. */
export function removeOpenTopologyDevice(topology: CircuitTopology, componentId: string,
  observedEndpoints: readonly string[] = [], brokenWires: readonly CircuitWire[] = []): CircuitTopology {
  const component = topology.components.find(part => part.id === componentId);
  if (!component) return topology;
  if (component.kind === "port") throw Error("protected-component");

  const removedTerminals = new Set(component.terminals);
  const touchedEndpoints = new Set(netlist(topology).flatMap(net =>
    net.some(endpoint => removedTerminals.has(endpoint)) ? net : []));
  const cut = removeDevicePreservingNets(topology, componentId, observedEndpoints, brokenWires.map(({ id }) => id));
  const endpoints = new Set([...cut.junctions, ...cut.components.flatMap(part => part.terminals)]);
  const anchored = new Set([...observedEndpoints, ...cut.components.flatMap(part => part.terminals)]);
  for (const { from, to } of brokenWires) {
    if (endpoints.has(from) && endpoints.has(to)) {
      anchored.add(from);
      anchored.add(to);
    }
  }

  const touchedJunctions = cut.junctions.filter(id => touchedEndpoints.has(id) && !anchored.has(id));
  if (touchedJunctions.length === 0) return cut;

  const removedJunctions = new Set<string>();
  for (const net of netlist(cut)) {
    if (net.some(id => touchedEndpoints.has(id)) && net.filter(id => anchored.has(id)).length < 2) {
      for (const id of net) if (!anchored.has(id)) removedJunctions.add(id);
    }
  }

  let wires = cut.wires.filter(({ from, to }) => !removedJunctions.has(from) && !removedJunctions.has(to));
  for (;;) {
    const degrees = new Map<string, number>();
    for (const { from, to } of wires) {
      degrees.set(from, (degrees.get(from) ?? 0) + 1);
      degrees.set(to, (degrees.get(to) ?? 0) + 1);
    }
    const stubs = touchedJunctions.filter(id => !removedJunctions.has(id) && (degrees.get(id) ?? 0) < 2);
    if (stubs.length === 0) break;
    for (const id of stubs) removedJunctions.add(id);
    wires = wires.filter(({ from, to }) => !removedJunctions.has(from) && !removedJunctions.has(to));
  }
  if (removedJunctions.size === 0) return cut;
  return { ...cut, junctions: cut.junctions.filter(id => !removedJunctions.has(id)), wires };
}
