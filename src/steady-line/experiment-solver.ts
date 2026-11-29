import { netlist, type CircuitComponent, type CircuitTopology } from "../circuit/topology";
import { CircuitDiagnosticError, diagnosticOf, makeCircuitDiagnostic, type CircuitDiagnostic, type DiagnosticCategory } from "../circuit/diagnostic";
import { addComplex, divideComplex, multiplyComplex, subtractComplex, type Complex } from "../models/circular-diagram";
import { calculateLineSection, type RlgcSection } from "./line";

export type DistributedParameters = Omit<RlgcSection, "lengthM">;

export type SteadyExperimentSettings = {
  frequencyHz: number;
  referenceEndpoint: string;
  sourcePhases: Readonly<Record<string, number>>;
  lineParameters: Readonly<Record<string, DistributedParameters>>;
};

type Waves = { forward: Complex; backward: Complex; total: Complex };

export type SteadyExperimentSample = {
  xM: number;
  voltage: Waves;
  current: Waves;
  impedanceOhm: Complex | null;
  impedanceState: "finite" | "pole" | "unexcited";
  powerW: number;
};

type Section = { id: string; lengthM: number; gammaPerM: Complex };

export type SteadyExperimentSolution = {
  sections: readonly Section[];
  diagnostics: readonly CircuitDiagnostic[];
  sample: (id: string, xM: number) => SteadyExperimentSample;
  poles: (id: string) => readonly number[];
};

const zero: Complex = { re: 0, im: 0 };
const one: Complex = { re: 1, im: 0 };
const tau = 2 * Math.PI;
const roundingTolerance = 64 * Number.EPSILON;
const maximumPoles = 1_024;
const magnitude = ({ re, im }: Complex) => Math.hypot(re, im);
const peak = ({ re, im }: Complex) => Math.max(Math.abs(re), Math.abs(im));
const negative = ({ re, im }: Complex): Complex => ({ re: -re, im: -im });
const conjugate = ({ re, im }: Complex): Complex => ({ re, im: -im });

function checked(value: Complex): Complex {
  if (!Number.isFinite(value.re) || !Number.isFinite(value.im)) throw Error("steady-numeric-range");
  return value;
}

function divide(a: Complex, b: Complex): Complex {
  const s = peak(b);
  return checked(divideComplex({ re: a.re / s, im: a.im / s }, { re: b.re / s, im: b.im / s }));
}

function propagate(gamma: Complex, x: number): Complex {
  const decay = Math.exp(-gamma.re * x);
  if (decay === 0) return zero;
  const angle = -gamma.im * x;
  return checked({ re: decay * Math.cos(angle), im: decay * Math.sin(angle) });
}

function parameter(part: CircuitComponent, name: string, defaultValue?: number): number {
  const value = part.parameters[name] ?? defaultValue;
  if (typeof value !== "number" || !Number.isFinite(value)) throw Error("steady-invalid-part");
  return value;
}

function sourcePhasor(part: CircuitComponent, settings: SteadyExperimentSettings): Complex {
  const rms = parameter(part, part.kind === "voltage" ? "voltageV" : "currentA");
  const angle = Object.hasOwn(settings.sourcePhases, part.id) ? settings.sourcePhases[part.id] : 0;
  if (!Number.isFinite(angle)) throw Error("steady-invalid-part");
  const radians = (angle % 360) * Math.PI / 180;
  return checked({ re: rms * Math.cos(radians), im: rms * Math.sin(radians) });
}

type MatrixRow = { real: Float64Array; imaginary: Float64Array };

/** Complex elimination with row and column equilibration for the mixed V/A unknowns. */
function solve(rows: MatrixRow[], settings: SteadyExperimentSettings): Complex[] {
  const n = rows.length;
  const scales = new Float64Array(n);
  const threshold = roundingTolerance * n;
  const singular = (measured: number): never => {
    throw new CircuitDiagnosticError(steadyDiagnostic(settings, "steady-singular", "numerical", [],
      { measured, expected: threshold, unit: "1" }));
  };
  for (const { real, imaginary } of rows) {
    let rowScale = 0;
    for (let j = 0; j < n; j++) rowScale = Math.max(rowScale, Math.abs(real[j]), Math.abs(imaginary[j]));
    if (!Number.isFinite(rowScale)) throw Error("steady-numeric-range");
    if (rowScale === 0) singular(rowScale);
    for (let j = 0; j <= n; j++) {
      real[j] /= rowScale;
      imaginary[j] /= rowScale;
      if (j < n) scales[j] = Math.max(scales[j], Math.abs(real[j]), Math.abs(imaginary[j]));
    }
  }
  for (let j = 0; j < n; j++) {
    if (!scales[j]) singular(scales[j]);
    for (const { real, imaginary } of rows) {
      real[j] /= scales[j];
      imaginary[j] /= scales[j];
    }
  }

  for (let j = 0; j < n; j++) {
    let pivotIndex = j;
    let pivotSize = 0;
    for (let i = j; i < n; i++) {
      const s = Math.hypot(rows[i].real[j], rows[i].imaginary[j]);
      if (s > pivotSize) { pivotIndex = i; pivotSize = s; }
    }
    if (pivotSize <= threshold) singular(pivotSize);
    [rows[j], rows[pivotIndex]] = [rows[pivotIndex], rows[j]];
    const pivot = rows[j];
    const inverse = divide(one, { re: pivot.real[j], im: pivot.imaginary[j] });
    for (let i = j + 1; i < n; i++) {
      const { real, imaginary } = rows[i];
      if (!real[j] && !imaginary[j]) continue;
      const f = multiplyComplex({ re: real[j], im: imaginary[j] }, inverse);
      for (let k = j + 1; k <= n; k++) {
        real[k] -= f.re * pivot.real[k] - f.im * pivot.imaginary[k];
        imaginary[k] -= f.re * pivot.imaginary[k] + f.im * pivot.real[k];
      }
      real[j] = imaginary[j] = 0;
    }
  }

  const unknowns: Complex[] = Array(n);
  for (let i = n - 1; i >= 0; i--) {
    const { real, imaginary } = rows[i];
    let rhs = { re: real[n], im: imaginary[n] };
    for (let j = i + 1; j < n; j++) {
      rhs = subtractComplex(rhs, multiplyComplex({ re: real[j], im: imaginary[j] }, unknowns[j]));
    }
    unknowns[i] = divide(rhs, { re: real[i], im: imaginary[i] });
  }
  return unknowns.map(({ re, im }, index) => checked({ re: re / scales[index], im: im / scales[index] }));
}

type Part = {
  component: CircuitComponent;
  a: number;
  b: number;
};

function physicalNodes(circuit: CircuitTopology, referenceEndpoint: string) {
  let nets: string[][];
  try { nets = netlist(circuit); }
  catch { throw Error("steady-invalid-topology"); }
  const endpoints = new Map(nets.flatMap((net, index) => net.map(id => [id, index] as const)));
  const reference = endpoints.get(referenceEndpoint);
  if (reference === undefined) throw Error("steady-invalid-reference");
  const parents = nets.map((_, index) => index);
  const find = (id: number): number => {
    while (id !== parents[id]) id = parents[id];
    return id;
  };
  for (const part of circuit.components) {
    if (part.terminals.length !== 2) throw Error("steady-invalid-part");
    if (part.kind === "r" && parameter(part, "ohm") === 0) {
      const a = find(endpoints.get(part.terminals[0])!);
      const b = find(endpoints.get(part.terminals[1])!);
      if (a !== b) parents[b] = a;
    }
  }
  const netIds = new Map<number, string>();
  nets.forEach((net, index) => { if (!netIds.has(find(index))) netIds.set(find(index), net[0]); });
  const indexOf = (endpoint: string) => find(endpoints.get(endpoint)!);
  const parts: Part[] = circuit.components.map(component => ({
    component, a: indexOf(component.terminals[0]), b: indexOf(component.terminals[1]),
  }));
  return { parts, reference: find(reference), netIds };
}

function steadyDiagnostic(settings: SteadyExperimentSettings, code: string, category: DiagnosticCategory,
  parts: readonly CircuitComponent[] = [], details: Partial<CircuitDiagnostic> = {}) {
  return makeCircuitDiagnostic("steady-line", code, category, "frequency", {
    ...(Number.isFinite(settings.frequencyHz) ? { frequencyHz: settings.frequencyHz } : {}),
    elementIds: parts.map(part => part.id),
    terminalIds: parts.flatMap(part => part.terminals),
    ...details,
  });
}

type PhasorEdge = { end: number; drop: Complex; part: Part };

function compatibleParts(network: ReturnType<typeof physicalNodes>, settings: SteadyExperimentSettings) {
  const { parts, reference, netIds } = network;
  const diagnostics: CircuitDiagnostic[] = [];
  const eps = roundingTolerance * Math.max(1, parts.length);
  const netDetails = (branches: readonly Part[]) => [...new Set(branches.flatMap(({ a, b }) =>
    [netIds.get(a)!, netIds.get(b)!]))];
  const fail = (code: string, category: DiagnosticCategory, branches: readonly Part[], details: Partial<CircuitDiagnostic> = {}) => {
    throw new CircuitDiagnosticError(steadyDiagnostic(settings, code, category,
      branches.map(({ component }) => component), { netIds: netDetails(branches), ...details }));
  };
  const connector = new Map<number, number>();
  const root = (id: number) => {
    while (connector.has(id)) id = connector.get(id)!;
    return id;
  };
  function join(a: number, b: number) {
    const first = root(a), last = root(b);
    if (first !== last) connector.set(last, first);
  }
  for (const { component, a, b } of parts) {
    if (component.kind === "line") {
      // Two-terminal line symbols share the explicitly selected return net.
      join(reference, a); join(reference, b);
    } else if (component.kind !== "current") {
      join(a, b);
    }
  }

  const sources = new Map<string, Complex>();
  for (const part of parts) {
    if (part.component.kind !== "current" && part.component.kind !== "voltage") continue;
    try { sources.set(part.component.id, sourcePhasor(part.component, settings)); }
    catch { fail("steady-invalid-part", "parameter", [part]); }
  }
  const cuts = new Map<number, { sum: Complex; scale: number; branches: Part[] }>();
  for (const part of parts) if (part.component.kind === "current") {
    const left = root(part.a), right = root(part.b);
    if (left === right) continue;
    const value = sources.get(part.component.id)!;
    if (!magnitude(value)) continue;
    for (const [side, contribution] of [[left, value], [right, negative(value)]] as const) {
      const cut = cuts.get(side) ?? { sum: zero, scale: 0, branches: [] };
      cut.sum = addComplex(cut.sum, contribution);
      cut.scale += magnitude(value);
      cut.branches.push(part);
      cuts.set(side, cut);
    }
  }
  for (const { sum, scale, branches } of cuts.values()) {
    if (magnitude(sum) > eps * scale) fail("steady-ideal-current-balance", "contradiction", branches,
      { measuredPhasor: sum, expectedPhasor: zero, unit: "A" });
  }

  const forest = new Map<number, PhasorEdge[]>();
  function voltageDrop(a: number, b: number) {
    const seen = new Map<number, { drop: Complex; scale: number; branches: Part[] }>([[a, { drop: zero, scale: 0, branches: [] }]]);
    for (const [node, state] of seen) {
      if (node === b) return state;
      for (const edge of forest.get(node) ?? []) {
        if (!seen.has(edge.end)) seen.set(edge.end, {
          drop: addComplex(state.drop, edge.drop), scale: state.scale + magnitude(edge.drop),
          branches: [...state.branches, edge.part],
        });
      }
    }
  }
  const consistent = parts.filter(part => {
    const { component, a, b } = part;
    if (component.kind !== "voltage" || parameter(component, "resistanceOhm", 0) !== 0) return true;
    const value = sources.get(component.id)!;
    const constrained = voltageDrop(a, b);
    if (!constrained) {
      forest.set(a, [...forest.get(a) ?? [], { end: b, drop: value, part }]);
      forest.set(b, [...forest.get(b) ?? [], { end: a, drop: negative(value), part }]);
      return true;
    }
    const branches = [...constrained.branches, part];
    if (magnitude(subtractComplex(value, constrained.drop)) > eps * (constrained.scale + magnitude(value))) {
      fail("steady-ideal-voltage-conflict", "contradiction", branches,
        { measuredPhasor: value, expectedPhasor: constrained.drop, unit: "V" });
    }
    diagnostics.push(steadyDiagnostic(settings, "steady-nonunique-ideal-current", "nonunique",
      branches.map(({ component }) => component), { severity: "warning", netIds: netDetails(branches) }));
    return false;
  });

  const gauges = new Map<number, number>([[root(reference), reference]]);
  for (const { a, b } of consistent) {
    if (!gauges.has(root(a))) gauges.set(root(a), a);
    if (!gauges.has(root(b))) gauges.set(root(b), b);
  }
  const staticallyGrounded = new Set(gauges.values());
  const indices = new Map<number, number>();
  const index = (id: number) => {
    if (staticallyGrounded.has(id)) return -1;
    if (!indices.has(id)) indices.set(id, indices.size);
    return indices.get(id)!;
  };
  return { parts: consistent.map(({ component, a, b }) => ({ component, a: index(a), b: index(b) })),
    size: indices.size, sources, diagnostics };
}

type Line = Section & { characteristicOhm: Complex; through: Complex };
type SolvedLine = Line & { forward: Complex; backward: Complex };

function lineParameters(component: CircuitComponent, settings: SteadyExperimentSettings): Line {
  const id = component.id;
  const parameters = Object.hasOwn(settings.lineParameters, id) && settings.lineParameters[id];
  const lengthM = parameter(component, "lengthM");
  if (!parameters || lengthM <= 0) throw Error("steady-invalid-line");
  // Only γ and Z₀ are needed here. A full ABCD matrix for a very lossy
  // section could overflow even though the decaying-wave solution is finite.
  try {
    const { gammaPerM, characteristicOhm } = calculateLineSection({ ...parameters, lengthM: 0 }, settings.frequencyHz);
    return { id, lengthM, gammaPerM, characteristicOhm, through: propagate(gammaPerM, lengthM) };
  } catch (error) {
    if (error instanceof Error && error.message === "invalid-line-section") throw Error("steady-invalid-line");
    throw Error("steady-numeric-range");
  }
}

function insignificant(sum: Complex, forward: Complex, backward: Complex, tolerance = roundingTolerance) {
  return peak(sum) <= tolerance * Math.max(peak(forward), peak(backward));
}

function readWavePair(forward: Complex, backward: Complex): Waves {
  const sum = checked(addComplex(forward, backward));
  return { forward, backward, total: insignificant(sum, forward, backward) ? { ...zero } : sum };
}

function readVoltage(line: SolvedLine, xM: number): Waves {
  if (line.gammaPerM.re === 0) {
    // For a lossless line, reference both waves to the nearest port. Near
    // an open end this keeps a local half-wavelength pole from inheriting
    // the rounding error of two independently evaluated distant phases.
    const rightDistance = line.lengthM - xM;
    if (rightDistance < xM) {
      const phase = propagate(line.gammaPerM, rightDistance);
      return readWavePair(
        checked(multiplyComplex(multiplyComplex(line.forward, line.through), conjugate(phase))),
        checked(multiplyComplex(line.backward, phase)),
      );
    }
    const phase = propagate(line.gammaPerM, xM);
    return readWavePair(
      checked(multiplyComplex(line.forward, phase)),
      checked(multiplyComplex(multiplyComplex(line.backward, line.through), conjugate(phase))),
    );
  }
  const forward = checked(multiplyComplex(line.forward, propagate(line.gammaPerM, xM)));
  const backward = checked(multiplyComplex(line.backward, propagate(line.gammaPerM, line.lengthM - xM)));
  return readWavePair(forward, backward);
}

function isCurrentZero(line: SolvedLine, { forward, backward }: Waves) {
  // Both the port solution and the pole coordinates use the electrical length.
  const phaseAllowance = Math.min(1e-6, 4 * line.gammaPerM.im * line.lengthM * Number.EPSILON);
  return insignificant(subtractComplex(forward, backward), forward, backward, roundingTolerance + phaseAllowance);
}

function activePower(line: SolvedLine, voltage: Complex, current: Complex) {
  if (line.gammaPerM.re !== 0) return voltage.re * current.re + voltage.im * current.im;
  // In a lossless line the wave powers are constant and their interference
  // is reactive. Compare the port amplitudes before squaring near a standing wave.
  const forward = magnitude(line.forward);
  const backward = magnitude(line.backward);
  const delta = forward - backward;
  return Math.abs(delta) <= roundingTolerance * Math.max(forward, backward)
    ? 0 : delta * (forward + backward) / line.characteristicOhm.re;
}

function currentPoles(line: SolvedLine): number[] {
  const { forward, backward, gammaPerM, lengthM } = line;
  const f = magnitude(forward), b = magnitude(backward);
  if (f === 0 || b === 0) return [];
  const candidates = [0, lengthM];
  const logRatio = Math.log(f) - Math.log(b);
  const phase = Math.atan2(forward.im, forward.re) - Math.atan2(backward.im, backward.re);
  const attenuation = gammaPerM.re * lengthM;
  const electricalLength = gammaPerM.im * lengthM;
  // I(x)=0 iff F(0)/B(ℓ) = exp(γ(2x−ℓ)).
  if (attenuation > roundingTolerance) {
    const x = lengthM * (.5 + .5 * (logRatio / attenuation));
    if (0 < x && x < lengthM) candidates.push(x);
  } else if (Math.abs(logRatio) <= 2 * roundingTolerance && electricalLength > 0) {
    const from = -(electricalLength + phase) / tau, to = (electricalLength - phase) / tau;
    const first = Math.ceil(from), last = Math.floor(to);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last - first + 1 > maximumPoles) {
      throw Error("steady-limit");
    }
    for (let k = first; k <= last; k++) {
      const x = lengthM * (.5 + .5 * ((phase + tau * k) / electricalLength));
      if (0 < x && x < lengthM) candidates.push(x);
    }
  }
  const toleranceM = 16 * Number.EPSILON * lengthM;
  return candidates.sort((a, b) => a - b)
    .filter(x => isCurrentZero(line, readVoltage(line, x)))
    .filter((x, index, sorted) => !index || x - sorted[index - 1] > toleranceM);
}

/** Nodal KCL with a common return and two end-referenced wave amplitudes per section. */
export function solveSteadyExperiment(circuit: CircuitTopology, settings: SteadyExperimentSettings): SteadyExperimentSolution {
  try { return calculateSteadyExperiment(circuit, settings); }
  catch (error) {
    if (diagnosticOf(error)) throw error;
    const code = error instanceof Error ? error.message : "steady-defect";
    const category: DiagnosticCategory = code === "steady-missing-line" || code === "steady-invalid-reference" ? "editing"
      : code === "steady-limit" ? "unsupported"
      : code.startsWith("steady-invalid-") ? "parameter"
      : code === "steady-singular" || code === "steady-numeric-range" ? "numerical" : "defect";
    throw new CircuitDiagnosticError(steadyDiagnostic(settings, category === "defect" ? "steady-defect" : code, category));
  }
}

function calculateSteadyExperiment(circuit: CircuitTopology, settings: SteadyExperimentSettings): SteadyExperimentSolution {
  const omega = tau * settings.frequencyHz;
  if (!Number.isFinite(omega) || omega <= 0) throw Error("steady-invalid-frequency");
  if (!circuit || !Array.isArray(circuit.components) || !Array.isArray(circuit.junctions) || !Array.isArray(circuit.wires)) {
    throw Error("steady-invalid-topology");
  }
  if (circuit.components.length > 100 || circuit.junctions.length > 200 || circuit.wires.length > 400) {
    throw Error("steady-limit");
  }
  const nominalKeys = { r: ["ohm", "Ω", true], l: ["henry", "H", false], c: ["farad", "F", false],
    voltage: ["resistanceOhm", "Ω", true] } as const;
  for (const component of circuit.components) {
    const kind = component.kind as keyof typeof nominalKeys;
    if (!Object.hasOwn(nominalKeys,kind)) continue;
    const [key,unit,zeroAllowed] = nominalKeys[kind];
    const value = component.parameters[key] ?? (kind==="voltage" ? 0 : undefined);
    if (typeof value==="number" && Number.isFinite(value) && (zeroAllowed ? value>=0 : value>0)) continue;
    throw new CircuitDiagnosticError(steadyDiagnostic(settings,"steady-invalid-part","parameter",[component],
      { ...(typeof value==="number"&&Number.isFinite(value)?{measured:value}:{}),expected:0,unit }));
  }
  const physical = physicalNodes(circuit,settings.referenceEndpoint);
  const { parts, size, sources, diagnostics } = compatibleParts(physical,settings);
  const lines = parts.filter(({ component }) => component.kind === "line");
  if (!lines.length) throw Error("steady-missing-line");
  if (lines.length > 12) throw Error("steady-limit");
  const lineCharacteristics=new Map<string,Line>();
  for(const {component} of lines){
    try{lineCharacteristics.set(component.id,lineParameters(component,settings));}
    catch(error){
      const code=error instanceof Error&&error.message==="steady-invalid-line"?error.message:"steady-numeric-range";
      throw new CircuitDiagnosticError(steadyDiagnostic(settings,code,
        code==="steady-invalid-line"?"parameter":"numerical",[component]));
    }
  }
  // The ideal-source/open-line certificate depends only on the physical
  // terminal nets. Unconnected islands have their own gauges and cannot
  // change the certificate.
  const idealDrives=physical.parts.filter(({component,a,b})=>component.kind==="voltage"
    && parameter(component,"resistanceOhm",0)===0 && (a===physical.reference)!==(b===physical.reference));
  for(const line of physical.parts.filter(({component})=>component.kind==="line")){
    const p=settings.lineParameters[line.component.id];
    if(p.rOhmM!==0||p.gSiemensM!==0)continue;
    const length=lineCharacteristics.get(line.component.id)!.lengthM;
    const quarter=4*settings.frequencyHz*length*Math.sqrt(p.lHenryM*p.cFaradM);
    const order=Math.round(quarter);
    if(order%2!==1||Math.abs(order-quarter)>4*Number.EPSILON*order)continue;
    for(const source of idealDrives){
      const forced=source.a===physical.reference?source.b:source.a;
      const open=forced===line.a?line.b:forced===line.b?line.a:-1;
      if(open<0||open===forced||open===physical.reference||physical.parts.some(part=>
        part!==line && part.a!==part.b && (part.a===open||part.b===open)))continue;
      const voltage=sources.get(source.component.id)!;
      const forcedV=source.b===physical.reference?voltage:negative(voltage);
      const nonzero=peak(forcedV)>0;
      throw new CircuitDiagnosticError(steadyDiagnostic(settings,
        nonzero?"steady-harmonic-conflict":"steady-harmonic-nonunique",
        nonzero?"contradiction":"nonunique",[source.component,line.component],
        {measuredPhasor:forcedV,expectedPhasor:zero,unit:"V"}));
    }
  }
  const n = size + 2 * lines.length + parts.filter(({ component }) => component.kind === "voltage").length;
  const rows = Array.from({ length: n }, () => ({ real: new Float64Array(n + 1), imaginary: new Float64Array(n + 1) }));
  function add(row: number, column: number, { re, im }: Complex) {
    if (row < 0 || column < 0) return;
    rows[row].real[column] += re;
    rows[row].imaginary[column] += im;
  }
  const waves = new Map<string, { line: Line; left: number; right: number }>();
  let nextColumn = size;
  for (const { component, a, b } of parts) {
    switch (component.kind) {
      case "line": {
        const line=lineCharacteristics.get(component.id)!;
        const left = nextColumn++, right = nextColumn++;
        const admittance = divide(one, line.characteristicOhm);
        const cross = negative(checked(multiplyComplex(line.through, admittance)));
        add(a, left, admittance); add(a, right, cross);
        add(b, right, admittance); add(b, left, cross);
        add(left, a, one); add(left, left, negative(one)); add(left, right, negative(line.through));
        add(right, b, one); add(right, left, negative(line.through)); add(right, right, negative(one));
        waves.set(line.id, { line, left, right });
        break;
      }
      case "voltage": {
        const r = parameter(component, "resistanceOhm", 0);
        if (r < 0) throw Error("steady-invalid-part");
        const branch = nextColumn++;
        // Branch current points from a (positive) to b. It is negative
        // when a positive ideal source delivers power to its circuit.
        if (a !== b) {
          add(a, branch, one); add(b, branch, negative(one));
          add(branch, a, one); add(branch, b, negative(one));
        }
        add(branch, branch, { re: -r, im: 0 });
        add(branch, n, sources.get(component.id)!);
        break;
      }
      case "current": {
        const value = sources.get(component.id)!;
        if (a !== b) { add(a, n, value); add(b, n, negative(value)); }
        break;
      }
      case "r":
      case "l":
      case "c": {
        const key = component.kind === "r" ? "ohm" : component.kind === "l" ? "henry" : "farad";
        const value = parameter(component, key);
        if (value < 0 || (!value && component.kind !== "r")) throw Error("steady-invalid-part");
        if (a === b) break;
        const omegaValue = component.kind === "r" ? value : omega * value;
        if (omegaValue <= 0 || !Number.isFinite(omegaValue)) throw Error("steady-numeric-range");
        const admittance = checked(component.kind === "r" ? { re: 1 / value, im: 0 }
          : { re: 0, im: component.kind === "l" ? -(1 / omegaValue) : omegaValue });
        add(a, a, admittance); add(b, b, admittance);
        add(a, b, negative(admittance)); add(b, a, negative(admittance));
        break;
      }
      default: throw Error("steady-invalid-part");
    }
  }
  const solved = solve(rows.map(({ real, imaginary }) => ({ real: real.slice(), imaginary: imaginary.slice() })), settings);
  let maximumResidual = 0;
  for (const { real, imaginary } of rows) {
    const rhs = { re: real[n], im: imaginary[n] };
    let mismatch = negative(rhs), scale = magnitude(rhs);
    for (let column = 0; column < n; column++) {
      const product = multiplyComplex({ re: real[column], im: imaginary[column] }, solved[column]);
      mismatch = addComplex(mismatch, product);
      scale += magnitude(product);
    }
    const relative = scale === 0 ? 0 : magnitude(mismatch) / scale;
    maximumResidual = Math.max(maximumResidual, relative);
  }
  const residualLimit = 32 * roundingTolerance * n;
  if (!Number.isFinite(maximumResidual) || maximumResidual > residualLimit) {
    throw new CircuitDiagnosticError(steadyDiagnostic(settings, "steady-excessive-residual", "numerical", [],
      { ...(Number.isFinite(maximumResidual) ? { measured: maximumResidual } : {}), expected: residualLimit, unit: "1" }));
  }
  const byId = new Map([...waves].map(([id, { line, left, right }]) =>
    [id, { ...line, forward: solved[left], backward: solved[right] }] as const));
  function section(id: string) {
    const line = byId.get(id);
    if (!line) throw Error("steady-missing-line");
    return line;
  }
  return {
    diagnostics,
    sections: [...byId.values()].map(({ id, lengthM, gammaPerM }) => ({ id, lengthM, gammaPerM: { ...gammaPerM } })),
    poles: id => currentPoles(section(id)),
    sample(id, xM) {
      const line = section(id);
      if (!Number.isFinite(xM) || xM < 0 || xM > line.lengthM) throw Error("steady-position-out-of-range");
      const voltage = readVoltage(line, xM);
      // Both reported currents use the coordinate direction a→b.
      const current = readWavePair(divide(voltage.forward, line.characteristicOhm),
        negative(divide(voltage.backward, line.characteristicOhm)));
      const atPole = peak(current.total) === 0 || isCurrentZero(line, voltage);
      const impedanceState = !atPole ? "finite" : peak(voltage.total) === 0 ? "unexcited" : "pole";
      if (atPole) current.total = { ...zero };
      const powerW = atPole ? 0 : activePower(line, voltage.total, current.total);
      if (!Number.isFinite(powerW)) throw Error("steady-numeric-range");
      return { xM, voltage, current, powerW, impedanceState, impedanceOhm: atPole ? null : divide(voltage.total, current.total) };
    },
  };
}
