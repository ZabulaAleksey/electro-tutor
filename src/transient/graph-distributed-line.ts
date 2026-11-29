import type { DistributedField, Section } from "./network";

export type PhysicalGraphSection = Section & {
  physical?: {
    inductanceHenryM: number;
    capacitanceFaradM: number;
    resistanceOhmM: number;
    conductanceSiemensM: number;
  };
};

type Side = "left" | "right";
export type LineFieldFrame = { u: Float64Array; i: Float64Array };
export type DistributedLineField = DistributedField;

export function lineInitialAt(section: PhysicalGraphSection, positionM: number) {
  const initial = section.initialProfile;
  if (!initial) return { u: 0, i: 0 };
  const fraction = positionM / section.lengthM;
  return {
    u: (1 - fraction) * initial.voltageLeftV + fraction * initial.voltageRightV,
    i: (1 - fraction) * initial.currentLeftA + fraction * initial.currentRightA,
  };
}

export function lineLossRates(section: PhysicalGraphSection) {
  const physical = section.physical;
  if (!physical) return undefined;
  return {
    voltage: physical.conductanceSiemensM / physical.capacitanceFaradM,
    current: physical.resistanceOhmM / physical.inductanceHenryM,
  };
}

export function hasDistributedCoupling(section: PhysicalGraphSection) {
  const rates = lineLossRates(section);
  return !!rates && Math.abs(rates.voltage - rates.current) >
    16 * Number.EPSILON * Math.max(rates.voltage, rates.current);
}

const magnitudeTolerance = (a: number, b: number) =>
  64 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b), Number.MIN_VALUE);

/**
 * Symmetric loss/transport/loss on the two telegrapher characteristics.
 *
 * Each cell delay is exactly dx/v. At each end the local differential loss
 * maps (U*, I*) to (qU U*, qI I*) before solving KCL. In the unattenuated
 * characteristic variables I*=(U* - 2 a*)/Z. This gives a passive Norton
 * companion with g=qI/(qU Z) and bias=-(2 qI/Z) a*.
 */
export function createDistributedLine(section: PhysicalGraphSection, cells: number) {
  const { impedanceOhm: z, lengthM, velocityMS } = section;
  const dx = lengthM / cells;
  const delayS = dx / velocityMS;
  const rates = lineLossRates(section)!;
  const times: number[] = [];
  const voltages: number[] = [];
  const currents: number[] = [];
  const stride = cells + 1;
  const initialFrame: LineFieldFrame = { u: new Float64Array(stride), i: new Float64Array(stride) };
  for (let j = 0; j < stride; j++) {
    const { u, i } = lineInitialAt(section, dx * j);
    initialFrame.u[j] = u;
    initialFrame.i[j] = i;
  }

  function bracket(t: number, side: Side, tolerance: number) {
    let low = 0, high = times.length;
    while (low < high) {
      const center = (low + high) >>> 1;
      const earlier = side === "left" ? times[center] < t - tolerance : times[center] <= t + tolerance;
      if (earlier) low = center + 1;
      else high = center;
    }
    const lower = Math.max(0, low - 1), upper = Math.min(low, times.length - 1);
    const ratio = upper === lower || t <= times[lower] ? 0
      : Math.abs(t - times[upper]) <= tolerance ? 1 : (t - times[lower]) / (times[upper] - times[lower]);
    return { lower: lower * stride, upper: upper * stride, ratio };
  }

  function prepare(timeS: number, side: Side) {
    const tolerance = magnitudeTolerance(timeS, delayS);
    const fromInitial = timeS < delayS - tolerance || side === "left" && timeS <= delayS + tolerance;
    const elapsed = fromInitial ? Math.min(timeS, delayS) : delayS;
    const qU = Math.exp(-rates.voltage * elapsed / 2);
    const qI = Math.exp(-rates.current * elapsed / 2);
    const past = fromInitial ? undefined : bracket(timeS - delayS, side, tolerance);
    const field: LineFieldFrame = { u: new Float64Array(stride), i: new Float64Array(stride) };

    function arrival(node: number, orientation: 1 | -1) {
      let u: number, i: number;
      if (!past) {
        const initial = lineInitialAt(section, Math.min(lengthM, Math.max(0, node * dx - orientation * velocityMS * elapsed)));
        ({ u, i } = initial);
      } else {
        const sender = node - orientation;
        const lower = past.lower + sender, upper = past.upper + sender;
        u = voltages[lower] + past.ratio * (voltages[upper] - voltages[lower]);
        i = currents[lower] + past.ratio * (currents[upper] - currents[lower]);
      }
      return (qU * u + orientation * z * qI * i) / 2;
    }

    for (let j = 1; j < cells; j++) {
      const forward = arrival(j, 1), backward = arrival(j, -1);
      field.u[j] = qU * (forward + backward);
      field.i[j] = qI * (forward - backward) / z;
    }
    const conductance = qI / (qU * z);
    const companions = [
      { conductance, bias: -2 * qI * arrival(0, -1) / z },
      { conductance, bias: -2 * qI * arrival(cells, 1) / z },
    ];
    return {
      companions,
      finalize(leftU: number, rightU: number, leftInto: number, rightInto: number) {
        field.u[0] = leftU; field.u[cells] = rightU;
        field.i[0] = leftInto; field.i[cells] = -rightInto;
        return field;
      },
    };
  }

  function store(timeS: number, frame: LineFieldFrame) {
    times.push(timeS);
    for (let j = 0; j < stride; j++) {
      voltages.push(frame.u[j]);
      currents.push(frame.i[j]);
    }
  }

  function jumped(before: LineFieldFrame, after: LineFieldFrame) {
    for (let j = 0; j < stride; j++) {
      const a = before.u[j], b = after.u[j], c = z * before.i[j], d = z * after.i[j];
      const tolerance = 16 * magnitudeTolerance(Math.abs(a) + Math.abs(c), Math.abs(b) + Math.abs(d));
      if (Math.abs(a - b) + Math.abs(c - d) > tolerance) return true;
    }
    return false;
  }

  return {
    delayS, cells, initialFrame, prepare, store, jumped,
    data(): DistributedLineField {
      return {
        cells, lossRates: rates, times: Float64Array.from(times), voltages: Float64Array.from(voltages), currents: Float64Array.from(currents),
      };
    },
  };
}
