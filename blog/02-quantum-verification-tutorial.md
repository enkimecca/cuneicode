# Verifying quantum circuits with zero drift

Most quantum simulators use IEEE 754 floating-point. The Hadamard gate matrix contains 1/sqrt(2), which has no exact float representation. Every gate application introduces ~1e-16 error. After 100 gates, your simulation has drifted.

Cuneicode solves this with an algebraic number field Q(sqrt 2) — numbers of the form a + b*sqrt(2) where a, b are exact rationals. This means gate composition is exact forever.

## Proof: H squared equals identity

```
-- The Hadamard gate squared should be the identity matrix
inscribe slab_eq(slab_mul(Quantum.H, Quantum.H), slab_identity(2))  -- true

-- So should every Pauli gate
inscribe slab_eq(slab_mul(Quantum.X, Quantum.X), slab_identity(2))  -- true
inscribe slab_eq(slab_mul(Quantum.Y, Quantum.Y), slab_identity(2))  -- true
inscribe slab_eq(slab_mul(Quantum.Z, Quantum.Z), slab_identity(2))  -- true

-- And S squared equals Z
inscribe slab_eq(slab_mul(Quantum.S, Quantum.S), Quantum.Z)         -- true
```

In Qiskit or Cirq, these comparisons would need `np.allclose` with a tolerance. In Cuneicode, they're exact boolean comparisons.

## Chain stability test

Apply 100 Hadamard gates. The result should be exactly the identity:

```
mark chain = slab_identity(2)
cycle i from 1 to 50 {
  chain = slab_mul(chain, Quantum.H)
  chain = slab_mul(chain, Quantum.H)
}
inscribe slab_eq(chain, slab_identity(2))  -- true after 100 gates
```

No simulator using IEEE 754 can pass this test.

## Parameterized circuits and VQE

Cuneicode supports variational algorithms:

```
mark circ = Quantum.param_circuit(2, [3.14, 1.57])
circ = Quantum.add_param_gate(circ, "Rx", 0, 0)
circ = Quantum.add_param_gate(circ, "Ry", 1, 1)
mark result = Quantum.vqe_step(circ, Quantum.Z, 0.1)
inscribe result.energy
```

## State fidelity

Compare quantum states exactly:

```
inscribe Quantum.fidelity(Quantum.KET_0, Quantum.KET_0)  -- 1 (exact)
```

## The workflow: prototype in Cuneicode, execute in Qiskit

Cuneicode isn't trying to replace Qiskit — it can't run on real quantum hardware. The workflow is: design your circuit in Cuneicode where gate composition is exact, verify the mathematical properties you need, then export to QASM and run on hardware via Qiskit.

```
mark qasm = Quantum.to_qasm(circuit, 2)  -- export to OpenQASM
```

This is the "verification layer" pattern: Cuneicode verifies, Qiskit executes.
