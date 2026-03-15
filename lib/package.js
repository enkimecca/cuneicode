'use strict';

/**
 * Cuneicode Package Manager — v1.2
 *
 * Provides dependency management via cune.toml manifests and cune.lock lockfiles.
 *
 * Commands:
 *   cune init               Scaffold a new project with cune.toml
 *   cune add <pkg>[@ver]    Add a dependency
 *   cune install             Install all dependencies from cune.lock
 *   cune remove <pkg>       Remove a dependency
 *
 * Manifest format (cune.toml):
 *   [tablet]
 *   name = "my-project"
 *   version = "1.0.0"
 *   description = "A Cuneicode project"
 *
 *   [dependencies]
 *   MathUtils = "1.0"
 *   CryptoLib = ">=2.0"
 *
 *   [dev-dependencies]
 *   TestUtils = "1.0"
 *
 * Lockfile format (cune.lock):
 *   JSON with exact resolved versions, integrity hashes, and dependency graph.
 *
 * Registry protocol:
 *   For now, dependencies resolve to local paths or git URLs.
 *   A central registry (registry.cuneicode.dev) is the v2.0 target.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ─────────────────────────────────────────────────────────────────────────────
// § 0. INTEGRITY HASHING
// ─────────────────────────────────────────────────────────────────────────────

function computeIntegrity(content) {
  const hash = crypto.createHash('sha256').update(content).digest('hex');
  return `sha256-${hash}`;
}

function verifyIntegrity(content, expected) {
  if (!expected) return true;
  return computeIntegrity(content) === expected;
}

// ─────────────────────────────────────────────────────────────────────────────
// § 1. TOML-LIKE MANIFEST PARSER (minimal, Cuneicode-specific)
// ─────────────────────────────────────────────────────────────────────────────

function parseManifest(src) {
  const manifest = { tablet: {}, dependencies: {}, devDependencies: {}, scripts: {} };
  let currentSection = 'tablet';
  const sectionMap = { tablet: 'tablet', dependencies: 'dependencies', 'dev-dependencies': 'devDependencies', scripts: 'scripts' };

  for (const rawLine of src.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    // Section header
    const sectionMatch = line.match(/^\[(.+)\]$/);
    if (sectionMatch) {
      const name = sectionMatch[1].trim();
      if (sectionMap[name]) currentSection = sectionMap[name];
      else currentSection = name;
      if (!manifest[currentSection]) manifest[currentSection] = {};
      continue;
    }

    // Key = value
    const kvMatch = line.match(/^(\w[\w-]*)?\s*=\s*"([^"]*)"$/);
    if (kvMatch) {
      const [, key, value] = kvMatch;
      if (typeof manifest[currentSection] === 'object') {
        manifest[currentSection][key] = value;
      }
      continue;
    }

    // Key = number or bare word
    const kvBare = line.match(/^(\w[\w-]*)?\s*=\s*(.+)$/);
    if (kvBare) {
      const [, key, value] = kvBare;
      manifest[currentSection][key] = value.trim().replace(/^"|"$/g, '');
    }
  }
  return manifest;
}

function serializeManifest(manifest) {
  const lines = [];

  lines.push('[tablet]');
  for (const [k, v] of Object.entries(manifest.tablet || {})) {
    lines.push(`${k} = "${v}"`);
  }

  if (Object.keys(manifest.dependencies || {}).length > 0) {
    lines.push('');
    lines.push('[dependencies]');
    for (const [k, v] of Object.entries(manifest.dependencies)) {
      lines.push(`${k} = "${v}"`);
    }
  }

  if (Object.keys(manifest.devDependencies || {}).length > 0) {
    lines.push('');
    lines.push('[dev-dependencies]');
    for (const [k, v] of Object.entries(manifest.devDependencies)) {
      lines.push(`${k} = "${v}"`);
    }
  }

  if (Object.keys(manifest.scripts || {}).length > 0) {
    lines.push('');
    lines.push('[scripts]');
    for (const [k, v] of Object.entries(manifest.scripts)) {
      lines.push(`${k} = "${v}"`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// § 2. LOCKFILE
// ─────────────────────────────────────────────────────────────────────────────

function parseLockfile(src) {
  try { return JSON.parse(src); }
  catch (e) { return { version: 1, packages: {} }; }
}

function serializeLockfile(lock) {
  return JSON.stringify(lock, null, 2) + '\n';
}

// ─────────────────────────────────────────────────────────────────────────────
// § 3. VERSION MATCHING (semver-lite)
// ─────────────────────────────────────────────────────────────────────────────

function parseVersion(v) {
  const parts = v.replace(/^[>=<^~]+/, '').split('.').map(Number);
  return { major: parts[0] || 0, minor: parts[1] || 0, patch: parts[2] || 0 };
}

function versionSatisfies(version, constraint) {
  const v = parseVersion(version);
  const c = parseVersion(constraint);
  const prefix = constraint.match(/^([>=<^~]+)/)?.[1] || '';

  if (prefix === '>=' || prefix === '^') {
    // ^1.2.3 means >=1.2.3 <2.0.0 (major-compatible)
    if (v.major !== c.major) return v.major > c.major && prefix === '>=';
    if (v.minor < c.minor) return false;
    if (v.minor === c.minor && v.patch < c.patch) return false;
    return true;
  }
  if (prefix === '~') {
    // ~1.2.3 means >=1.2.3 <1.3.0 (minor-compatible)
    return v.major === c.major && v.minor === c.minor && v.patch >= c.patch;
  }
  // No prefix: exact or prefix match
  // Count the number of dot-separated parts in the constraint
  const stripped = constraint.replace(/^[>=<^~]+/, '');
  const parts = stripped.split('.').filter(Boolean);
  if (v.major !== c.major) return false;
  if (parts.length >= 2 && v.minor !== c.minor) return false;
  if (parts.length >= 3 && v.patch !== c.patch) return false;
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// § 4. DEPENDENCY RESOLUTION
// ─────────────────────────────────────────────────────────────────────────────

function resolveDependencies(manifest, basePath) {
  const resolved = {};
  const deps = { ...(manifest.dependencies || {}), ...(manifest.devDependencies || {}) };

  for (const [name, constraint] of Object.entries(deps)) {
    // Resolution strategy:
    // 1. Check ./tablets/<name>/ directory
    // 2. Check ./tablets/<name>.cune file
    // 3. Check ../tablets/<name>/ (workspace)
    // 4. Check cune_modules/<name>/ (installed)
    const candidates = [
      path.join(basePath, 'tablets', name, 'lib.cune'),
      path.join(basePath, 'tablets', name + '.cune'),
      path.join(basePath, '..', 'tablets', name, 'lib.cune'),
      path.join(basePath, 'cune_modules', name, 'lib.cune'),
      path.join(basePath, 'cune_modules', name + '.cune'),
    ];

    let found = null;
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        found = p;
        break;
      }
    }

    if (found) {
      resolved[name] = {
        version: constraint.replace(/^[>=<^~]+/, ''),
        path: found,
        resolved: true
      };
    } else {
      resolved[name] = {
        version: constraint,
        path: null,
        resolved: false,
        error: `Package '${name}' not found. Run 'cune install' or place it in ./tablets/`
      };
    }
  }

  return resolved;
}

// ─────────────────────────────────────────────────────────────────────────────
// § 5. CLI COMMANDS
// ─────────────────────────────────────────────────────────────────────────────

function cmdInit(dir) {
  const tomlPath = path.join(dir, 'cune.toml');
  if (fs.existsSync(tomlPath)) {
    return { ok: false, msg: 'cune.toml already exists' };
  }

  const projectName = path.basename(dir);
  const manifest = {
    tablet: { name: projectName, version: '0.1.0', description: '' },
    dependencies: {},
    devDependencies: {}
  };
  fs.writeFileSync(tomlPath, serializeManifest(manifest), 'utf8');

  // Create tablets/ directory
  const tabletsDir = path.join(dir, 'tablets');
  if (!fs.existsSync(tabletsDir)) fs.mkdirSync(tabletsDir, { recursive: true });

  // Create main.cune scaffold
  const mainPath = path.join(dir, 'main.cune');
  if (!fs.existsSync(mainPath)) {
    fs.writeFileSync(mainPath, `--- Main entry point for ${projectName}\ninscribe "Hello from ${projectName}!"\n`, 'utf8');
  }

  // Initialize empty lockfile
  const lockPath = path.join(dir, 'cune.lock');
  fs.writeFileSync(lockPath, serializeLockfile({ version: 1, packages: {} }), 'utf8');

  return { ok: true, msg: `Initialized ${projectName} (cune.toml + tablets/ + main.cune)` };
}

function cmdAdd(dir, spec) {
  const tomlPath = path.join(dir, 'cune.toml');
  if (!fs.existsSync(tomlPath)) {
    return { ok: false, msg: 'No cune.toml found. Run `cune init` first.' };
  }
  const manifest = parseManifest(fs.readFileSync(tomlPath, 'utf8'));

  // Parse spec: "MathUtils@1.0" or "MathUtils"
  const atIdx = spec.indexOf('@');
  const name = atIdx >= 0 ? spec.slice(0, atIdx) : spec;
  const version = atIdx >= 0 ? spec.slice(atIdx + 1) : '*';

  manifest.dependencies[name] = version;
  fs.writeFileSync(tomlPath, serializeManifest(manifest), 'utf8');

  return { ok: true, msg: `Added ${name}@${version} to dependencies` };
}

function cmdRemove(dir, name) {
  const tomlPath = path.join(dir, 'cune.toml');
  if (!fs.existsSync(tomlPath)) {
    return { ok: false, msg: 'No cune.toml found.' };
  }
  const manifest = parseManifest(fs.readFileSync(tomlPath, 'utf8'));

  if (manifest.dependencies[name]) {
    delete manifest.dependencies[name];
  } else if (manifest.devDependencies[name]) {
    delete manifest.devDependencies[name];
  } else {
    return { ok: false, msg: `'${name}' not found in dependencies` };
  }

  fs.writeFileSync(tomlPath, serializeManifest(manifest), 'utf8');
  return { ok: true, msg: `Removed ${name}` };
}

function cmdInstall(dir) {
  const tomlPath = path.join(dir, 'cune.toml');
  if (!fs.existsSync(tomlPath)) {
    return { ok: false, msg: 'No cune.toml found. Run `cune init` first.' };
  }
  const manifest = parseManifest(fs.readFileSync(tomlPath, 'utf8'));
  const resolved = resolveDependencies(manifest, dir);

  const errors = [];
  const installed = [];
  for (const [name, info] of Object.entries(resolved)) {
    if (info.resolved) {
      installed.push(`  ${name}@${info.version} → ${path.relative(dir, info.path)}`);
    } else {
      errors.push(`  ${name}: ${info.error}`);
    }
  }

  // Write lockfile
  const lock = { version: 1, packages: {} };
  for (const [name, info] of Object.entries(resolved)) {
    if (info.resolved) {
      lock.packages[name] = {
        version: info.version,
        path: info.path,
        integrity: info.path ? computeIntegrity(fs.readFileSync(info.path, 'utf8')) : null
      };
    }
  }
  fs.writeFileSync(path.join(dir, 'cune.lock'), serializeLockfile(lock), 'utf8');

  if (errors.length > 0) {
    return { ok: false, msg: `Resolved ${installed.length} package(s):\n${installed.join('\n')}\n\nUnresolved:\n${errors.join('\n')}` };
  }
  return { ok: true, msg: installed.length > 0
    ? `Installed ${installed.length} package(s):\n${installed.join('\n')}`
    : 'No dependencies to install.' };
}

// ─────────────────────────────────────────────────────────────────────────────
// § 6. SUMMON INTEGRATION — resolve via cune.toml + cune.lock
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build an enhanced file resolver that checks cune.lock before filesystem.
 * Falls back to the basic file resolver if no lockfile exists.
 */
function makePackageResolver(basePath, fallbackResolver) {
  const lockPath = path.join(basePath, 'cune.lock');
  let lock = null;
  if (fs.existsSync(lockPath)) {
    try { lock = JSON.parse(fs.readFileSync(lockPath, 'utf8')); } catch(_) {}
  }

  return function resolve(name) {
    // Check lockfile first
    if (lock && lock.packages && lock.packages[name]) {
      const pkg = lock.packages[name];
      if (pkg.path && fs.existsSync(pkg.path)) {
        return fs.readFileSync(pkg.path, 'utf8');
      }
    }

    // Check cune_modules/
    const modulePath = path.join(basePath, 'cune_modules', name + '.cune');
    if (fs.existsSync(modulePath)) return fs.readFileSync(modulePath, 'utf8');

    const moduleDir = path.join(basePath, 'cune_modules', name, 'lib.cune');
    if (fs.existsSync(moduleDir)) return fs.readFileSync(moduleDir, 'utf8');

    // Check tablets/
    const tabletPath = path.join(basePath, 'tablets', name + '.cune');
    if (fs.existsSync(tabletPath)) return fs.readFileSync(tabletPath, 'utf8');

    const tabletDir = path.join(basePath, 'tablets', name, 'lib.cune');
    if (fs.existsSync(tabletDir)) return fs.readFileSync(tabletDir, 'utf8');

    // Fallback to original resolver
    if (fallbackResolver) return fallbackResolver(name);
    return null;
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// § 7. WORKSPACE SUPPORT
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Discover workspace members by scanning for cune.toml files in subdirectories.
 * A workspace root has a [workspace] section in its cune.toml.
 */
function discoverWorkspace(rootDir) {
  const tomlPath = path.join(rootDir, 'cune.toml');
  if (!fs.existsSync(tomlPath)) return { isWorkspace: false, members: [] };

  const manifest = parseManifest(fs.readFileSync(tomlPath, 'utf8'));
  if (!manifest.workspace) return { isWorkspace: false, members: [] };

  const patterns = manifest.workspace.members
    ? manifest.workspace.members.split(',').map(s => s.trim().replace(/"/g, ''))
    : [];

  const members = [];
  for (const pattern of patterns) {
    // Simple glob: "packages/*" scans packages/ subdirectories
    if (pattern.endsWith('/*')) {
      const dir = path.join(rootDir, pattern.slice(0, -2));
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        for (const entry of fs.readdirSync(dir)) {
          const memberDir = path.join(dir, entry);
          const memberToml = path.join(memberDir, 'cune.toml');
          if (fs.existsSync(memberToml)) {
            const memberManifest = parseManifest(fs.readFileSync(memberToml, 'utf8'));
            members.push({
              name: memberManifest.tablet?.name || entry,
              path: memberDir,
              version: memberManifest.tablet?.version || '0.0.0'
            });
          }
        }
      }
    } else {
      const memberDir = path.join(rootDir, pattern);
      const memberToml = path.join(memberDir, 'cune.toml');
      if (fs.existsSync(memberToml)) {
        const memberManifest = parseManifest(fs.readFileSync(memberToml, 'utf8'));
        members.push({
          name: memberManifest.tablet?.name || pattern,
          path: memberDir,
          version: memberManifest.tablet?.version || '0.0.0'
        });
      }
    }
  }
  return { isWorkspace: true, members };
}

// ─────────────────────────────────────────────────────────────────────────────
// § 8. PUBLISH PROTOCOL (registry stub)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pack a package for publishing. Creates a tarball-like structure in memory.
 * Full registry integration (HTTP upload) is a v2.0 target.
 */
function cmdPublish(dir) {
  const tomlPath = path.join(dir, 'cune.toml');
  if (!fs.existsSync(tomlPath)) {
    return { ok: false, msg: 'No cune.toml found.' };
  }
  const manifest = parseManifest(fs.readFileSync(tomlPath, 'utf8'));
  const name = manifest.tablet?.name;
  const version = manifest.tablet?.version;
  if (!name || !version) {
    return { ok: false, msg: 'cune.toml must have [tablet] name and version.' };
  }

  // Collect all .cune files in the project
  const files = [];
  function collectFiles(d, rel) {
    for (const entry of fs.readdirSync(d)) {
      if (entry.startsWith('.') || entry === 'node_modules' || entry === 'cune_modules') continue;
      const full = path.join(d, entry);
      const relPath = path.join(rel, entry);
      if (fs.statSync(full).isDirectory()) {
        collectFiles(full, relPath);
      } else if (entry.endsWith('.cune') || entry === 'cune.toml') {
        const content = fs.readFileSync(full, 'utf8');
        files.push({ path: relPath, size: Buffer.byteLength(content), integrity: computeIntegrity(content) });
      }
    }
  }
  collectFiles(dir, '.');

  // Build publish manifest
  const publishManifest = {
    name,
    version,
    files: files.length,
    totalSize: files.reduce((s, f) => s + f.size, 0),
    integrity: computeIntegrity(JSON.stringify(files)),
    registry: 'https://registry.cuneicode.dev',
    status: 'packed'
  };

  // Write packed manifest (local preview — actual upload is v2.0)
  const packPath = path.join(dir, `${name}-${version}.pack.json`);
  fs.writeFileSync(packPath, JSON.stringify(publishManifest, null, 2), 'utf8');

  return { ok: true, msg: `Packed ${name}@${version} (${files.length} files, ${publishManifest.totalSize} bytes)\nWrote ${path.basename(packPath)}\nRegistry upload available in v2.0` };
}

// ─────────────────────────────────────────────────────────────────────────────
// § 9. INTEGRITY VERIFICATION
// ─────────────────────────────────────────────────────────────────────────────

function cmdVerify(dir) {
  const lockPath = path.join(dir, 'cune.lock');
  if (!fs.existsSync(lockPath)) return { ok: false, msg: 'No cune.lock found.' };
  const lock = parseLockfile(fs.readFileSync(lockPath, 'utf8'));
  if (!lock.packages) return { ok: true, msg: 'No packages to verify.' };

  let verified = 0, failed = 0;
  const issues = [];
  for (const [name, pkg] of Object.entries(lock.packages)) {
    if (!pkg.path || !pkg.integrity) { verified++; continue; }
    if (!fs.existsSync(pkg.path)) {
      failed++;
      issues.push(`  ${name}: file missing at ${pkg.path}`);
      continue;
    }
    const content = fs.readFileSync(pkg.path, 'utf8');
    if (verifyIntegrity(content, pkg.integrity)) {
      verified++;
    } else {
      failed++;
      issues.push(`  ${name}: integrity mismatch (expected ${pkg.integrity.slice(0, 20)}...)`);
    }
  }

  if (failed > 0) {
    return { ok: false, msg: `Verified ${verified}, FAILED ${failed}:\n${issues.join('\n')}` };
  }
  return { ok: true, msg: `All ${verified} packages verified.` };
}

// ─────────────────────────────────────────────────────────────────────────────
// § 10. SCRIPT RUNNER — cune run <script>
// ─────────────────────────────────────────────────────────────────────────────

function cmdRun(dir, scriptName) {
  const tomlPath = path.join(dir, 'cune.toml');
  if (!fs.existsSync(tomlPath)) return { ok: false, msg: 'No cune.toml found.' };
  const manifest = parseManifest(fs.readFileSync(tomlPath, 'utf8'));
  const scripts = manifest.scripts || {};

  if (!scriptName) {
    if (Object.keys(scripts).length === 0) return { ok: false, msg: 'No scripts defined in [scripts].' };
    const list = Object.entries(scripts).map(([k, v]) => `  ${k} → ${v}`).join('\n');
    return { ok: true, msg: `Available scripts:\n${list}` };
  }

  const cmd = scripts[scriptName];
  if (!cmd) {
    const available = Object.keys(scripts).join(', ') || '(none)';
    return { ok: false, msg: `Script '${scriptName}' not found. Available: ${available}` };
  }

  // Execute the script — it's a cune file path or a shell command
  if (cmd.endsWith('.cune')) {
    const filePath = path.resolve(dir, cmd);
    if (!fs.existsSync(filePath)) return { ok: false, msg: `Script file not found: ${cmd}` };
    return { ok: true, msg: null, execute: filePath };
  }
  // Shell command
  try {
    const { execSync } = require('child_process');
    execSync(cmd, { cwd: dir, stdio: 'inherit' });
    return { ok: true, msg: `Script '${scriptName}' completed.` };
  } catch (e) {
    return { ok: false, msg: `Script '${scriptName}' failed: ${e.message}` };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § 11. LOCKFILE DEDUP — flatten duplicate transitive dependencies
// ─────────────────────────────────────────────────────────────────────────────

function dedupLockfile(lockPath) {
  if (!fs.existsSync(lockPath)) return { ok: false, msg: 'No cune.lock found.' };
  const lock = parseLockfile(fs.readFileSync(lockPath, 'utf8'));
  if (!lock.packages) return { ok: true, msg: 'Nothing to deduplicate.', removed: 0 };

  const seen = new Map(); // name → { version, path }
  let removed = 0;
  for (const [name, pkg] of Object.entries(lock.packages)) {
    const key = `${name}@${pkg.version}`;
    if (seen.has(key)) {
      // Duplicate — remove this entry
      delete lock.packages[name];
      removed++;
    } else {
      seen.set(key, pkg);
    }
  }

  fs.writeFileSync(lockPath, serializeLockfile(lock), 'utf8');
  return { ok: true, msg: `Deduplicated lockfile: ${removed} duplicate(s) removed.`, removed };
}

// ─────────────────────────────────────────────────────────────────────────────
// § 12. DOCTEST RUNNER — execute @example blocks from doc comments
// ─────────────────────────────────────────────────────────────────────────────

function cmdDoctest(filePath) {
  if (!fs.existsSync(filePath)) return { ok: false, msg: `File not found: ${filePath}` };
  const source = fs.readFileSync(filePath, 'utf8');
  const { extractDocs } = require('./docs');
  const { run } = require('./index');
  const docs = extractDocs(source);

  let passed = 0, failed = 0, total = 0;
  const results = [];

  for (const doc of docs) {
    if (!doc.doc || !doc.doc.examples || doc.doc.examples.length === 0) continue;
    for (const example of doc.doc.examples) {
      total++;
      // Example format: "inscribe expr  -- expected" or just "expr"
      const parts = example.split('--').map(s => s.trim());
      const code = source + '\n' + parts[0]; // run example in context of the full source
      const expected = parts[1] || null;

      try {
        const result = run(code, { maxSteps: 100000 });
        const lastOutput = result.output.length > 0 ? result.output[result.output.length - 1] : null;
        if (expected !== null && lastOutput !== expected) {
          failed++;
          results.push({ name: doc.name, example: parts[0], status: 'FAIL', expected, got: lastOutput });
        } else {
          passed++;
          results.push({ name: doc.name, example: parts[0], status: 'PASS' });
        }
      } catch (e) {
        failed++;
        results.push({ name: doc.name, example: parts[0], status: 'ERROR', error: e.message });
      }
    }
  }

  const lines = results.map(r => {
    if (r.status === 'PASS') return `  ✅ ${r.name}: ${r.example}`;
    if (r.status === 'FAIL') return `  ❌ ${r.name}: ${r.example}\n     expected: ${r.expected}\n     got: ${r.got}`;
    return `  ❌ ${r.name}: ${r.example}\n     error: ${r.error}`;
  });

  return {
    ok: failed === 0,
    msg: `Doctest: ${passed} passed, ${failed} failed / ${total} total\n${lines.join('\n')}`,
    passed, failed, total
  };
}

module.exports = {
  parseManifest, serializeManifest,
  parseLockfile, serializeLockfile,
  parseVersion, versionSatisfies,
  resolveDependencies,
  cmdInit, cmdAdd, cmdRemove, cmdInstall,
  cmdPublish, cmdVerify, cmdRun, cmdDoctest,
  makePackageResolver,
  discoverWorkspace, dedupLockfile,
  computeIntegrity, verifyIntegrity
};
