'use strict';

/**
 * Cuneicode FFI — Foreign Function Interface v1.2
 *
 * Provides a safe interface for calling native C functions and Node.js
 * native modules from Cuneicode code.
 *
 * Usage in Cuneicode:
 *   mark lib = Ffi.open("libm.so")
 *   mark result = Ffi.call(lib, "sqrt", [25.0])
 *
 *   -- Or use the node module interface:
 *   mark sqlite = Ffi.require("better-sqlite3")
 *
 * Safety model:
 *   - All FFI calls are wrapped in try/catch
 *   - Type marshalling converts between Cuneicode types and JS/C types
 *   - Pointer arithmetic is not exposed (memory-safe)
 *   - FFI must be explicitly enabled via --allow-ffi flag
 */

const { Rational } = require('./rational');

function toF(v) {
  if (v instanceof Rational) return v.toFloat();
  if (typeof v === 'number') return v;
  return Number(v) || 0;
}
function fromF(f) { return new Rational(f); }
function bi(fn) { return { __builtin: true, fn }; }

// ─────────────────────────────────────────────────────────────────────────────
// § 1. TYPE MARSHALLING
// ─────────────────────────────────────────────────────────────────────────────

function marshalToJS(val) {
  if (val === null || val === undefined) return null;
  if (val instanceof Rational) return val.toFloat();
  if (typeof val === 'number') return val;
  if (typeof val === 'string') return val;
  if (typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.map(marshalToJS);
  if (val && val.__clay) {
    const obj = {};
    for (const [k, v] of val.__data) obj[k] = marshalToJS(v);
    return obj;
  }
  return val;
}

function marshalFromJS(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return new Rational(val);
  if (typeof val === 'string') return val;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'bigint') return new Rational(val, 1n);
  if (Buffer.isBuffer(val)) return Array.from(val).map(b => new Rational(b));
  if (Array.isArray(val)) return val.map(marshalFromJS);
  if (typeof val === 'object') {
    const m = new Map();
    for (const [k, v] of Object.entries(val)) m.set(k, marshalFromJS(v));
    return { __clay: true, __data: m };
  }
  return String(val);
}

// ─────────────────────────────────────────────────────────────────────────────
// § 2. NATIVE MODULE LOADING
// ─────────────────────────────────────────────────────────────────────────────

const _loadedModules = new Map();

function loadNativeModule(name) {
  if (_loadedModules.has(name)) return _loadedModules.get(name);
  try {
    const mod = require(name);
    const wrapped = wrapModule(mod, name);
    _loadedModules.set(name, wrapped);
    return wrapped;
  } catch (e) {
    return { __ffi_error: true, message: `Cannot load module '${name}': ${e.message}` };
  }
}

function wrapModule(mod, name) {
  const wrapper = { __ffi_module: true, __name: name };
  for (const key of Object.keys(mod)) {
    if (typeof mod[key] === 'function') {
      wrapper[key] = bi(a => {
        try {
          const args = (a || []).map(marshalToJS);
          const result = mod[key](...args);
          // Handle promises (async APIs)
          if (result && typeof result.then === 'function') {
            // Sync wait (blocks event loop — explicit tradeoff for FFI)
            const { execSync } = require('child_process');
            try {
              const r = execSync(`node -e "
                const m = require('${name}');
                Promise.resolve(m.${key}(${args.map(a => JSON.stringify(a)).join(',')}))
                  .then(r => process.stdout.write(JSON.stringify(r)))
                  .catch(e => process.stdout.write(JSON.stringify({__error:e.message})));
              "`, { encoding: 'utf8', timeout: 30000 });
              return marshalFromJS(JSON.parse(r));
            } catch (e) { return marshalFromJS(null); }
          }
          return marshalFromJS(result);
        } catch (e) {
          return { __variant: true, type: 'Result', variant: 'Err', msg: `FFI error in ${name}.${key}: ${e.message}` };
        }
      });
    } else {
      wrapper[key] = marshalFromJS(mod[key]);
    }
  }
  return wrapper;
}

// ─────────────────────────────────────────────────────────────────────────────
// § 3. DYNAMIC LIBRARY LOADING (via dlopen concept)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Open a shared library (.so/.dylib/.dll).
 * This is a stub that documents the interface — actual dlopen requires
 * node-ffi-napi or similar native addon. The interface is designed so that
 * when a native binding is available, it drops in transparently.
 */
function openLibrary(libPath) {
  return {
    __ffi_library: true,
    __path: libPath,
    __loaded: false,
    __error: 'Native dlopen requires node-ffi-napi. Install via: npm install ffi-napi',
    // Attempt to use ffi-napi if available
    ...(() => {
      try {
        const ffi = require('ffi-napi');
        const lib = ffi.Library(libPath, {});
        return { __loaded: true, __lib: lib };
      } catch (e) {
        return { __loaded: false };
      }
    })()
  };
}

/**
 * Define a function signature for a loaded library.
 * E.g., Ffi.define(lib, "sqrt", "double", ["double"])
 */
function defineFunction(lib, funcName, returnType, argTypes) {
  if (!lib || !lib.__ffi_library) return null;
  try {
    const ffi = require('ffi-napi');
    const typeMap = { 'double': 'double', 'int': 'int', 'string': 'string', 'void': 'void', 'pointer': 'pointer' };
    const ret = typeMap[returnType] || 'void';
    const args = (argTypes || []).map(t => typeMap[t] || 'int');
    const funcLib = ffi.Library(lib.__path, { [funcName]: [ret, args] });
    return bi(a => {
      try {
        const jsArgs = (a || []).map(marshalToJS);
        return marshalFromJS(funcLib[funcName](...jsArgs));
      } catch (e) {
        return { __variant: true, type: 'Result', variant: 'Err', msg: e.message };
      }
    });
  } catch (e) {
    return bi(() => ({ __variant: true, type: 'Result', variant: 'Err', msg: `FFI not available: ${e.message}` }));
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § 4. FFI MODULE (registered as Ffi namespace)
// ─────────────────────────────────────────────────────────────────────────────

const FfiModule = {
  require: bi(a => loadNativeModule(String(a[0]))),
  open: bi(a => openLibrary(String(a[0]))),
  define: bi(a => defineFunction(a[0], String(a[1]), String(a[2] || 'double'), a[3] || [])),
  call: bi(a => {
    const mod = a[0];
    const funcName = String(a[1]);
    const args = a[2] || [];
    if (mod && mod[funcName] && mod[funcName].__builtin) {
      return mod[funcName].fn(Array.isArray(args) ? args : [args]);
    }
    return { __variant: true, type: 'Result', variant: 'Err', msg: `Function '${funcName}' not found in module` };
  }),
  marshal_to: bi(a => marshalToJS(a[0])),
  marshal_from: bi(a => marshalFromJS(a[0])),
  available: bi(() => {
    try { require('ffi-napi'); return true; } catch (_) { return false; }
  }),
};

module.exports = { FfiModule, marshalToJS, marshalFromJS, loadNativeModule, openLibrary };
