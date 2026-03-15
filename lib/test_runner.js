'use strict';

/**
 * Cuneicode Test Runner — v1.2
 *
 * Enhanced test runner with watch mode, filtering, parallel suite
 * execution, and structured output.
 *
 * Usage:
 *   cune test                    Run all test suites
 *   cune test --watch            Re-run on file changes
 *   cune test --filter quantum   Run only matching suites
 *   cune test --verbose          Show individual test names
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const SUITES = [
  { name: 'core',        file: 'test/run.js',              pattern: /Results:.*?(\d+) passed.*?(\d+) failed.*?(\d+) total/ },
  { name: 'quantum',     file: 'test/test_quantum.js',     pattern: /Results:.*?(\d+) passed.*?(\d+) failed.*?(\d+) total/ },
  { name: 'rational',    file: 'test/test_rational.js',    pattern: /(\d+) passed, (\d+) failed \/ (\d+) total/ },
  { name: 'typechecker', file: 'test/test_typechecker.js', pattern: /(\d+) passed.*?(\d+) failed.*?(\d+) total/ },
  { name: 'extended',    file: 'test/test_v12.js',         pattern: /(\d+) passed.*?(\d+) failed.*?(\d+) total/ },
];

function runSuites(filter = null, verbose = false) {
  const results = { passed: 0, failed: 0, total: 0, suites: [], duration: 0 };
  const startTime = Date.now();

  const suitesToRun = filter
    ? SUITES.filter(s => s.name.includes(filter) || s.file.includes(filter))
    : SUITES;

  for (const suite of suitesToRun) {
    const suiteStart = Date.now();
    try {
      const output = execSync(`node ${suite.file}`, {
        encoding: 'utf8',
        timeout: 120000,
        cwd: path.resolve(__dirname, '..'),
        env: { ...process.env, FORCE_COLOR: '1' },
      });

      // Parse results
      const match = output.match(suite.pattern);
      const passed = match ? parseInt(match[1]) : 0;
      const failed = match ? parseInt(match[2]) : 0;
      const total = match ? parseInt(match[3]) : 0;
      const duration = Date.now() - suiteStart;

      results.passed += passed;
      results.failed += failed;
      results.total += total;
      results.suites.push({ name: suite.name, passed, failed, total, duration, ok: failed === 0 });

      if (verbose) process.stdout.write(output);
      else {
        const icon = failed === 0 ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m';
        console.log(`  ${icon} ${suite.name.padEnd(15)} ${passed}/${total} passed (${duration}ms)`);
      }
    } catch (e) {
      const duration = Date.now() - suiteStart;
      results.suites.push({ name: suite.name, passed: 0, failed: 1, total: 1, duration, ok: false, error: e.message?.slice(0, 100) });
      console.log(`  \x1b[31m✗\x1b[0m ${suite.name.padEnd(15)} CRASHED (${duration}ms)`);
      if (verbose && e.stdout) process.stdout.write(e.stdout);
    }
  }

  results.duration = Date.now() - startTime;
  return results;
}

function printSummary(results) {
  console.log('\n' + '═'.repeat(50));
  const color = results.failed === 0 ? '\x1b[32m' : '\x1b[31m';
  console.log(`${color}${results.passed} passed\x1b[0m, ${results.failed > 0 ? '\x1b[31m' : '\x1b[90m'}${results.failed} failed\x1b[0m / ${results.total} total (${results.duration}ms)`);
  console.log('═'.repeat(50));
}

function watchMode(filter = null) {
  console.log('𒀭 Cuneicode Test Runner — watch mode');
  console.log('  Watching lib/ and test/ for changes...\n');

  let debounce = null;
  const run = () => {
    console.clear();
    console.log(`\x1b[90m[${new Date().toLocaleTimeString()}]\x1b[0m Running tests...\n`);
    const results = runSuites(filter);
    printSummary(results);
    console.log('\n\x1b[90mWatching for changes... (Ctrl+C to stop)\x1b[0m');
  };

  run(); // initial run

  const dirs = ['lib', 'test'].map(d => path.resolve(__dirname, '..', d));
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    fs.watch(dir, { recursive: true }, (event, filename) => {
      if (!filename || !filename.endsWith('.js')) return;
      clearTimeout(debounce);
      debounce = setTimeout(run, 500);
    });
  }
}

function main() {
  const args = process.argv.slice(2);
  const watch = args.includes('--watch') || args.includes('-w');
  const verbose = args.includes('--verbose') || args.includes('-v');
  const filterIdx = args.indexOf('--filter');
  const filter = filterIdx >= 0 ? args[filterIdx + 1] : null;

  if (watch) {
    watchMode(filter);
  } else {
    console.log('𒀭 Cuneicode Test Runner\n');
    const results = runSuites(filter, verbose);
    printSummary(results);
    process.exit(results.failed > 0 ? 1 : 0);
  }
}

if (require.main === module) main();

module.exports = { runSuites, watchMode, SUITES };
