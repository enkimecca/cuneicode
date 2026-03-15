'use strict';

/**
 * Cuneicode Capability-Based Security — v2.0
 *
 * Controls what untrusted code can access. Instead of running everything
 * with full permissions, code runs with only the capabilities it's been
 * granted. This enables safe execution of third-party tablets.
 *
 * Capabilities:
 *   fs:read     — read files
 *   fs:write    — write files
 *   net:http    — make HTTP requests
 *   net:listen  — start servers
 *   process:exec — execute shell commands
 *   process:env  — read environment variables
 *   crypto       — use cryptographic operations
 *   ffi          — call foreign functions
 *   quantum      — use quantum simulator
 *   temporal     — access system clock
 *
 * Usage:
 *   mark sandbox = Capability.sandbox(["fs:read", "crypto"])
 *   sandbox.run("inscribe Fs.read('data.txt')")  -- OK
 *   sandbox.run("Fs.write('hack.txt', 'pwned')") -- DENIED
 */

class CapabilitySet {
  constructor(caps = []) {
    this.__capability = true;
    this.granted = new Set(caps.map(c => c.toLowerCase()));
    this.denied = [];
    this.auditLog = [];
  }

  has(cap) {
    const allowed = this.granted.has(cap) || this.granted.has('*');
    this.auditLog.push({ cap, allowed, timestamp: Date.now() });
    if (!allowed) this.denied.push({ cap, timestamp: Date.now() });
    return allowed;
  }

  grant(cap) { this.granted.add(cap.toLowerCase()); return this; }
  revoke(cap) { this.granted.delete(cap.toLowerCase()); return this; }

  check(cap) {
    if (!this.has(cap)) {
      throw new Error(`Permission denied: '${cap}' capability not granted. Add it to the sandbox: Capability.sandbox([..., "${cap}"])`);
    }
  }

  // Predefined profiles
  static readonly() { return new CapabilitySet(['fs:read', 'crypto', 'quantum', 'temporal']); }
  static standard() { return new CapabilitySet(['fs:read', 'fs:write', 'net:http', 'crypto', 'quantum', 'temporal', 'process:env']); }
  static full() { return new CapabilitySet(['*']); }
  static none() { return new CapabilitySet([]); }

  toString() { return `Capabilities(${[...this.granted].join(', ')})`; }
}

// ── Namespace guard — wraps a module to check capabilities ───────────────

function guardModule(module, capSet, requiredCap) {
  const guarded = {};
  for (const [key, value] of Object.entries(module)) {
    if (value && value.__builtin) {
      guarded[key] = {
        __builtin: true,
        fn: (args) => {
          capSet.check(requiredCap);
          return value.fn(args);
        }
      };
    } else {
      guarded[key] = value;
    }
  }
  return guarded;
}

// ── Module registration ──────────────────────────────────────────────────

const bi = (fn) => ({ __builtin: true, fn });
const { Rational } = require('./rational');
const fromF = (f) => new Rational(typeof f === 'number' ? f : 0);
const makeClay = (obj) => { const m = new Map(); for (const [k, v] of Object.entries(obj)) m.set(k, v); return { __clay: true, __data: m }; };

const CapabilityModule = {
  sandbox: bi(a => {
    const caps = Array.isArray(a[0]) ? a[0].map(String) : [];
    return new CapabilitySet(caps);
  }),
  readonly: bi(() => CapabilitySet.readonly()),
  standard: bi(() => CapabilitySet.standard()),
  full: bi(() => CapabilitySet.full()),
  none: bi(() => CapabilitySet.none()),

  grant: bi(a => { if (a[0]?.__capability) return a[0].grant(String(a[1])); return null; }),
  revoke: bi(a => { if (a[0]?.__capability) return a[0].revoke(String(a[1])); return null; }),
  has: bi(a => a[0]?.__capability ? a[0].has(String(a[1])) : false),
  check: bi(a => { if (a[0]?.__capability) { try { a[0].check(String(a[1])); return true; } catch (_) { return false; } } return false; }),

  // Audit
  denied: bi(a => a[0]?.__capability ? a[0].denied.map(d => makeClay({ cap: d.cap, timestamp: fromF(d.timestamp) })) : []),
  audit_log: bi(a => {
    if (!a[0]?.__capability) return [];
    return a[0].auditLog.map(e => makeClay({ cap: e.cap, allowed: e.allowed, timestamp: fromF(e.timestamp) }));
  }),
  granted: bi(a => a[0]?.__capability ? [...a[0].granted] : []),
};

module.exports = { CapabilitySet, CapabilityModule, guardModule };
