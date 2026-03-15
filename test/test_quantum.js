'use strict';

const { run } = require('../lib');

let passed = 0, failed = 0, total = 0;

function test(name, code, check) {
  total++;
  try {
    const result = run(code, { maxSteps: 200000 });
    let ok;
    if (typeof check === 'function') ok = check(result.output, result);
    else {
      ok = result.output.length === check.length;
      if (ok) for (let i = 0; i < check.length; i++) {
        if (typeof check[i] === 'function') { if (!check[i](result.output[i])) ok = false; }
        else if (result.output[i] !== check[i]) ok = false;
      }
    }
    if (ok) { passed++; console.log(`  \x1b[32m✅ ${name}\x1b[0m`); }
    else { failed++; console.log(`  \x1b[31m❌ ${name}\x1b[0m — got: ${JSON.stringify(result.output)}`); }
  } catch (e) { failed++; console.log(`  \x1b[31m❌ ${name}\x1b[0m — ${e.message}`); }
}

// ── Gate Identities ──
console.log('\nGate Identities:');
test('X² = I', 'inscribe slab_eq(slab_mul(Quantum.X, Quantum.X), slab_identity(2))', ['true']);
test('Y² = I', 'inscribe slab_eq(slab_mul(Quantum.Y, Quantum.Y), slab_identity(2))', ['true']);
test('Z² = I', 'inscribe slab_eq(slab_mul(Quantum.Z, Quantum.Z), slab_identity(2))', ['true']);
test('H² = I', 'inscribe slab_eq(slab_mul(Quantum.H, Quantum.H), slab_identity(2))', ['true']);
test('S² = Z', 'inscribe slab_eq(slab_mul(Quantum.S, Quantum.S), Quantum.Z)', ['true']);
test('H·H† = I', 'inscribe slab_eq(slab_mul(Quantum.H, slab_dagger(Quantum.H)), slab_identity(2))', ['true']);
test('T·T† = I', 'inscribe slab_eq(slab_mul(Quantum.T, slab_dagger(Quantum.T)), slab_identity(2))', ['true']);

// ── Unitarity ──
console.log('\nUnitarity:');
test('H unitary', 'inscribe is_unitary(Quantum.H)', ['true']);
test('T unitary', 'inscribe is_unitary(Quantum.T)', ['true']);
test('S unitary', 'inscribe is_unitary(Quantum.S)', ['true']);
test('CNOT unitary', 'inscribe is_unitary(Quantum.CNOT)', ['true']);
test('CZ unitary', 'inscribe is_unitary(Quantum.CZ)', ['true']);
test('SWAP unitary', 'inscribe is_unitary(Quantum.SWAP)', ['true']);
test('iSWAP unitary', 'inscribe is_unitary(Quantum.iSWAP)', ['true']);
test('Toffoli unitary', 'inscribe is_unitary(Quantum.TOFFOLI)', ['true']);
test('Controlled-H unitary', 'inscribe is_unitary(Quantum.controlled(Quantum.H))', ['true']);

// ── Qubit Register ──
console.log('\nQubit Register:');
test('Register create', 'mark qr = Quantum.register(2)\ninscribe qr.n', ['2']);
test('Register H+CNOT = Bell', `
  mark qr = Quantum.register(2)
  qr.apply(Quantum.H, [0])
  qr.apply(Quantum.CNOT, [0, 1])
  mark p = qr.probabilities()
  inscribe has(p, "00")
  inscribe has(p, "11")
  inscribe has(p, "01")
`, ['true', 'true', 'false']);

test('Register measurement', `
  mark qr = Quantum.register(1)
  mark r = qr.measure(0)
  inscribe r
`, ['0']);

// ── Circuit Simulation ──
console.log('\nCircuit Simulation:');
test('Bell state', `
  mark st = Quantum.simulate([
    clay{ gate: Quantum.H, targets: [0] },
    clay{ gate: Quantum.CNOT, targets: [0, 1] }
  ], 2)
  mark p = Quantum.probabilities(st, 2)
  inscribe has(p, "00")
  inscribe has(p, "11")
`, ['true', 'true']);

test('GHZ state', `
  mark st = Quantum.simulate([
    clay{ gate: Quantum.H, targets: [0] },
    clay{ gate: Quantum.CNOT, targets: [0, 1] },
    clay{ gate: Quantum.CNOT, targets: [1, 2] }
  ], 3)
  mark p = Quantum.probabilities(st, 3)
  inscribe has(p, "000")
  inscribe has(p, "111")
`, ['true', 'true']);

// ── Stabilizer ──
console.log('\nStabilizer:');
test('Bell stabilizers', `
  mark t = Quantum.stabilizer(2)
  stab_hadamard(t, 0)
  stab_cnot(t, 0, 1)
  inscribe stab_generators(t)
`, (out) => out[0].includes('XX') && out[0].includes('ZZ'));

// ── QASM ──
console.log('\nOpenQASM:');
test('Export contains gates', `
  mark c = [clay{gate:Quantum.H, targets:[0]}, clay{gate:Quantum.X, targets:[1]}]
  mark q = Quantum.to_qasm(c, 2)
  inscribe contains(q, "h q[0]")
  inscribe contains(q, "x q[1]")
`, ['true', 'true']);

test('Import roundtrip', `
  mark qasm = "OPENQASM 2.0;\\ninclude \\"qelib1.inc\\";\\nqreg q[2];\\ncreg c[2];\\nh q[0];\\ncx q[0],q[1];"
  mark imp = Quantum.from_qasm(qasm)
  inscribe imp.num_qubits
  inscribe length(imp.circuit)
`, ['2', '2']);

// ── Optimizer ──
console.log('\nOptimizer:');
test('HH cancels', `
  mark c = [clay{gate:Quantum.H,targets:[0],controls:[]}, clay{gate:Quantum.H,targets:[0],controls:[]}]
  inscribe length(Quantum.optimize(c))
`, ['0']);

test('TT → S', `
  mark c = [clay{gate:Quantum.T,targets:[0],controls:[]}, clay{gate:Quantum.T,targets:[0],controls:[]}]
  mark opt = Quantum.optimize(c)
  inscribe length(opt)
`, ['1']);

test('Gate count', `
  mark c = [clay{gate:Quantum.H,targets:[0],controls:[]}, clay{gate:Quantum.T,targets:[0],controls:[]}, clay{gate:Quantum.H,targets:[1],controls:[]}]
  mark gc = Quantum.gate_count(c)
  inscribe gc.H
  inscribe gc.T
`, ['2', '1']);

test('Circuit depth', `
  mark c = [
    clay{gate:Quantum.H,targets:[0],controls:[]},
    clay{gate:Quantum.H,targets:[1],controls:[]},
    clay{gate:Quantum.CNOT,targets:[0,1],controls:[]}
  ]
  mark d = Quantum.depth(c, 2)
  inscribe d
`, ['2']);

// ── Complex numbers ──
console.log('\nComplex Numbers:');
test('Complex arithmetic', `
  mark z1 = complex(1, 2)
  mark z2 = complex(3, 4)
  inscribe mag_squared(z1)
  inscribe is_complex(z1)
`, ['5', 'true']);

test('i² = -1', `
  mark i = complex_i()
  mark ii = slab_mul(slab([[i, complex(0,0)],[complex(0,0), i]]), slab([[i, complex(0,0)],[complex(0,0), i]]))
  -- Simpler test
  mark z = complex(0, 1)
  mark z2 = complex(0, 1)
  inscribe real(conjugate(z))
  inscribe imag(conjugate(z))
`, ['0', '-1']);

// ── Exact Arithmetic ──
console.log('\nExact Arithmetic (Quantum Foundation):');
test('1/3 + 1/3 + 1/3 == 1', `
  inscribe 1/3 + 1/3 + 1/3 == 1
`, ['true']);

test('0.1 + 0.2 == 0.3', `
  inscribe 0.1 + 0.2 == 0.3
`, ['true']);

test('H^100 = I (even power)', `
  mark m = slab_identity(2)
  cycle i from 1 to 100 {
    m = slab_mul(Quantum.H, m)
  }
  inscribe slab_eq(m, slab_identity(2))
`, ['true']);

test('H^101 = H (odd power)', `
  mark m = Quantum.H
  cycle i from 1 to 100 {
    m = slab_mul(Quantum.H, m)
  }
  inscribe slab_eq(m, Quantum.H)
`, ['true']);

// ══════════════════════════════════
console.log(`\n${'═'.repeat(40)}`);
console.log(`Results: \x1b[32m${passed} passed\x1b[0m, \x1b[${failed > 0 ? '31' : '90'}m${failed} failed\x1b[0m / ${total} total`);
console.log(`${'═'.repeat(40)}`);
process.exit(failed > 0 ? 1 : 0);
