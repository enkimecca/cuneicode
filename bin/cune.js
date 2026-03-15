#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { run, lex, Parser, Evaluator, ShatterSignal, SACRED, SEPHIROTH, Env } = require('../lib');

const VERSION = '1.2.0';

// ── fmt / lsp / typecheck routing ──
if (flags.includes('--fmt')) {
  require('./cunefmt.js');
  process.exit(0);
}
if (flags.includes('--lsp')) {
  require('./cune-lsp.js');
  return;
}
if (flags.includes('--typecheck') || flags.includes('--tc')) {
  const { lex, Parser, run } = require('../lib');
  const { typecheck, inferTypes } = require('../lib/typechecker');
  const noColor = flags.includes('--no-color');
  const showTypes = flags.includes('--types');

  if (files.length === 0) {
    console.error('Usage: cune --typecheck <file.cune>');
    process.exit(1);
  }
  let anyErrors = false;
  for (const filePath of files.map(f => path.resolve(f))) {
    if (!fs.existsSync(filePath)) {
      console.error(`File not found: ${filePath}`);
      process.exit(1);
    }
    const source = fs.readFileSync(filePath, 'utf8');
    const tokens = lex(source);
    const parser = new Parser(tokens);
    let ast;
    try {
      ast = parser.parse();
    } catch (e) {
      console.error(`${C.red}Parse error:${C.reset} ${e.message}`);
      process.exit(1);
    }

    const errors = typecheck(ast);
    const errs = errors.filter(e => e.severity === 'error');
    const warns = errors.filter(e => e.severity !== 'error');

    if (errs.length === 0 && warns.length === 0) {
      console.log(`${C.green}✓${C.reset} ${path.basename(filePath)} — no type errors`);
    } else {
      for (const e of [...errs, ...warns]) {
        const sev = e.severity === 'error'
          ? `${C.red}error${C.reset}`
          : `${C.clay}warning${C.reset}`;
        console.log(`${path.basename(filePath)}:${e.line}:${e.col}: ${sev}: ${e.message}`);
      }
      if (errs.length > 0) anyErrors = true;
    }

    if (showTypes) {
      const types = inferTypes(ast);
      if (types.size > 0) {
        console.log(`\n${C.dim}Inferred types:${C.reset}`);
        for (const [name, t] of types) {
          console.log(`  ${C.teal}${name}${C.reset} : ${t}`);
        }
      }
    }
  }
  process.exit(anyErrors ? 1 : 0);
}

// v1.2: `cune check` — combined typecheck + format check
if (flags.includes('--check') || args[0] === 'check') {
  const { lex, Parser } = require('../lib');
  const { typecheck } = require('../lib/typechecker');
  const { format } = require('./cunefmt.js');
  const checkFiles = args[0] === 'check' ? args.slice(1).filter(a => !a.startsWith('-')) : files;

  if (checkFiles.length === 0) {
    console.error('Usage: cune check <file.cune>');
    process.exit(1);
  }

  let anyIssues = false;
  for (const filePath of checkFiles.map(f => path.resolve(f))) {
    if (!fs.existsSync(filePath)) {
      console.error(`File not found: ${filePath}`);
      process.exit(1);
    }
    const source = fs.readFileSync(filePath, 'utf8');
    const baseName = path.basename(filePath);

    // Type check
    const tokens = lex(source);
    let ast;
    try {
      ast = new (require('../lib').Parser)(tokens).parse();
    } catch (e) {
      console.error(`\x1b[31mParse error:\x1b[0m ${e.message}`);
      anyIssues = true;
      continue;
    }
    const errors = typecheck(ast);
    const errs = errors.filter(e => e.severity === 'error');
    const warns = errors.filter(e => e.severity !== 'error');

    for (const e of [...errs, ...warns]) {
      const sev = e.severity === 'error' ? '\x1b[31merror\x1b[0m' : '\x1b[33mwarning\x1b[0m';
      console.log(`${baseName}:${e.line}:${e.col}: ${sev}: ${e.message}`);
    }
    if (errs.length > 0) anyIssues = true;

    // Format check
    const formatted = format(source);
    if (source !== formatted) {
      console.log(`${baseName}: \x1b[33mformat\x1b[0m: file needs formatting (run cune --fmt --write)`);
      anyIssues = true;
    }

    if (errs.length === 0 && warns.length === 0 && source === formatted) {
      console.log(`\x1b[32m✓\x1b[0m ${baseName} — all checks passed`);
    }
  }
  process.exit(anyIssues ? 1 : 0);
}

// ── v1.2: Package manager commands ──
const pkgCmds = ['init', 'add', 'remove', 'install', 'publish', 'verify', 'tree', 'run', 'dedup'];
const firstArg = process.argv[2];
if (pkgCmds.includes(firstArg)) {
  const pkg = require('../lib/package');
  const dir = process.cwd();
  let result;
  switch (firstArg) {
    case 'init':    result = pkg.cmdInit(dir); break;
    case 'add':     result = pkg.cmdAdd(dir, process.argv[3] || ''); break;
    case 'remove':  result = pkg.cmdRemove(dir, process.argv[3] || ''); break;
    case 'install': result = pkg.cmdInstall(dir); break;
    case 'publish': result = pkg.cmdPublish(dir); break;
    case 'verify':  result = pkg.cmdVerify(dir); break;
    case 'dedup':   result = pkg.dedupLockfile(require('path').join(dir, 'cune.lock')); break;
    case 'run': {
      result = pkg.cmdRun(dir, process.argv[3] || '');
      if (result.execute) {
        // Execute as a cune file
        const source = require('fs').readFileSync(result.execute, 'utf8');
        const { run: runCune } = require('../lib');
        try {
          runCune(source, { maxSteps: 1000000, onInscribe: l => console.log(l), fileResolver: require('./cune.js').makeFileResolver ? undefined : undefined });
        } catch (e) { console.error(e.message); process.exit(1); }
        process.exit(0);
      }
      break;
    }
    case 'tree': {
      const tomlPath = path.join(dir, 'cune.toml');
      if (!fs.existsSync(tomlPath)) { result = { ok: false, msg: 'No cune.toml found.' }; break; }
      const manifest = pkg.parseManifest(fs.readFileSync(tomlPath, 'utf8'));
      const resolved = pkg.resolveDependencies(manifest, dir);
      const workspace = pkg.discoverWorkspace(dir);
      let msg = `${manifest.tablet?.name || 'project'}@${manifest.tablet?.version || '0.0.0'}\n`;
      for (const [name, info] of Object.entries(resolved)) {
        const status = info.resolved ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m';
        msg += `├── ${status} ${name}@${info.version}${info.path ? ' → ' + path.relative(dir, info.path) : ''}\n`;
      }
      if (workspace.isWorkspace) {
        msg += `\nWorkspace members (${workspace.members.length}):\n`;
        for (const m of workspace.members) msg += `├── ${m.name}@${m.version} (${path.relative(dir, m.path)})\n`;
      }
      result = { ok: true, msg: msg.trimEnd() };
      break;
    }
  }
  if (result) {
    console.log(result.ok ? `\x1b[32m✓\x1b[0m ${result.msg}` : `\x1b[31m✗\x1b[0m ${result.msg}`);
    process.exit(result.ok ? 0 : 1);
  }
  process.exit(0);
}

// ── v1.2: Doc generation command ──
if (firstArg === 'doc') {
  const { extractDocs, generateMarkdown, generateJSON } = require('../lib/docs');
  const docArgs = process.argv.slice(3);
  const docFlags = docArgs.filter(a => a.startsWith('-'));
  const docFiles = docArgs.filter(a => !a.startsWith('-'));

  if (docFiles.length === 0) {
    console.error('Usage: cune doc [--write|--json] <file.cune>');
    process.exit(1);
  }

  for (const f of docFiles) {
    const filePath = require('path').resolve(f);
    if (!require('fs').existsSync(filePath)) {
      console.error(`File not found: ${filePath}`);
      process.exit(1);
    }
    const source = require('fs').readFileSync(filePath, 'utf8');
    const docs = extractDocs(source);

    if (docFlags.includes('--json')) {
      console.log(generateJSON(docs));
    } else if (docFlags.includes('--write')) {
      const outPath = filePath.replace(/\.cune$/, '.md');
      require('fs').writeFileSync(outPath, generateMarkdown(docs, f), 'utf8');
      console.log(`\x1b[32m✓\x1b[0m Wrote ${require('path').basename(outPath)} (${docs.length} items documented)`);
    } else {
      console.log(generateMarkdown(docs, f));
    }
  }
  process.exit(0);
}

// v1.2: Doctest runner — execute @example blocks
if (firstArg === 'doctest') {
  const { cmdDoctest } = require('../lib/package');
  const docFiles = process.argv.slice(3).filter(a => !a.startsWith('-'));
  if (docFiles.length === 0) { console.error('Usage: cune doctest <file.cune>'); process.exit(1); }
  let anyFail = false;
  for (const f of docFiles) {
    const result = cmdDoctest(require('path').resolve(f));
    console.log(result.msg);
    if (!result.ok) anyFail = true;
  }
  process.exit(anyFail ? 1 : 0);
}

// v1.2: Debugger
if (firstArg === 'debug') {
  const debugFiles = process.argv.slice(3).filter(a => !a.startsWith('-'));
  if (debugFiles.length === 0) { console.error('Usage: cune debug <file.cune>'); process.exit(1); }
  const filePath = require('path').resolve(debugFiles[0]);
  if (!require('fs').existsSync(filePath)) { console.error(`File not found: ${filePath}`); process.exit(1); }
  const source = require('fs').readFileSync(filePath, 'utf8');
  const { Debugger } = require('../lib/debugger');
  const dbg = new Debugger(source, debugFiles[0]);
  dbg.run().catch(e => { console.error(e.message); process.exit(1); });
  // Don't fall through — debugger is async
  return;
}

// v1.2: WASM compiler
if (firstArg === 'wasm') {
  const wasmArgs = process.argv.slice(3);
  const wasmFlags = wasmArgs.filter(a => a.startsWith('-'));
  const wasmFiles = wasmArgs.filter(a => !a.startsWith('-'));
  if (wasmFiles.length === 0) { console.error('Usage: cune wasm [--write] <file.cune>'); process.exit(1); }
  const filePath = require('path').resolve(wasmFiles[0]);
  if (!require('fs').existsSync(filePath)) { console.error(`File not found: ${filePath}`); process.exit(1); }
  const source = require('fs').readFileSync(filePath, 'utf8');
  const { compileToWASM } = require('../lib/wasm');
  const { wat, errors } = compileToWASM(source);
  if (errors.length > 0) {
    console.error(`WASM warnings: ${errors.join(', ')}`);
  }
  if (wasmFlags.includes('--write')) {
    const outPath = filePath.replace(/\.cune$/, '.wat');
    require('fs').writeFileSync(outPath, wat, 'utf8');
    console.log(`\x1b[32m✓\x1b[0m Wrote ${require('path').basename(outPath)}`);
  } else {
    process.stdout.write(wat);
  }
  process.exit(0);
}

// v1.2: LLVM IR compiler
if (firstArg === 'llvm') {
  const llvmArgs = process.argv.slice(3);
  const llvmFlags = llvmArgs.filter(a => a.startsWith('-'));
  const llvmFiles = llvmArgs.filter(a => !a.startsWith('-'));
  if (llvmFiles.length === 0) { console.error('Usage: cune llvm [--write] <file.cune>'); process.exit(1); }
  const filePath = require('path').resolve(llvmFiles[0]);
  if (!require('fs').existsSync(filePath)) { console.error(`File not found: ${filePath}`); process.exit(1); }
  const source = require('fs').readFileSync(filePath, 'utf8');
  const { compileToLLVM } = require('../lib/llvm');
  const { ir, errors } = compileToLLVM(source);
  if (errors.length > 0) console.error(`LLVM warnings: ${errors.join(', ')}`);
  if (llvmFlags.includes('--write')) {
    const outPath = filePath.replace(/\.cune$/, '.ll');
    require('fs').writeFileSync(outPath, ir, 'utf8');
    console.log(`\x1b[32m✓\x1b[0m Wrote ${require('path').basename(outPath)}`);
  } else {
    process.stdout.write(ir);
  }
  process.exit(0);
}

// v1.2: Registry server
if (firstArg === 'registry') {
  const port = parseInt(process.argv[3]) || 4873;
  const { startRegistry } = require('../lib/registry');
  startRegistry(port);
  // Server stays running — don't fall through
  return;
}

// v1.2: Benchmark suite
if (firstArg === 'bench') {
  const { runBenchmarks } = require('../lib/benchmark');
  const compare = process.argv.includes('--compare');
  runBenchmarks(compare);
  process.exit(0);
}

// v2.0: Linter
if (firstArg === 'lint') {
  const filePath = process.argv[3];
  if (!filePath) { console.error('Usage: cune lint <file.cune>'); process.exit(1); }
  const { lint, report: lintReport } = require('../lib/linter');
  const source = require('fs').readFileSync(require('path').resolve(filePath), 'utf8');
  console.log(`𒀭 Linting ${filePath}...`);
  const errors = lintReport(lint(source));
  process.exit(errors > 0 ? 1 : 0);
}

// v2.0: Project init
if (firstArg === 'init') {
  const name = process.argv[3] || 'my-cuneicode-project';
  const fs = require('fs');
  const dir = require('path').resolve(name);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(require('path').join(dir, 'cune.json'), JSON.stringify({
    name, version: '0.1.0', main: 'main.cune', dependencies: {},
    build: { optimize: true, jit: true },
  }, null, 2));
  fs.writeFileSync(require('path').join(dir, 'main.cune'), `--- ${name}\ninscribe "Hello from ${name}!"\n`);
  console.log(`𒀭 Created project: ${name}/`);
  console.log(`  cune.json + main.cune`);
  console.log(`  Run: cd ${name} && cune main.cune`);
  process.exit(0);
}

// v1.2: Verification API server
if (firstArg === 'api') {
  const port = parseInt(process.argv[3]) || 3001;
  const { startServer } = require('../api/server');
  startServer(port);
  return;
}

// v1.2: Enhanced test runner
if (firstArg === 'test') {
  const args = process.argv.slice(3);
  process.argv = ['node', 'test_runner.js', ...args]; // pass through flags
  require('../lib/test_runner');
  // test_runner handles its own exit
  return;
}

// v1.2: Fuzzer
if (firstArg === 'fuzz') {
  const { fuzz, report } = require('../lib/fuzzer');
  const iterations = parseInt(process.argv[3]) || 1000;
  const seed = process.argv.includes('--seed') ? parseInt(process.argv[process.argv.indexOf('--seed') + 1]) : null;
  console.log(`Fuzzing with ${iterations} iterations${seed !== null ? ` (seed: ${seed})` : ''}...`);
  const results = fuzz(iterations, seed);
  report(results);
  process.exit(results.lexerCrashes.length + results.parserCrashes.length + results.evaluatorCrashes.length > 0 ? 1 : 0);
}

// v1.2: Profiler
if (firstArg === 'profile') {
  const profileFiles = process.argv.slice(3).filter(a => !a.startsWith('-'));
  if (profileFiles.length === 0) { console.error('Usage: cune profile <file.cune>'); process.exit(1); }
  const { Profiler } = require('../lib/profiler');
  const profiler = new Profiler();
  const filePath = require('path').resolve(profileFiles[0]);
  const source = require('fs').readFileSync(filePath, 'utf8');
  const { Evaluator, Env, lex: lexFn, Parser: PFn, SACRED: S, DINGIR: D } = require('../lib');
  const ev = new Evaluator({ maxSteps: 5000000, debugHook: profiler.createHook(), onInscribe: l => console.log(l) });
  const global = new Env();
  global.define('Sacred', S, true); global.define('Dingir', D, true);
  ev.registerBuiltins(global);
  try { const { registerStdlib } = require('../lib/stdlib'); registerStdlib(global); } catch(_) {}
  const tokens = lexFn(source);
  const ast = new PFn(tokens).parse();
  ev.output = []; ev.steps = 0;
  try { for (const stmt of ast.body) ev.exec(stmt, global); } catch(e) { console.error(e.message); }
  profiler.report();
  if (process.argv.includes('--flamegraph')) {
    const outPath = filePath.replace(/\.cune$/, '.collapsed');
    require('fs').writeFileSync(outPath, profiler.flameGraph(), 'utf8');
    console.log(`Flame graph: ${require('path').basename(outPath)}`);
  }
  process.exit(0);
}

// v1.2: Property-based testing
if (firstArg === 'proptest') {
  const { registerCoreProperties, checkAll } = require('../lib/proptest');
  registerCoreProperties();
  const iterations = parseInt(process.argv[3]) || 100;
  const result = checkAll(iterations);
  process.exit(result.failed > 0 ? 1 : 0);
}

const C = {
  reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[2m',
  clay:  '\x1b[33m', gold:  '\x1b[93m', teal: '\x1b[36m',
  green: '\x1b[32m', red:   '\x1b[31m', dust: '\x1b[90m',
  blue:  '\x1b[34m', mag:   '\x1b[35m',
};

const args = process.argv.slice(2);
const flags = args.filter(a => a.startsWith('-'));
const files = args.filter(a => !a.startsWith('-'));

if (flags.includes('--version') || flags.includes('-v')) {
  console.log(`cuneicode ${VERSION}`);
  process.exit(0);
}

if (flags.includes('--help') || flags.includes('-h')) {
  console.log(`
${C.clay}𒀭 Cuneicode${C.reset} v1.2.0 — Write Once, Inscribe Forever

${C.bold}USAGE${C.reset}
  cune <file.cune>          Run a .cune file
  cune                      Start interactive REPL
  cune --ast <file>         Print AST (debug)
  cune --tokens <file>      Print token stream
  cune --test <file>        Run trial blocks and report results
  cune --typecheck <file>    Static type check (Hindley-Milner inference)
  cune --typecheck --types  Also print inferred types for all bindings
  cune --fmt --write <file> Format file in place
  cune --fmt --check <file> Exit 1 if file is not formatted
  cune check <file>         Run typecheck + format check (CI-friendly)
  cune init                 Scaffold a new project (cune.toml + tablets/)
  cune add <pkg>[@ver]      Add a dependency to cune.toml
  cune install              Install dependencies from cune.lock
  cune remove <pkg>         Remove a dependency
  cune doc <file.cune>      Generate documentation from --- comments
  cune doc --write <file>   Write docs to <file>.md
  cune --lsp                Start Language Server (stdio)

${C.bold}OPTIONS${C.reset}
  -h, --help             Show this help
  -v, --version          Show version
  --ast                  Print AST instead of running
  --tokens               Print token stream
  --test                 Run in test mode (report trial results)
  --fmt                  Format source file
  --lsp                  Start LSP server for editor integration
  --max-steps <n>        Execution step limit (default: 200000)
  --stats                Show execution statistics
  --warn-legacy          Warn on deprecated |x| lambda syntax
  --warn-overflow        Warn when SmallInt promotes to Rational (performance cliff)
  --jit-report           Show which chisels were JIT-compiled vs tree-walker fallback

${C.bold}v1.2 FEATURES${C.reset}
  async chisel f() { ... }  Async functions (cooperative coroutines)
  spawn f()                 Launch coroutine on event loop
  await expr                Suspend until coroutine completes
  channel(cap)              Go-style buffered/unbuffered channels
  ch <~ value               Send to channel
  <~ ch                     Receive from channel
  select { face ... }       Multiplex channel operations
  --- doc comment           Documentation comments (@param, @returns, @example)
  cune init / add / install Package management (cune.toml + cune.lock)
  cune doc                  Auto-generate docs from source
  cune check                Combined typecheck + format check

${C.bold}v1.1 FEATURES${C.reset}
  scribe(x) => x * 2     Lambda (replaces |x| x*2 — still supported)
  Sacred.ROOT2            Exact √2 via Algebraic Q(√2) field
  Sacred.PI               40-decimal-place BigInt convergent
  Sacred.PHI              Fibonacci F(47)/F(46) rational
  Anu / Enlil / Enki …    Sumerian divine error tiers (replaces Sephiroth)
  cunefmt                 Official code formatter
  cune-lsp                LSP server (completion, hover, diagnostics)
  STDLIB.md               Full standard library reference
`);
  process.exit(0);
}

function makeFileResolver(basePath) {
  const { makePackageResolver } = require('../lib/package');
  const basicResolver = function resolve(name) {
    const candidates = [
      path.resolve(basePath, name + '.cune'),
      path.resolve(basePath, name.toLowerCase() + '.cune'),
      path.resolve(basePath, name),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
    }
    return null;
  };
  // v1.2: Wrap with package resolver — checks cune.lock and cune_modules/ first
  return makePackageResolver(basePath, basicResolver);
}

// ── Run File ──
if (files.length > 0) {
  const filePath = path.resolve(files[0]);
  if (!fs.existsSync(filePath)) {
    console.error(`${C.red}Shatter:${C.reset} File not found: ${filePath}`);
    process.exit(1);
  }

  const source = fs.readFileSync(filePath, 'utf8');
  const baseDir = path.dirname(filePath);

  if (flags.includes('--tokens')) {
    const tokens = lex(source);
    tokens.forEach((t, i) => {
      console.log(`${C.dust}${String(i).padStart(4)}${C.reset}  ${C.clay}${t.t.padEnd(12)}${C.reset} ${JSON.stringify(t.v)}`);
    });
    process.exit(0);
  }

  if (flags.includes('--ast')) {
    const tokens = lex(source);
    const parser = new Parser(tokens);
    const ast = parser.parse();
    console.log(JSON.stringify(ast, null, 2));
    process.exit(0);
  }

  const maxSteps = flags.includes('--max-steps')
    ? parseInt(args[args.indexOf('--max-steps') + 1]) || 200000
    : 200000;

  try {
    const result = run(source, {
      maxSteps,
      onInscribe: (line) => console.log(line),
      fileResolver: makeFileResolver(baseDir),
      warnOverflow: flags.includes('--warn-overflow'),
      jitReport: flags.includes('--jit-report'),
      allowFfi: flags.includes('--allow-ffi'),
      onRead: (prompt) => {
        if (prompt) process.stdout.write(prompt);
        const buf = Buffer.alloc(1024);
        const n = fs.readSync(0, buf, 0, 1024);
        return buf.toString('utf8', 0, n).trim();
      }
    });

    if (flags.includes('--stats')) {
      console.error(`${C.dust}-- ${result.steps} ops in ${result.time}ms${C.reset}`);
    }

    // v1.2: JIT compilation report
    if (flags.includes('--jit-report') && (result.jitCompiled || result.jitBailed)) {
      console.error(`\n${C.bold}JIT Compilation Report:${C.reset}`);
      if (result.jitCompiled && result.jitCompiled.length > 0) {
        console.error(`  ${C.green}Compiled (${result.jitCompiled.length}):${C.reset} ${result.jitCompiled.join(', ')}`);
      }
      if (result.jitBailed && result.jitBailed.length > 0) {
        console.error(`  ${C.clay}Tree-walker fallback (${result.jitBailed.length}):${C.reset} ${result.jitBailed.join(', ')}`);
      }
      if ((!result.jitCompiled || result.jitCompiled.length === 0) && (!result.jitBailed || result.jitBailed.length === 0)) {
        console.error(`  ${C.dust}No chisel declarations found.${C.reset}`);
      }
    }

    // v1.0: Test mode — report trial results
    if (flags.includes('--test') && result.trials && result.trials.length > 0) {
      const passed = result.trials.filter(t => t.passed).length;
      const failed = result.trials.filter(t => !t.passed).length;
      console.log();
      console.log(`${C.bold}════════════════════════════════════════${C.reset}`);
      console.log(`${C.bold}Trials:${C.reset} ${C.green}${passed} passed${C.reset}, ${failed > 0 ? C.red : C.dust}${failed} failed${C.reset} / ${result.trials.length} total`);
      console.log(`${C.bold}════════════════════════════════════════${C.reset}`);
      process.exit(failed > 0 ? 1 : 0);
    }
  } catch (e) {
    if (e instanceof ShatterSignal) {
      const tier = e.sephirah ? `[${e.sephirah}] ` : '';
      console.error(`${C.red}Shatter: ${tier}${C.reset}${e.value}`);
    } else {
      console.error(`${C.red}Shatter:${C.reset} ${e.message}`);
    }
    process.exit(1);
  }
  process.exit(0);
}

// ── Interactive REPL ──
console.log(`${C.clay}𒀭 Cuneicode REPL v${VERSION}${C.reset}`);
console.log(`${C.dust}Type .help for commands, .exit to quit. Tab to complete.${C.reset}`);
console.log();

// v1.2: Tab completion
const REPL_KEYWORDS = [
  'mark','seal','frozen','chisel','give','inscribe','when','else','cycle','whilst',
  'carve','face','attempt','shatter','break','skip','from','to','in','and','or','not',
  'summon','engrave','oath','swear','form','trial','defer','yield','async','await','spawn','select',
  'scribe','none','true','false','clay','self','Sacred','Quantum','Dingir',
];
const REPL_BUILTINS = [
  'push','pop','length','map','filter','reduce','find','sort','reverse','slice','join','range',
  'keys','values','entries','has','merge','type','type_of','str','abs','floor','ceil','round',
  'clamp','gcd','lcm','sqrt','sin','cos','tan','log','random','contains','split','trim',
  'replace','starts_with','ends_with','to_upper','to_lower','channel','close','waitgroup',
  'unwrap','unwrap_or','map_ok','map_err','and_then','or_else','is_ok','is_err',
  'inscribe','assert','assert_eq',
];
const REPL_NAMESPACES = [
  'Fs','Net','Json','Re','Time','Os','Path','Process','Crypto','MathExt',
  'CryptoVerify','DataSci','Web','Auto','Embed','Sys','Ffi',
  'Decimal','Temporal','Capability','Async',
];
const NS_METHODS = {
  Fs: ['read','write','append','exists','remove','mkdir','readdir','stat','copy','rename','temp_dir'],
  Net: ['get','post'],
  Json: ['parse','stringify','pretty'],
  Re: ['match','match_all','test','replace','split','capture'],
  Time: ['now','now_secs','format','parse','elapsed','year','month','day','hour','minute','second'],
  Os: ['platform','arch','cpus','hostname','homedir','tmpdir','totalmem','freemem','uptime','env'],
  Path: ['join','resolve','dirname','basename','extname','is_absolute','normalize','relative','parse','sep'],
  Process: ['exec','argv','cwd','pid','exit','env_get','env_set'],
  Crypto: ['sha256','sha512','md5','hmac','random_bytes','uuid','random_int'],
  MathExt: ['gamma','erf','factorial','choose','fibonacci','gcd_multi','lcm_multi','lerp','deg_to_rad','rad_to_deg'],
  CryptoVerify: ['modpow','modinv','gcd','is_prime','next_prime','ec_add','ec_mul','ec_on_curve','hash_chain','verify_chain','shamir_split','shamir_reconstruct','commit','verify_commit','schnorr_prove','schnorr_verify','secp256k1','p256','ed25519'],
  DataSci: ['dataframe','from_csv','shape','col','row','head','tail','select','sort_by','add_col','describe','to_csv','to_json','tensor','tensor_add','tensor_mul','tensor_transpose','tensor_dot','zeros','ones','identity_matrix','mean','median','std','variance','correlation','linreg','percentile','histogram','normalize'],
  Web: ['create','get','post','put','delete','static','listen','render','render_file','html','json','redirect','status'],
  Auto: ['glob','tasks','define','run_task','list_tasks','watch','stop_watch','sh','pipe','env','set_env'],
  Embed: ['sandbox','eval','eval_expr','inject'],
  Sys: ['buffer','buffer_from','from_hex','from_base64','to_hex','to_base64','to_bytes','to_utf8','buf_length','buf_slice','read_u8','read_u16le','read_u32le','read_f64le','seek','pack','unpack','pack_size','band','bor','bxor','bnot','shl','shr','popcount','clz32','rotl32','rotr32','is_little_endian'],
  Sacred: ['PI','TAU','E','PHI','ROOT2','ROOT3','LN2','LN10'],
  Decimal: ['new','zero','one','from_cents','add','sub','mul','div','round','to_currency','to_float','eq','lt','gt','abs','is_zero','scale','compound','pmt','npv','irr','amortize'],
  Temporal: ['now','instant','parse','epoch','days','hours','minutes','seconds','add','sub','diff','format','to_iso','to_epoch','year','month','day','hour','minute','day_of_week','range','contains','overlaps','duration','to_days','to_hours','to_minutes'],
  Capability: ['sandbox','readonly','standard','full','none','grant','revoke','has','check','denied','audit_log','granted'],
  Async: ['http_get','http_post','http_request','read_file','write_file','sleep_ms','serve'],
};

function replCompleter(line) {
  // Handle namespace.method completion
  const nsDot = line.match(/([\w]+)\.(\w*)$/);
  if (nsDot) {
    const [, ns, partial] = nsDot;
    const methods = NS_METHODS[ns] || [];
    const hits = methods.filter(m => m.startsWith(partial)).map(m => line.slice(0, line.length - partial.length) + m);
    return [hits.length ? hits : [], line];
  }
  // Handle word completion
  const partial = line.match(/(\w+)$/);
  if (!partial) return [[], line];
  const word = partial[1];
  const userVars = Object.keys(globalEnv.vars).filter(k => !k.startsWith('__'));
  const all = [...REPL_KEYWORDS, ...REPL_BUILTINS, ...REPL_NAMESPACES, ...userVars];
  const hits = all.filter(c => c.startsWith(word)).map(c => line.slice(0, line.length - word.length) + c);
  return [hits.length ? hits : [], line];
}

const rl = readline.createInterface({
  input: process.stdin, output: process.stdout,
  prompt: `${C.clay}𒀭${C.reset} `, historySize: 200,
  completer: replCompleter,
});

const globalEnv = new Env();
globalEnv.define('Sacred', SACRED, true);
globalEnv.define('Sephiroth', SEPHIROTH, true);
const persistentEval = new Evaluator({ maxSteps: 200000, fileResolver: makeFileResolver(process.cwd()) });
persistentEval.registerBuiltins(globalEnv);

let multiLine = '', braceDepth = 0;
rl.prompt();

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (trimmed === '.exit' || trimmed === '.quit') { console.log(`${C.dust}-- Tablet sealed.${C.reset}`); process.exit(0); }
  if (trimmed === '.help') {
    console.log(`${C.clay}Commands:${C.reset}`);
    console.log(`  .exit     Exit REPL`);
    console.log(`  .clear    Clear all user-defined variables`);
    console.log(`  .env      Show all user-defined variables`);
    console.log(`  .type X   Show the type of expression X`);
    console.log(`  .doc NS   Show methods available in namespace NS`);
    console.log(`  .time X   Measure execution time of expression X`);
    console.log(`  .errors   Show error catalog with fix suggestions`);
    console.log(`  .stats    Show interpreter statistics`);
    console.log(`  .ns       List all namespaces`);
    console.log(`  .help X   Show help for builtin X`);
    console.log(`  .search Q Search builtins by keyword`);
    rl.prompt(); return;
  }
  if (trimmed.startsWith('.help ')) {
    const name = trimmed.slice(6).trim();
    try {
      const { getHelp } = require('../lib/help');
      const h = getHelp(name);
      if (h) {
        console.log(`  ${C.teal}${h.sig}${C.reset}`);
        console.log(`  ${C.dust}${h.desc}${C.reset}`);
      } else {
        console.log(`${C.dust}No help for '${name}'. Try .search ${name}${C.reset}`);
      }
    } catch (_) { console.log(`${C.dust}Help system not available.${C.reset}`); }
    rl.prompt(); return;
  }
  if (trimmed.startsWith('.search ')) {
    const query = trimmed.slice(8).trim();
    try {
      const { searchHelp } = require('../lib/help');
      const results = searchHelp(query);
      if (results.length === 0) { console.log(`${C.dust}No results for '${query}'.${C.reset}`); }
      else {
        results.slice(0, 10).forEach(r => {
          console.log(`  ${C.teal}${r.name}${C.reset} — ${C.dust}${r.desc.slice(0, 60)}${C.reset}`);
        });
        if (results.length > 10) console.log(`  ${C.dust}...and ${results.length - 10} more${C.reset}`);
      }
    } catch (_) { console.log(`${C.dust}Help system not available.${C.reset}`); }
    rl.prompt(); return;
  }
  if (trimmed.startsWith('.type ')) {
    const expr = trimmed.slice(6).trim();
    try {
      const tokens = lex(expr);
      const ast = new Parser(tokens).parse();
      persistentEval.output = []; persistentEval.steps = 0;
      const val = ast.body.length > 0 ? persistentEval.eval(ast.body[0].value || ast.body[0], globalEnv) : null;
      const { Rational } = require('../lib/rational');
      const { Decimal } = require('../lib/decimal');
      let t = 'none';
      if (val instanceof Rational) t = val.d === 1n ? 'num (integer)' : 'num (rational ' + val.toString() + ')';
      else if (val instanceof Decimal) t = 'Decimal (scale=' + val.scale + ')';
      else if (typeof val === 'string') t = 'str (len=' + val.length + ')';
      else if (typeof val === 'boolean') t = 'bool';
      else if (Array.isArray(val)) t = 'reed (len=' + val.length + ')';
      else if (val && val.__clay) t = 'clay (keys=' + [...val.__data.keys()].join(',') + ')';
      else if (val && val.__channel) t = 'channel (cap=' + val.capacity + ')';
      else if (val && val.__builtin) t = 'builtin function';
      else if (typeof val === 'function') t = 'function';
      else if (val && val.__instant) t = 'Instant';
      else if (val && val.__period) t = 'Period';
      else if (val && val.__capability) t = 'Capability';
      else if (val === null) t = 'none';
      console.log(`${C.teal}${t}${C.reset}`);
    } catch (e) { console.log(`${C.red}${e.message}${C.reset}`); }
    rl.prompt(); return;
  }
  if (trimmed.startsWith('.doc ')) {
    const ns = trimmed.slice(5).trim();
    const methods = NS_METHODS[ns];
    if (methods) {
      console.log(`${C.clay}${ns}${C.reset} methods:`);
      methods.forEach(m => console.log(`  ${C.teal}${ns}.${m}${C.reset}`));
    } else {
      const allNs = [...Object.keys(NS_METHODS), 'Decimal', 'Temporal', 'Capability', 'Async'].sort();
      console.log(`${C.dust}Unknown namespace '${ns}'. Available: ${allNs.join(', ')}${C.reset}`);
    }
    rl.prompt(); return;
  }
  if (trimmed.startsWith('.time ')) {
    const expr = trimmed.slice(6).trim();
    try {
      const start = process.hrtime.bigint();
      const tokens = lex(expr);
      const ast = new Parser(tokens).parse();
      persistentEval.output = []; persistentEval.steps = 0;
      for (const stmt of ast.body) persistentEval.exec(stmt, globalEnv);
      const elapsed = Number(process.hrtime.bigint() - start) / 1e6;
      persistentEval.output.forEach(line => console.log(`${C.green}${line}${C.reset}`));
      console.log(`${C.dust}-- ${elapsed.toFixed(2)}ms, ${persistentEval.steps} steps${C.reset}`);
    } catch (e) { console.log(`${C.red}${e.message}${C.reset}`); }
    rl.prompt(); return;
  }
  if (trimmed === '.errors') {
    const errors = [
      ['Unexpected token: NL', 'Missing closing brace } or parenthesis )', 'Check that all { } ( ) are balanced'],
      ['Undefined: X', 'Variable X not defined in current scope', 'Use mark/seal to declare, or check spelling'],
      ['Not callable', 'Trying to call something that is not a function', 'Ensure the value is a chisel or builtin'],
      ['Division by void', 'Dividing by zero', 'Add a check: when denominator != 0 { ... }'],
      ['Stack overflow', 'Infinite recursion detected', 'Add a base case to your recursive chisel'],
      ['Step limit reached', 'Execution took too many steps', 'Reduce loop iterations or simplify'],
      ['Shatter (uncaught)', 'An error was thrown but not caught', 'Wrap in attempt { ... } shatter e { ... }'],
      ['Cannot send to non-channel', 'Using <~ on a non-channel value', 'Create channel first: mark ch = channel(N)'],
      ['Refinement violated', 'Value does not satisfy where constraint', 'Check the constraint or use a valid value'],
      ['Permission denied', 'Capability not granted for this operation', 'Add capability to sandbox: Capability.sandbox([...])'],
    ];
    console.log(`${C.clay}Error catalog:${C.reset}`);
    errors.forEach(([err, cause, fix]) => {
      console.log(`  ${C.red}${err}${C.reset}`);
      console.log(`    Cause: ${C.dust}${cause}${C.reset}`);
      console.log(`    Fix:   ${C.teal}${fix}${C.reset}`);
    });
    rl.prompt(); return;
  }
  if (trimmed === '.stats') {
    const { getJITStats } = require('../lib/jit');
    const stats = getJITStats();
    console.log(`${C.clay}Stats:${C.reset} ${stats.compilations} JIT compilations, ${stats.cacheHits} cache hits`);
    rl.prompt(); return;
  }
  if (trimmed === '.ns') {
    const allNs = [...Object.keys(NS_METHODS), 'Decimal', 'Temporal', 'Capability', 'Async'].sort();
    console.log(`${C.clay}${allNs.length} namespaces:${C.reset} ${allNs.join(', ')}`);
    rl.prompt(); return;
  }
  if (trimmed === '.clear') {
    for (const k of Object.keys(globalEnv.vars)) { if (k !== 'Sacred' && k !== 'Sephiroth') delete globalEnv.vars[k]; }
    persistentEval.registerBuiltins(globalEnv);
    persistentEval.oaths = {}; persistentEval.impls = {};
    console.log(`${C.dust}-- Tablet cleared.${C.reset}`);
    rl.prompt(); return;
  }
  if (trimmed === '.env') {
    const names = Object.keys(globalEnv.vars).filter(k => k !== 'Sacred' && k !== 'Sephiroth' && !globalEnv.vars[k].__builtin).sort();
    if (names.length === 0) console.log(`${C.dust}-- No user-defined names.${C.reset}`);
    else for (const n of names) {
      const seal = globalEnv.sealed[n] ? `${C.mag}sealed${C.reset} ` : '';
      console.log(`  ${seal}${C.teal}${n}${C.reset} = ${C.dust}${persistentEval.stringify(globalEnv.vars[n]).slice(0, 60)}${C.reset}`);
    }
    rl.prompt(); return;
  }

  multiLine += (multiLine ? '\n' : '') + line;
  braceDepth += (line.match(/\{/g) || []).length;
  braceDepth -= (line.match(/\}/g) || []).length;

  if (braceDepth > 0) { rl.setPrompt(`${C.dust}...${C.reset} `); rl.prompt(); return; }

  const code = multiLine;
  multiLine = ''; braceDepth = 0;
  rl.setPrompt(`${C.clay}𒀭${C.reset} `);
  if (!code.trim()) { rl.prompt(); return; }

  try {
    const tokens = lex(code);
    const parser = new Parser(tokens);
    const ast = parser.parse();
    persistentEval.output = []; persistentEval.steps = 0;
    for (const stmt of ast.body) persistentEval.exec(stmt, globalEnv);
    persistentEval.output.forEach(line => console.log(`${C.green}${line}${C.reset}`));
  } catch (e) {
    if (e instanceof ShatterSignal) {
      const tier = e.sephirah ? `[${e.sephirah}] ` : '';
      console.log(`${C.red}Shatter: ${tier}${e.value}${C.reset}`);
    } else {
      console.log(`${C.red}Shatter: ${e.message}${C.reset}`);
    }
  }
  rl.prompt();
});

rl.on('close', () => { console.log(`\n${C.dust}-- Tablet sealed.${C.reset}`); process.exit(0); });
