export type DiagnosticCategory = "editing" | "contradiction" | "impulse" | "nonunique"
  | "parameter" | "unsupported" | "numerical" | "defect";

export type DiagnosticScope = "transient-line" | "steady-line" | "variable-line" | "reactive-lc" | "editor";

export type CircuitDiagnostic = {
  code: string;
  category: DiagnosticCategory;
  severity: "error" | "warning";
  elementIds: string[];
  terminalIds: string[];
  netIds: string[];
  scope?: DiagnosticScope;
  confidence?: "identified" | "subsystem";
  phase: "editing" | "t=0-" | "t=0+" | "event" | "integration" | "frequency";
  timeS?: number;
  frequencyHz?: number;
  measured?: number;
  expected?: number;
  measuredPhasor?: { re: number; im: number };
  expectedPhasor?: { re: number; im: number };
  unit?: "V" | "A" | "s" | "C" | "V·s" | "Hz" | "Ω" | "J" | "H" | "F" | "m" | "m/s" | "B" | "1";
  impulse?: { value: number; unit: "C" | "V·s" };
};

export class CircuitDiagnosticError extends Error {
  constructor(readonly diagnostic: CircuitDiagnostic) {
    super(diagnostic.code);
  }
}

export function makeCircuitDiagnostic(
  scope: DiagnosticScope,
  code: string,
  category: DiagnosticCategory,
  phase: CircuitDiagnostic["phase"],
  details: Partial<Omit<CircuitDiagnostic, "scope" | "code" | "category" | "phase">> = {},
): CircuitDiagnostic {
  const { elementIds = [], terminalIds = [], netIds = [], severity = "error", ...rest } = details;
  return {
    scope, code, category, phase, severity,
    confidence: elementIds.length || terminalIds.length || netIds.length ? "identified" : "subsystem",
    elementIds: [...new Set(elementIds)], terminalIds: [...new Set(terminalIds)],
    netIds: [...new Set(netIds)], ...rest,
  };
}

export function diagnosticOf(error: unknown): CircuitDiagnostic | undefined {
  if (error instanceof CircuitDiagnosticError) return error.diagnostic;
  // Worker-facing domain errors can maintain a partial result alongside this contract.
  if (error instanceof Error && "diagnostic" in error) {
    const value = error.diagnostic;
    if (value && typeof value === "object" && "code" in value && typeof value.code === "string"
      && "phase" in value && "category" in value && "severity" in value
      && "elementIds" in value && Array.isArray(value.elementIds)
      && "terminalIds" in value && Array.isArray(value.terminalIds)
      && "netIds" in value && Array.isArray(value.netIds)) return value as CircuitDiagnostic;
  }
}

export function legacyTransientDiagnostic(error: unknown, phase: CircuitDiagnostic["phase"]): CircuitDiagnostic {
  const known = diagnosticOf(error);
  if (known) return known;
  const message = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  const code = message.split(/[;:]/, 1)[0];
  const category: DiagnosticCategory =
    /^(open-line-.+|archive-disconnected|archive-unbound-component|archive-merged-nodes|unattached-line-net)$/.test(code) ? "editing"
      : /^(inconsistent-ideal-.+|shorted-line-source)$/.test(code) ? "contradiction"
      : /^(unsupported-.+|.+-limit|ideal-source-at-.+|reactive-.+|component-out-of-range|bypassed-line-return)$/.test(code) ? "unsupported"
      : /^(invalid-.+|duplicate-id|one-shunt-per-node)$/.test(code) ? "parameter"
      : /^(inconsistent-initial-state|diode-convergence|non-finite-wave)$/.test(code) ? "numerical" : "defect";
  return makeCircuitDiagnostic("transient-line", category === "defect" ? "transient-worker-failure" : code, category,
    code === "inconsistent-initial-state" ? "t=0-" : phase);
}
