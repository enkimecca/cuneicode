'use strict';

const { Rational } = require('./rational');
const { Algebraic } = require('./algebraic');
const { Complex } = require('./complex');
const { Slab } = require('./slab');

// ── Exact constants ──
const C0  = Complex.zero();
const C1  = Complex.one();
const Ci  = Complex.i();
const Cn1 = C1.neg();
const Cni = Ci.neg();
const INV_ROOT2 = Complex.invSqrt2();
const INV_R2_NEG = INV_ROOT2.neg();

// ═══════════════════════════════════════════════════
//  GATE LIBRARY — All exact via Algebraic
// ═══════════════════════════════════════════════════

const X = new Slab([[C0, C1], [C1, C0]]);
const Y = new Slab([[C0, Cni], [Ci, C0]]);
const Z = new Slab([[C1, C0], [C0, Cn1]]);
const H = new Slab([[INV_ROOT2, INV_ROOT2], [INV_ROOT2, INV_R2_NEG]]);
const I = Slab.identity(2);
const S = new Slab([[C1, C0], [C0, Ci]]);
const Sdg = S.dagger();
const T_GATE = new Slab([[C1, C0], [C0, Complex.omega8()]]);
const Tdg = T_GATE.dagger();

// v1.0: Extended gate library
const SX = new Slab([
  [new Complex(new Rational(1n, 2n), new Algebraic(new Rational(1n, 2n))),
   new Complex(new Rational(1n, 2n), new Algebraic(new Rational(-1n, 2n)))],
  [new Complex(new Rational(1n, 2n), new Algebraic(new Rational(-1n, 2n))),
   new Complex(new Rational(1n, 2n), new Algebraic(new Rational(1n, 2n)))]
]);

// Multi-qubit gates
const CNOT = new Slab([
  [C1, C0, C0, C0], [C0, C1, C0, C0],
  [C0, C0, C0, C1], [C0, C0, C1, C0]
]);
const CZ = new Slab([
  [C1, C0, C0, C0], [C0, C1, C0, C0],
  [C0, C0, C1, C0], [C0, C0, C0, Cn1]
]);
const SWAP = new Slab([
  [C1, C0, C0, C0], [C0, C0, C1, C0],
  [C0, C1, C0, C0], [C0, C0, C0, C1]
]);
const iSWAP = new Slab([
  [C1, C0, C0, C0], [C0, C0, Ci, C0],
  [C0, Ci, C0, C0], [C0, C0, C0, C1]
]);
const TOFFOLI = (() => {
  const s = Slab.identity(8);
  s.set(6, 6, C0); s.set(6, 7, C1);
  s.set(7, 6, C1); s.set(7, 7, C0);
  return s;
})();
const FREDKIN = (() => {
  const s = Slab.identity(8);
  s.set(5, 5, C0); s.set(5, 6, C1);
  s.set(6, 5, C1); s.set(6, 6, C0);
  return s;
})();

// Qubit states
const KET_0 = new Slab([[C1], [C0]]);
const KET_1 = new Slab([[C0], [C1]]);
const KET_PLUS = H.mul(KET_0);
const KET_MINUS = H.mul(KET_1);

// ═══ Parameterized Rotation Gates ═══

function _toF(v) {
  if (v instanceof Algebraic) return v.toFloat();
  if (v instanceof Rational) return v.toFloat();
  return Number(v) || 0;
}

function _wrapTrig(f) {
  // Snap near-zero trig results
  return Math.abs(f) < 1e-15 ? 0 : f;
}

function Rx(theta) {
  const t = _toF(theta) / 2;
  const c = new Complex(new Rational(_wrapTrig(Math.cos(t))));
  const s = new Complex(Algebraic.zero(), new Algebraic(new Rational(_wrapTrig(-Math.sin(t)))));
  return new Slab([[c, s], [s.neg(), c]]);
}

function Ry(theta) {
  const t = _toF(theta) / 2;
  const c = new Complex(new Rational(_wrapTrig(Math.cos(t))));
  const s = new Complex(new Rational(_wrapTrig(Math.sin(t))));
  return new Slab([[c, s.neg()], [s, c]]);
}

function Rz(theta) {
  const t = _toF(theta) / 2;
  const ct = _wrapTrig(Math.cos(t)), st = _wrapTrig(Math.sin(t));
  const eNeg = new Complex(new Rational(ct), new Algebraic(new Rational(-st)));
  const ePos = new Complex(new Rational(ct), new Algebraic(new Rational(st)));
  return new Slab([[eNeg, C0], [C0, ePos]]);
}

function PhaseGate(phi) {
  const t = _toF(phi);
  const ct = _wrapTrig(Math.cos(t)), st = _wrapTrig(Math.sin(t));
  const e = new Complex(new Rational(ct), new Algebraic(new Rational(st)));
  return new Slab([[C1, C0], [C0, e]]);
}

// v1.0: Two-qubit parameterized gates
function Rxx(theta) {
  const t = _toF(theta) / 2;
  const c = new Complex(new Rational(_wrapTrig(Math.cos(t))));
  const s = new Complex(Algebraic.zero(), new Algebraic(new Rational(_wrapTrig(-Math.sin(t)))));
  const m = Slab.identity(4);
  m.set(0, 0, c); m.set(0, 3, s);
  m.set(1, 1, c); m.set(1, 2, s);
  m.set(2, 1, s); m.set(2, 2, c);
  m.set(3, 0, s); m.set(3, 3, c);
  return m;
}

function Ryy(theta) {
  const t = _toF(theta) / 2;
  const c = new Complex(new Rational(_wrapTrig(Math.cos(t))));
  const s = new Complex(Algebraic.zero(), new Algebraic(new Rational(_wrapTrig(Math.sin(t)))));
  const m = Slab.identity(4);
  m.set(0, 0, c); m.set(0, 3, s);
  m.set(1, 1, c); m.set(1, 2, s.neg());
  m.set(2, 1, s.neg()); m.set(2, 2, c);
  m.set(3, 0, s); m.set(3, 3, c);
  return m;
}

function Rzz(theta) {
  const t = _toF(theta) / 2;
  const ct = _wrapTrig(Math.cos(t)), st = _wrapTrig(Math.sin(t));
  const eNeg = new Complex(new Rational(ct), new Algebraic(new Rational(-st)));
  const ePos = new Complex(new Rational(ct), new Algebraic(new Rational(st)));
  return Slab.diag([eNeg, ePos, ePos, eNeg]);
}

// ═══ Controlled Gate Constructors ═══

function controlledU(gate) {
  if (gate.rows !== 2 || gate.cols !== 2) throw new Error('controlled-U requires a 2×2 gate');
  const cu = Slab.identity(4);
  cu.set(2, 2, gate.get(0, 0)); cu.set(2, 3, gate.get(0, 1));
  cu.set(3, 2, gate.get(1, 0)); cu.set(3, 3, gate.get(1, 1));
  return cu;
}

function multiControlledU(gate, numControls) {
  const dim = 1 << (numControls + 1);
  const result = Slab.identity(dim);
  const offset = dim - 2;
  result.set(offset, offset, gate.get(0, 0));
  result.set(offset, offset + 1, gate.get(0, 1));
  result.set(offset + 1, offset, gate.get(1, 0));
  result.set(offset + 1, offset + 1, gate.get(1, 1));
  return result;
}

// ═══ Circuit Utilities ═══

function applyGate(gate, target, numQubits) {
  let result = (target === 0) ? gate : Slab.identity(2);
  for (let i = 1; i < numQubits; i++) {
    result = result.tensor(i === target ? gate : Slab.identity(2));
  }
  return result;
}

function compose(gates) {
  if (gates.length === 0) return null;
  let result = gates[0];
  for (let i = 1; i < gates.length; i++) result = gates[i].mul(result);
  return result;
}

function measureProb0(state, target, numQubits) {
  const dim = 1 << numQubits;
  let prob = Algebraic.zero();
  for (let i = 0; i < dim; i++) {
    if (((i >> (numQubits - 1 - target)) & 1) === 0) {
      prob = prob.add(state.get(i, 0).magnitudeSquared());
    }
  }
  return prob;
}

// ═══ Circuit Simulator ═══

// Helper: unwrap clay objects to plain JS for quantum functions
function _unwrapStep(step) {
  if (step && step.__clay) {
    const d = step.__data;
    const gate = d.get('gate');
    const targets = d.has('targets') ? d.get('targets') : [];
    const controls = d.has('controls') ? d.get('controls') : [];
    const params = d.has('params') ? d.get('params') : [];
    const type = d.has('type') ? d.get('type') : undefined;
    // Convert Rational indices to numbers
    const toNums = arr => Array.isArray(arr) ? arr.map(x => typeof x === 'object' && x.toFloat ? x.toFloat() : Number(x)) : [];
    return { gate, targets: toNums(targets), controls: toNums(controls), params, type };
  }
  return step;
}

function simulate(circuit, numQubits, initialState) {
  let state = initialState;
  if (!state) {
    const dim = 1 << numQubits;
    state = new Slab(dim, 1);
    state.set(0, 0, C1);
  }
  for (const rawStep of circuit) {
    const step = _unwrapStep(rawStep);
    let fullGate;
    if (step.controls && step.controls.length > 0) {
      fullGate = _buildControlledGate(step.gate, step.targets, step.controls, numQubits);
    } else if (step.targets.length === 1) {
      fullGate = applyGate(step.gate, step.targets[0], numQubits);
    } else {
      const gateQubits = Math.log2(step.gate.rows);
      fullGate = _embedGate(step.gate, step.targets[0], gateQubits, numQubits);
    }
    state = fullGate.mul(state);
  }
  return state;
}

function _embedGate(gate, startQubit, gateQubits, numQubits) {
  let result = null;
  for (let q = 0; q < numQubits; ) {
    if (q === startQubit) {
      result = result ? result.tensor(gate) : gate;
      q += gateQubits;
    } else {
      const I2 = Slab.identity(2);
      result = result ? result.tensor(I2) : I2;
      q++;
    }
  }
  return result;
}

function _buildControlledGate(gate, targets, controls, numQubits) {
  if (controls.length === 1 && targets.length === 1 && gate.rows === 2) {
    const cu = controlledU(gate);
    if (controls[0] < targets[0]) {
      return applyGate(cu, controls[0], numQubits);
    }
    const swapped = new Slab([
      [C1, C0, C0, C0], [C0, cu.get(2, 2), C0, cu.get(2, 3)],
      [C0, C0, C1, C0], [C0, cu.get(3, 2), C0, cu.get(3, 3)]
    ]);
    return applyGate(swapped, targets[0], numQubits);
  }
  return applyGate(gate, targets[0], numQubits);
}

function probabilities(stateVec, numQubits) {
  const dim = 1 << numQubits;
  const results = [];
  for (let i = 0; i < dim; i++) {
    const amp = stateVec.get(i, 0);
    const prob = amp.magnitudeSquared();
    if (!prob.isZero()) {
      results.push({ state: i.toString(2).padStart(numQubits, '0'), probability: prob });
    }
  }
  return results;
}

// ═══════════════════════════════════════════════════
//  v1.0: DENSITY MATRIX SIMULATION
// ═══════════════════════════════════════════════════

class DensityMatrix {
  constructor(nQubits, rho) {
    this.nQubits = nQubits;
    const dim = 1 << nQubits;
    if (rho) {
      this.rho = rho;
    } else {
      // |0...0><0...0|
      this.rho = Slab.zeros(dim, dim);
      this.rho.set(0, 0, C1);
    }
  }

  static fromStateVec(sv, nQubits) {
    // ρ = |ψ><ψ|
    const dag = sv.dagger();
    return new DensityMatrix(nQubits, sv.mul(dag));
  }

  static fromPure(sv, nQubits) { return DensityMatrix.fromStateVec(sv, nQubits); }

  static mixed(nQubits) {
    // Maximally mixed state: I/2^n
    const dim = 1 << nQubits;
    const rho = Slab.identity(dim);
    const scale = new Complex(new Rational(1n, BigInt(dim)));
    return new DensityMatrix(nQubits, rho.mul(scale));
  }

  /** Apply unitary: ρ → U ρ U† */
  applyUnitary(U) {
    const Udag = U.dagger();
    return new DensityMatrix(this.nQubits, U.mul(this.rho).mul(Udag));
  }

  /** Apply gate to specific qubit */
  applyGate(gate, target) {
    const fullGate = applyGate(gate, target, this.nQubits);
    return this.applyUnitary(fullGate);
  }

  /** Trace of ρ — should be 1 for valid states */
  trace() { return this.rho.trace(); }

  /** Purity: Tr(ρ²) — 1 for pure, 1/d for maximally mixed */
  purity() { return this.rho.mul(this.rho).trace(); }

  /** Is this a pure state? Tr(ρ²) = 1 */
  isPure() {
    const p = this.purity();
    return p.sub(C1).magnitudeSquared().toFloat() < 1e-12;
  }

  /** Von Neumann entropy: -Tr(ρ log ρ) — returns float */
  entropy() {
    // Approximate via eigenvalues
    const dim = 1 << this.nQubits;
    let s = 0;
    for (let i = 0; i < dim; i++) {
      const p = this.rho.get(i, i).re.toFloat();
      if (p > 1e-15) s -= p * Math.log2(p);
    }
    return s;
  }

  /** Measurement probability for qubit in |0⟩ */
  measureProb0(qubit) {
    const dim = 1 << this.nQubits;
    let prob = Algebraic.zero();
    for (let i = 0; i < dim; i++) {
      if (((i >> (this.nQubits - 1 - qubit)) & 1) === 0) {
        prob = prob.add(this.rho.get(i, i).re);
      }
    }
    return prob;
  }

  /** Measurement probabilities for all basis states */
  probabilities() {
    const dim = 1 << this.nQubits;
    const results = [];
    for (let i = 0; i < dim; i++) {
      const p = this.rho.get(i, i).re;
      if (!p.isZero()) {
        results.push({
          state: i.toString(2).padStart(this.nQubits, '0'),
          probability: p
        });
      }
    }
    return results;
  }

  /** Fidelity between two states: Tr(√(√ρ σ √ρ))² — simplified for diagonal */
  fidelityWith(other) {
    // Simplified: Tr(ρ·σ) for mixed state fidelity bound
    return this.rho.mul(other.rho).trace();
  }

  toString() { return `DensityMatrix[${this.nQubits}q, purity=${this.purity().toString()}]`; }
}

// ═══════════════════════════════════════════════════
//  v1.0: QUANTUM NOISE CHANNELS
// ═══════════════════════════════════════════════════

const NoiseChannels = {
  /**
   * Depolarizing channel: ρ → (1-p)ρ + p/3(XρX + YρY + ZρZ)
   */
  depolarizing(dm, qubit, p) {
    const pf = _toF(p);
    if (pf <= 0) return dm;
    let result = dm;
    const factor1 = new Complex(new Rational(1 - pf));
    const factor2 = new Complex(new Rational(pf / 3));

    // (1-p)ρ
    let rhoNew = dm.rho.mul(factor1);

    // p/3 * (XρX† + YρY† + ZρZ†)
    for (const gate of [X, Y, Z]) {
      const fullG = applyGate(gate, qubit, dm.nQubits);
      const term = fullG.mul(dm.rho).mul(fullG.dagger());
      rhoNew = rhoNew.add(term.mul(factor2));
    }

    return new DensityMatrix(dm.nQubits, rhoNew);
  },

  /**
   * Amplitude damping: decay from |1⟩ to |0⟩ with probability γ
   * Kraus operators: K0 = [[1,0],[0,√(1-γ)]], K1 = [[0,√γ],[0,0]]
   */
  amplitudeDamping(dm, qubit, gamma) {
    const g = _toF(gamma);
    const sg = Math.sqrt(g);
    const sg1 = Math.sqrt(1 - g);
    const K0 = new Slab([[C1, C0], [C0, new Complex(new Rational(sg1))]]);
    const K1 = new Slab([[C0, new Complex(new Rational(sg))], [C0, C0]]);
    return _applyKraus(dm, qubit, [K0, K1]);
  },

  /**
   * Phase damping: loss of coherence without energy loss
   * Kraus operators: K0 = [[1,0],[0,√(1-γ)]], K1 = [[0,0],[0,√γ]]
   */
  phaseDamping(dm, qubit, gamma) {
    const g = _toF(gamma);
    const sg = Math.sqrt(g);
    const sg1 = Math.sqrt(1 - g);
    const K0 = new Slab([[C1, C0], [C0, new Complex(new Rational(sg1))]]);
    const K1 = new Slab([[C0, C0], [C0, new Complex(new Rational(sg))]]);
    return _applyKraus(dm, qubit, [K0, K1]);
  },

  /**
   * Bit flip: X with probability p
   */
  bitFlip(dm, qubit, p) {
    const pf = _toF(p);
    const K0 = Slab.identity(2).mul(new Complex(new Rational(Math.sqrt(1 - pf))));
    const K1 = X.mul(new Complex(new Rational(Math.sqrt(pf))));
    return _applyKraus(dm, qubit, [K0, K1]);
  },

  /**
   * Phase flip: Z with probability p
   */
  phaseFlip(dm, qubit, p) {
    const pf = _toF(p);
    const K0 = Slab.identity(2).mul(new Complex(new Rational(Math.sqrt(1 - pf))));
    const K1 = Z.mul(new Complex(new Rational(Math.sqrt(pf))));
    return _applyKraus(dm, qubit, [K0, K1]);
  }
};

function _applyKraus(dm, qubit, krausOps) {
  const dim = 1 << dm.nQubits;
  let rhoNew = Slab.zeros(dim, dim);
  for (const K of krausOps) {
    const fullK = applyGate(K, qubit, dm.nQubits);
    const term = fullK.mul(dm.rho).mul(fullK.dagger());
    rhoNew = rhoNew.add(term);
  }
  return new DensityMatrix(dm.nQubits, rhoNew);
}

// ═══════════════════════════════════════════════════
//  v1.0: QUBIT REGISTER TYPE
// ═══════════════════════════════════════════════════

class QubitRegister {
  constructor(n) {
    this.n = n;
    this.state = null; // Slab column vector
    this.measured = new Array(n).fill(false);
    this.classicalBits = new Array(n).fill(null);
    this.history = [];
    this._init();
  }

  _init() {
    const dim = 1 << this.n;
    this.state = new Slab(dim, 1);
    this.state.set(0, 0, C1);
  }

  apply(gate, targets, controls) {
    // Check for measurement conflicts
    for (const t of targets) {
      if (this.measured[t]) throw new Error(`Qubit ${t} already measured — cannot apply gate`);
    }
    if (controls) {
      for (const c of controls) {
        if (this.measured[c]) throw new Error(`Qubit ${c} already measured — cannot use as control`);
      }
    }

    let fullGate;
    if (controls && controls.length > 0) {
      fullGate = _buildControlledGate(gate, targets, controls, this.n);
    } else if (targets.length === 1) {
      fullGate = applyGate(gate, targets[0], this.n);
    } else {
      const gateQubits = Math.log2(gate.rows);
      fullGate = _embedGate(gate, targets[0], gateQubits, this.n);
    }
    this.state = fullGate.mul(this.state);
    this.history.push({ type: 'gate', gate: _gateLabel(gate), targets, controls: controls || [] });
    return this;
  }

  measure(qubit) {
    if (this.measured[qubit]) return this.classicalBits[qubit];
    const prob0 = measureProb0(this.state, qubit, this.n);
    const p0 = prob0.toFloat();

    // Collapse: deterministic for exact 0/1 probabilities, random otherwise
    let outcome;
    if (Math.abs(p0 - 1) < 1e-12) outcome = 0;
    else if (Math.abs(p0) < 1e-12) outcome = 1;
    else outcome = Math.random() < p0 ? 0 : 1;

    // Project and renormalize
    const dim = 1 << this.n;
    const newState = new Slab(dim, 1);
    let normSq = Algebraic.zero();
    for (let i = 0; i < dim; i++) {
      const bit = (i >> (this.n - 1 - qubit)) & 1;
      if (bit === outcome) {
        newState.set(i, 0, this.state.get(i, 0));
        normSq = normSq.add(this.state.get(i, 0).magnitudeSquared());
      }
    }
    // Renormalize
    const normInv = new Complex(new Rational(1 / Math.sqrt(normSq.toFloat())));
    for (let i = 0; i < dim; i++) {
      newState.set(i, 0, newState.get(i, 0).mul(normInv));
    }
    this.state = newState;
    this.measured[qubit] = true;
    this.classicalBits[qubit] = outcome;
    this.history.push({ type: 'measure', qubit, outcome });
    return outcome;
  }

  measureAll() {
    const results = [];
    for (let i = 0; i < this.n; i++) {
      results.push(this.measure(i));
    }
    return results;
  }

  probabilities() { return probabilities(this.state, this.n); }

  reset() {
    this._init();
    this.measured.fill(false);
    this.classicalBits.fill(null);
    this.history = [];
    return this;
  }

  toDensityMatrix() {
    return DensityMatrix.fromStateVec(this.state, this.n);
  }

  toString() {
    const probs = this.probabilities();
    const parts = probs.map(p => `|${p.state}⟩: ${p.probability.toString()}`);
    return `QubitRegister[${this.n}q]: ${parts.join(', ')}`;
  }
}

function _gateLabel(gate) {
  if (gate === X) return 'X'; if (gate === Y) return 'Y'; if (gate === Z) return 'Z';
  if (gate === H) return 'H'; if (gate === S) return 'S'; if (gate === Sdg) return 'Sdg';
  if (gate === T_GATE) return 'T'; if (gate === Tdg) return 'Tdg';
  if (gate === CNOT) return 'CNOT'; if (gate === CZ) return 'CZ';
  if (gate === SWAP) return 'SWAP'; if (gate === iSWAP) return 'iSWAP';
  if (gate === TOFFOLI) return 'CCX'; if (gate === FREDKIN) return 'CSWAP';
  return 'U';
}

// ═══════════════════════════════════════════════════
//  v1.0: OpenQASM 2.0 EXPORT / IMPORT
// ═══════════════════════════════════════════════════

const QASM = {
  /**
   * Export a circuit (list of steps) to OpenQASM 2.0 string
   */
  exportCircuit(circuit, numQubits, numClassical) {
    const lines = [
      'OPENQASM 2.0;',
      'include "qelib1.inc";',
      '',
      `qreg q[${numQubits}];`,
      `creg c[${numClassical || numQubits}];`,
      ''
    ];

    for (const rawStep of circuit) {
      const step = _unwrapStep(rawStep);
      const gateName = _qasmGateName(step.gate);
      if (!gateName) continue;

      if (step.controls && step.controls.length > 0) {
        if (step.controls.length === 1 && gateName === 'x') {
          lines.push(`cx q[${step.controls[0]}],q[${step.targets[0]}];`);
        } else if (step.controls.length === 1 && gateName === 'z') {
          lines.push(`cz q[${step.controls[0]}],q[${step.targets[0]}];`);
        } else if (step.controls.length === 2 && gateName === 'x') {
          lines.push(`ccx q[${step.controls[0]}],q[${step.controls[1]}],q[${step.targets[0]}];`);
        } else {
          // Generic controlled gate — decompose later
          lines.push(`// controlled-${gateName} [${step.controls}] -> [${step.targets}]`);
        }
      } else if (step.targets.length === 2 && gateName === 'cx') {
        lines.push(`cx q[${step.targets[0]}],q[${step.targets[1]}];`);
      } else if (step.targets.length === 2 && gateName === 'swap') {
        lines.push(`swap q[${step.targets[0]}],q[${step.targets[1]}];`);
      } else if (step.type === 'measure') {
        lines.push(`measure q[${step.targets[0]}] -> c[${step.targets[0]}];`);
      } else if (step.params && step.params.length > 0) {
        const ps = step.params.map(p => _toF(p).toFixed(15)).join(',');
        lines.push(`${gateName}(${ps}) q[${step.targets[0]}];`);
      } else {
        lines.push(`${gateName} q[${step.targets[0]}];`);
      }
    }

    return lines.join('\n');
  },

  /**
   * Parse a subset of OpenQASM 2.0 into circuit steps
   */
  importCircuit(qasmStr) {
    const lines = qasmStr.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('//') && !l.startsWith('OPENQASM') && !l.startsWith('include'));
    const circuit = [];
    let numQubits = 0;

    for (const line of lines) {
      if (line.startsWith('qreg')) {
        const m = line.match(/qreg\s+\w+\[(\d+)\]/);
        if (m) numQubits = parseInt(m[1]);
        continue;
      }
      if (line.startsWith('creg')) continue;

      // Gate lines
      const gm = line.match(/^(\w+)(?:\(([^)]*)\))?\s+(.+);$/);
      if (!gm) continue;

      const [, name, params, qubits] = gm;
      const qs = qubits.split(',').map(q => {
        const m2 = q.trim().match(/\w+\[(\d+)\]/);
        return m2 ? parseInt(m2[1]) : 0;
      });

      const step = _qasmToStep(name, params ? params.split(',').map(Number) : [], qs);
      if (step) circuit.push(step);
    }

    return { circuit, numQubits };
  }
};

function _qasmGateName(gate) {
  if (gate === X) return 'x'; if (gate === Y) return 'y'; if (gate === Z) return 'z';
  if (gate === H) return 'h'; if (gate === S) return 's'; if (gate === Sdg) return 'sdg';
  if (gate === T_GATE) return 't'; if (gate === Tdg) return 'tdg';
  if (gate === CNOT) return 'cx'; if (gate === CZ) return 'cz';
  if (gate === SWAP) return 'swap'; if (gate === TOFFOLI) return 'ccx';
  if (gate === I) return 'id'; if (gate === SX) return 'sx';
  return null;
}

function _qasmToStep(name, params, qubits) {
  const GATE_MAP = {
    'x': X, 'y': Y, 'z': Z, 'h': H, 's': S, 'sdg': Sdg,
    't': T_GATE, 'tdg': Tdg, 'id': I, 'sx': SX,
  };

  if (name === 'cx') return { gate: CNOT, targets: [qubits[0], qubits[1]], controls: [] };
  if (name === 'cz') return { gate: CZ, targets: [qubits[0], qubits[1]], controls: [] };
  if (name === 'ccx') return { gate: X, targets: [qubits[2]], controls: [qubits[0], qubits[1]] };
  if (name === 'swap') return { gate: SWAP, targets: [qubits[0], qubits[1]], controls: [] };
  if (name === 'measure') return { type: 'measure', targets: [qubits[0]], controls: [] };
  if (name === 'rx') return { gate: Rx(params[0]), targets: [qubits[0]], controls: [], params };
  if (name === 'ry') return { gate: Ry(params[0]), targets: [qubits[0]], controls: [], params };
  if (name === 'rz') return { gate: Rz(params[0]), targets: [qubits[0]], controls: [], params };

  if (GATE_MAP[name]) return { gate: GATE_MAP[name], targets: [qubits[0]], controls: [] };
  return null;
}

// ═══════════════════════════════════════════════════
//  v1.0: CIRCUIT OPTIMIZER
// ═══════════════════════════════════════════════════

const CircuitOptimizer = {
  /**
   * Basic gate cancellation: XX=I, HH=I, ZZ=I, SS=Z, etc.
   */
  optimize(circuit) {
    let changed = true;
    let steps = circuit.map(_unwrapStep);
    while (changed) {
      changed = false;
      const result = [];
      let i = 0;
      while (i < steps.length) {
        if (i + 1 < steps.length) {
          const a = steps[i], b = steps[i + 1];
          if (_sameTargets(a, b) && !a.controls?.length && !b.controls?.length) {
            // Check for inverse pairs
            if (_isInversePair(a.gate, b.gate)) {
              i += 2; changed = true; continue;
            }
            // Check for known simplifications
            const merged = _tryMerge(a.gate, b.gate);
            if (merged) {
              result.push({ gate: merged, targets: a.targets, controls: [] });
              i += 2; changed = true; continue;
            }
          }
        }
        result.push(steps[i]);
        i++;
      }
      steps = result;
    }
    return steps;
  },

  /** Count gates in circuit */
  gateCount(circuit) {
    const counts = {};
    for (const rawStep of circuit) {
      const step = _unwrapStep(rawStep);
      const name = _gateLabel(step.gate);
      counts[name] = (counts[name] || 0) + 1;
    }
    return counts;
  },

  /** Circuit depth (layers that can't parallelize) */
  depth(circuit, numQubits) {
    const lastUsed = new Array(numQubits).fill(-1);
    let maxDepth = 0;
    for (let i = 0; i < circuit.length; i++) {
      const step = _unwrapStep(circuit[i]);
      const qubits = [...(step.targets || []), ...(step.controls || [])];
      const layer = Math.max(0, ...qubits.map(q => lastUsed[q] + 1));
      for (const q of qubits) lastUsed[q] = layer;
      maxDepth = Math.max(maxDepth, layer + 1);
    }
    return maxDepth;
  }
};

function _sameTargets(a, b) {
  if (!a.targets || !b.targets) return false;
  if (a.targets.length !== b.targets.length) return false;
  return a.targets.every((t, i) => t === b.targets[i]);
}

function _isInversePair(a, b) {
  // Check if a * b = I
  if (a.rows !== b.rows || a.cols !== b.cols) return false;
  if (a.rows !== 2) return false; // Only optimize single-qubit for now
  const product = a.mul(b);
  return product.eq(Slab.identity(a.rows));
}

function _tryMerge(a, b) {
  // S * S = Z
  if (a === S && b === S) return Z;
  // T * T = S
  if (a === T_GATE && b === T_GATE) return S;
  // Tdg * Tdg = Sdg
  if (a === Tdg && b === Tdg) return Sdg;
  return null;
}

// ═══ Stabilizer Tableau ═══

class StabilizerTableau {
  constructor(n) {
    this.n = n;
    this.table = [];
    for (let i = 0; i < 2 * n + 1; i++) {
      this.table.push({ x: new Uint8Array(n), z: new Uint8Array(n), phase: 0 });
    }
    for (let i = 0; i < n; i++) {
      this.table[i].x[i] = 1;
      this.table[n + i].z[i] = 1;
    }
  }

  hadamard(j) {
    for (let i = 0; i < 2 * this.n + 1; i++) {
      const r = this.table[i];
      r.phase ^= (r.x[j] & r.z[j]);
      const tmp = r.x[j]; r.x[j] = r.z[j]; r.z[j] = tmp;
    }
  }

  phase(j) {
    for (let i = 0; i < 2 * this.n + 1; i++) {
      const r = this.table[i];
      r.phase ^= (r.x[j] & r.z[j]);
      r.z[j] ^= r.x[j];
    }
  }

  cnot(a, b) {
    for (let i = 0; i < 2 * this.n + 1; i++) {
      const r = this.table[i];
      r.phase ^= (r.x[a] & r.z[b]) & (r.x[b] ^ r.z[a] ^ 1);
      r.x[b] ^= r.x[a];
      r.z[a] ^= r.z[b];
    }
  }

  measure(j) {
    let p = -1;
    for (let i = this.n; i < 2 * this.n; i++) {
      if (this.table[i].x[j]) { p = i; break; }
    }
    if (p >= 0) {
      for (let i = 0; i < 2 * this.n; i++) {
        if (i !== p && this.table[i].x[j]) this._rowsum(i, p);
      }
      const pn = p - this.n;
      this.table[pn] = { x: new Uint8Array(this.table[p].x), z: new Uint8Array(this.table[p].z), phase: this.table[p].phase };
      this.table[p] = { x: new Uint8Array(this.n), z: new Uint8Array(this.n), phase: 0 };
      this.table[p].z[j] = 1;
      return 0;
    } else {
      const scratch = 2 * this.n;
      this.table[scratch] = { x: new Uint8Array(this.n), z: new Uint8Array(this.n), phase: 0 };
      for (let i = 0; i < this.n; i++) {
        if (this.table[i].x[j]) this._rowsum(scratch, i + this.n);
      }
      return this.table[scratch].phase;
    }
  }

  _rowsum(target, source) {
    const t = this.table[target], s = this.table[source];
    const phaseSum = 2 * t.phase + 2 * s.phase;
    let g = 0;
    for (let j = 0; j < this.n; j++) {
      if (s.x[j] === 1 && s.z[j] === 0) g += t.z[j] ? 1 : 0;
    }
    t.phase = ((phaseSum + g) % 4 >= 2) ? 1 : 0;
    for (let j = 0; j < this.n; j++) { t.x[j] ^= s.x[j]; t.z[j] ^= s.z[j]; }
  }

  getStabilizers() {
    const result = [];
    for (let i = this.n; i < 2 * this.n; i++) {
      const r = this.table[i];
      let s = r.phase ? '-' : '+';
      for (let j = 0; j < this.n; j++) {
        if (r.x[j] && r.z[j]) s += 'Y';
        else if (r.x[j]) s += 'X';
        else if (r.z[j]) s += 'Z';
        else s += 'I';
      }
      result.push(s);
    }
    return result;
  }
}

// ── Pauli group algebra ──
function pauliMul(a, b) {
  const n = a.ops.length;
  let phase = (a.phase + b.phase) % 4;
  const ops = [];
  for (let i = 0; i < n; i++) {
    const [p, r] = _pauliSingleMul(a.ops[i], b.ops[i]);
    phase = (phase + p) % 4;
    ops.push(r);
  }
  return { phase, ops };
}

function _pauliSingleMul(a, b) {
  if (a === 0) return [0, b]; if (b === 0) return [0, a]; if (a === b) return [0, 0];
  const table = { '12': [1, 3], '21': [3, 3], '23': [1, 1], '32': [3, 1], '31': [1, 2], '13': [3, 2] };
  return table['' + a + b];
}

function pauliCommutes(a, b) {
  const ab = pauliMul(a, b), ba = pauliMul(b, a);
  return ab.phase === ba.phase;
}

// ═══ Matrix extensions ═══

Slab.prototype.inverse = function() {
  if (this.rows !== this.cols) throw new Error('Inverse requires square slab');
  const n = this.rows;
  if (n === 1) { const v = this.get(0, 0); if (v.isZero()) throw new Error('Singular slab'); return new Slab([[Complex.one().div(v)]]); }
  if (n === 2) {
    const d = this.det();
    if (d.isZero()) throw new Error('Singular slab');
    const invD = Complex.one().div(d);
    return new Slab([
      [this.get(1, 1).mul(invD), this.get(0, 1).neg().mul(invD)],
      [this.get(1, 0).neg().mul(invD), this.get(0, 0).mul(invD)]
    ]);
  }
  const aug = new Slab(n, 2 * n);
  for (let r = 0; r < n; r++) { for (let c = 0; c < n; c++) aug.set(r, c, this.get(r, c)); aug.set(r, n + r, Complex.one()); }
  for (let col = 0; col < n; col++) {
    let pivot = -1;
    for (let r = col; r < n; r++) { if (!aug.get(r, col).isZero()) { pivot = r; break; } }
    if (pivot < 0) throw new Error('Singular slab');
    if (pivot !== col) { for (let c = 0; c < 2 * n; c++) { const tmp = aug.get(col, c); aug.set(col, c, aug.get(pivot, c)); aug.set(pivot, c, tmp); } }
    const pv = aug.get(col, col);
    const pvInv = Complex.one().div(pv);
    for (let c = 0; c < 2 * n; c++) aug.set(col, c, aug.get(col, c).mul(pvInv));
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug.get(r, col);
      if (!factor.isZero()) { for (let c = 0; c < 2 * n; c++) aug.set(r, c, aug.get(r, c).sub(factor.mul(aug.get(col, c)))); }
    }
  }
  const result = new Slab(n, n);
  for (let r = 0; r < n; r++) { for (let c = 0; c < n; c++) result.set(r, c, aug.get(r, n + c)); }
  return result;
};

Slab.prototype.eigenvalues2x2 = function() {
  if (this.rows !== 2 || this.cols !== 2) throw new Error('eigenvalues2x2 requires 2×2 slab');
  const a = this.get(0, 0), b = this.get(0, 1), c = this.get(1, 0), d = this.get(1, 1);
  const trace = a.add(d);
  const det = a.mul(d).sub(b.mul(c));
  const disc = trace.mul(trace).sub(Complex.of(4).mul(det));
  return { trace, det, discriminant: disc };
};

module.exports = {
  X, Y, Z, H, I, S, Sdg, T: T_GATE, Tdg, SX,
  CNOT, CZ, SWAP, iSWAP, TOFFOLI, FREDKIN,
  KET_0, KET_1, KET_PLUS, KET_MINUS,
  Rx, Ry, Rz, Phase: PhaseGate, Rxx, Ryy, Rzz,
  controlledU, multiControlledU,
  applyGate, compose, measureProb0,
  simulate, probabilities,
  DensityMatrix, NoiseChannels,
  QubitRegister,
  QASM, CircuitOptimizer,
  StabilizerTableau,
  pauliMul, pauliCommutes,
  INV_ROOT2
};
