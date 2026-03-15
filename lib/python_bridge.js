'use strict';

/**
 * Cuneicode Python Interop Bridge — v1.2
 *
 * Enables calling Python code from Cuneicode and marshalling types
 * between the two languages. Uses child_process to spawn Python.
 *
 * Usage:
 *   mark result = Python.eval("2 ** 100")
 *   mark data = Python.call("json.dumps", [clay{x: 1}])
 *   mark numpy_result = Python.exec("import numpy as np; result = np.mean([1,2,3,4,5])")
 *
 * Registered as Python namespace.
 */

const { execSync } = require('child_process');
const { Rational } = require('./rational');
const bi = (fn) => ({ __builtin: true, fn });
const fromF = (f) => new Rational(typeof f === 'number' ? f : 0);
const makeClay = (obj) => { const m = new Map(); for (const [k,v] of Object.entries(obj)) m.set(k,v); return { __clay: true, __data: m }; };

// ── Type marshalling (Cuneicode → Python) ────────────────────────────────

function ccToPython(val) {
  if (val === null || val === undefined) return 'None';
  if (val instanceof Rational) return val.toFloat().toString();
  if (typeof val === 'number') return String(val);
  if (typeof val === 'string') return JSON.stringify(val);
  if (typeof val === 'boolean') return val ? 'True' : 'False';
  if (Array.isArray(val)) return '[' + val.map(ccToPython).join(', ') + ']';
  if (val && val.__clay) {
    const entries = [];
    for (const [k, v] of val.__data) entries.push(`${JSON.stringify(k)}: ${ccToPython(v)}`);
    return '{' + entries.join(', ') + '}';
  }
  return JSON.stringify(String(val));
}

function pythonToCC(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return new Rational(val);
  if (typeof val === 'string') return val;
  if (typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.map(pythonToCC);
  if (typeof val === 'object') {
    const m = new Map();
    for (const [k, v] of Object.entries(val)) m.set(k, pythonToCC(v));
    return { __clay: true, __data: m };
  }
  return String(val);
}

// ── Python detection ─────────────────────────────────────────────────────

let _pythonCmd = null;
function findPython() {
  if (_pythonCmd) return _pythonCmd;
  for (const cmd of ['python3', 'python']) {
    try {
      execSync(`${cmd} --version`, { encoding: 'utf8', timeout: 5000, stdio: 'pipe' });
      _pythonCmd = cmd;
      return cmd;
    } catch (_) {}
  }
  return null;
}

// ── Core execution ───────────────────────────────────────────────────────

function runPython(code, timeout = 30000) {
  const py = findPython();
  if (!py) throw new Error('Python not found. Install python3 to use Python interop.');

  const fs = require('fs');
  const path = require('path');
  const os = require('os');

  const wrapper = `import json, sys
try:
    ${code.split('\n').join('\n    ')}
except Exception as e:
    print(json.dumps({"__error": str(e)}))
    sys.exit(0)
`;

  const tmpFile = path.join(os.tmpdir(), `cune_py_${process.pid}_${Date.now()}.py`);
  try {
    fs.writeFileSync(tmpFile, wrapper, 'utf8');
    const output = execSync(`${py} "${tmpFile}"`, {
      encoding: 'utf8',
      timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
    if (!output) return null;
    try {
      const parsed = JSON.parse(output);
      if (parsed && parsed.__error) throw new Error(`Python error: ${parsed.__error}`);
      return pythonToCC(parsed);
    } catch (jsonErr) {
      return output;
    }
  } catch (e) {
    if (e.stderr) throw new Error(`Python error: ${e.stderr.trim()}`);
    throw new Error(`Python execution failed: ${e.message}`);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch (_) {}
  }
}

// ── Module ───────────────────────────────────────────────────────────────

const PythonModule = {
  // Check if Python is available
  available: bi(() => !!findPython()),
  version: bi(() => {
    const py = findPython();
    if (!py) return null;
    try { return execSync(`${py} --version`, { encoding: 'utf8', timeout: 5000 }).trim(); }
    catch (_) { return null; }
  }),

  // Evaluate a Python expression and return the result
  eval: bi(a => {
    const expr = String(a[0]);
    const code = `
result = ${expr}
print(json.dumps(result) if not isinstance(result, str) else json.dumps(result))
`;
    return runPython(code, a[1] ? Number(a[1]) : 30000);
  }),

  // Execute a block of Python code — last variable named 'result' is returned
  exec: bi(a => {
    const code = String(a[0]);
    const wrapped = `
${code}
if 'result' in dir():
    import json
    r = result
    if isinstance(r, (int, float, bool, str, list, dict, type(None))):
        print(json.dumps(r))
    else:
        print(json.dumps(str(r)))
`;
    return runPython(wrapped, a[1] ? Number(a[1]) : 30000);
  }),

  // Call a Python function with arguments
  call: bi(a => {
    const funcPath = String(a[0]); // e.g., "math.sqrt" or "json.dumps"
    const args = a[1] || [];
    const pyArgs = Array.isArray(args) ? args.map(ccToPython).join(', ') : ccToPython(args);
    const parts = funcPath.split('.');
    const moduleName = parts.length > 1 ? parts.slice(0, -1).join('.') : null;
    const importLine = moduleName ? `import ${moduleName}\n    ` : '';
    const code = `
${importLine}result = ${funcPath}(${pyArgs})
    print(json.dumps(result) if not isinstance(result, str) else json.dumps(result))
`;
    return runPython(code, a[2] ? Number(a[2]) : 30000);
  }),

  // Import a Python module and return its attributes as a clay
  import: bi(a => {
    const moduleName = String(a[0]);
    const code = `
import ${moduleName}
    attrs = {k: str(getattr(${moduleName}, k)) for k in dir(${moduleName}) if not k.startswith('_')}
    print(json.dumps(attrs))
`;
    return runPython(code);
  }),

  // Run a .py file and capture output
  run_file: bi(a => {
    const filePath = String(a[0]);
    const py = findPython();
    if (!py) return makeClay({ ok: false, error: 'Python not found' });
    try {
      const output = execSync(`${py} ${JSON.stringify(filePath)}`, {
        encoding: 'utf8', timeout: 30000, cwd: a[1] ? String(a[1]) : process.cwd(),
      }).trim();
      return makeClay({ ok: true, output });
    } catch (e) {
      return makeClay({ ok: false, error: e.stderr || e.message, output: e.stdout || '' });
    }
  }),

  // Convert Cuneicode value to Python literal string
  to_python: bi(a => ccToPython(a[0])),

  // v2.0: Explicit clay ↔ dict round-trip
  to_dict: bi(a => ccToPython(a[0])),
  from_dict: bi(a => {
    const code = `result = ${String(a[0])}`;
    return runPython(code);
  }),

  // v2.0: Run Python code with Cuneicode data injected as variables
  run_with_data: bi(a => {
    const code = String(a[0]);
    const data = a[1]; // clay object
    let preamble = '';
    if (data && data.__clay) {
      for (const [k, v] of data.__data) {
        preamble += `${k} = ${ccToPython(v)}\n`;
      }
    }
    return runPython(preamble + code);
  }),

  // v2.0: Install a pip package
  pip_install: bi(a => {
    const pkg = String(a[0]);
    const py = findPython();
    if (!py) return makeClay({ ok: false, error: 'Python not found' });
    try {
      execSync(`${py} -m pip install ${pkg}`, { encoding: 'utf8', timeout: 120000, stdio: 'pipe' });
      return makeClay({ ok: true, package: pkg });
    } catch (e) {
      return makeClay({ ok: false, error: (e.stderr || e.message).slice(0, 200) });
    }
  }),

  // v2.0: List installed packages
  pip_list: bi(() => {
    const py = findPython();
    if (!py) return [];
    try {
      const out = execSync(`${py} -m pip list --format=json`, { encoding: 'utf8', timeout: 10000, stdio: 'pipe' });
      return JSON.parse(out).map(p => makeClay({ name: p.name, version: p.version }));
    } catch (_) { return []; }
  }),
};

module.exports = { PythonModule, ccToPython, pythonToCC, findPython, runPython };
