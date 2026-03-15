'use strict';

/**
 * Cuneicode Package Registry Server — v1.2
 *
 * A minimal HTTP server that serves as a package registry.
 *
 * Start: cune registry [--port 4873]
 *
 * Endpoints:
 *   GET  /                        Registry info
 *   GET  /packages                List all packages
 *   GET  /packages/:name          Package metadata
 *   GET  /packages/:name/:version Download specific version
 *   POST /packages                Publish a package (JSON body)
 *   GET  /search?q=term           Search packages
 *
 * Storage: Local filesystem at ~/.cune-registry/
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { computeIntegrity } = require('./package');

const REGISTRY_DIR = path.join(require('os').homedir(), '.cune-registry');
const PACKAGES_DIR = path.join(REGISTRY_DIR, 'packages');

function ensureRegistryDir() {
  if (!fs.existsSync(REGISTRY_DIR)) fs.mkdirSync(REGISTRY_DIR, { recursive: true });
  if (!fs.existsSync(PACKAGES_DIR)) fs.mkdirSync(PACKAGES_DIR, { recursive: true });
  const indexPath = path.join(REGISTRY_DIR, 'index.json');
  if (!fs.existsSync(indexPath)) fs.writeFileSync(indexPath, JSON.stringify({ packages: {} }, null, 2));
}

function readIndex() {
  ensureRegistryDir();
  return JSON.parse(fs.readFileSync(path.join(REGISTRY_DIR, 'index.json'), 'utf8'));
}

function writeIndex(index) {
  fs.writeFileSync(path.join(REGISTRY_DIR, 'index.json'), JSON.stringify(index, null, 2));
}

function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json');

  // GET / — registry info
  if (req.method === 'GET' && pathname === '/') {
    const index = readIndex();
    res.end(JSON.stringify({
      name: 'cuneicode-registry',
      version: '1.2.0',
      packages: Object.keys(index.packages).length,
      description: '𒀭 Cuneicode Package Registry — Write Once, Inscribe Forever'
    }));
    return;
  }

  // GET /packages — list all
  if (req.method === 'GET' && pathname === '/packages') {
    const index = readIndex();
    const list = Object.entries(index.packages).map(([name, meta]) => ({
      name,
      version: meta.latest,
      description: meta.description || '',
      versions: Object.keys(meta.versions || {}),
    }));
    res.end(JSON.stringify({ packages: list }));
    return;
  }

  // GET /packages/:name — package metadata
  const pkgMatch = pathname.match(/^\/packages\/([^/]+)$/);
  if (req.method === 'GET' && pkgMatch) {
    const index = readIndex();
    const name = pkgMatch[1];
    const pkg = index.packages[name];
    if (!pkg) { res.statusCode = 404; res.end(JSON.stringify({ error: 'Package not found' })); return; }
    res.end(JSON.stringify(pkg));
    return;
  }

  // GET /packages/:name/:version — download
  const dlMatch = pathname.match(/^\/packages\/([^/]+)\/([^/]+)$/);
  if (req.method === 'GET' && dlMatch) {
    const [, name, version] = dlMatch;
    const pkgDir = path.join(PACKAGES_DIR, name, version);
    if (!fs.existsSync(pkgDir)) {
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'Version not found' }));
      return;
    }
    // Read all files and return as JSON
    const files = {};
    function readDir(dir, rel) {
      for (const entry of fs.readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (fs.statSync(full).isDirectory()) readDir(full, path.join(rel, entry));
        else files[path.join(rel, entry)] = fs.readFileSync(full, 'utf8');
      }
    }
    readDir(pkgDir, '.');
    res.end(JSON.stringify({ name, version, files }));
    return;
  }

  // POST /packages — publish
  if (req.method === 'POST' && pathname === '/packages') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const pkg = JSON.parse(body);
        if (!pkg.name || !pkg.version) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'Missing name or version' }));
          return;
        }

        const index = readIndex();
        if (!index.packages[pkg.name]) {
          index.packages[pkg.name] = { name: pkg.name, description: pkg.description || '', latest: pkg.version, versions: {} };
        }

        // Check if version already exists
        if (index.packages[pkg.name].versions[pkg.version]) {
          res.statusCode = 409;
          res.end(JSON.stringify({ error: `Version ${pkg.version} already published` }));
          return;
        }

        // Store files
        const pkgDir = path.join(PACKAGES_DIR, pkg.name, pkg.version);
        fs.mkdirSync(pkgDir, { recursive: true });
        if (pkg.files) {
          for (const [filePath, content] of Object.entries(pkg.files)) {
            const fullPath = path.join(pkgDir, filePath);
            fs.mkdirSync(path.dirname(fullPath), { recursive: true });
            fs.writeFileSync(fullPath, content, 'utf8');
          }
        }

        // Update index
        index.packages[pkg.name].versions[pkg.version] = {
          published: new Date().toISOString(),
          integrity: computeIntegrity(JSON.stringify(pkg.files || {})),
          files: Object.keys(pkg.files || {}),
        };
        index.packages[pkg.name].latest = pkg.version;
        if (pkg.description) index.packages[pkg.name].description = pkg.description;
        writeIndex(index);

        res.statusCode = 201;
        res.end(JSON.stringify({ ok: true, message: `Published ${pkg.name}@${pkg.version}` }));
      } catch (e) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // GET /search?q=term
  if (req.method === 'GET' && pathname === '/search') {
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const index = readIndex();
    const results = Object.entries(index.packages)
      .filter(([name, meta]) => name.toLowerCase().includes(q) || (meta.description || '').toLowerCase().includes(q))
      .map(([name, meta]) => ({ name, version: meta.latest, description: meta.description || '' }));
    res.end(JSON.stringify({ query: q, results }));
    return;
  }

  // 404
  res.statusCode = 404;
  res.end(JSON.stringify({ error: 'Not found' }));
}

function startRegistry(port = 4873) {
  ensureRegistryDir();
  const server = http.createServer(handleRequest);
  server.listen(port, () => {
    console.log(`\x1b[36m𒀭 Cuneicode Registry\x1b[0m running at http://localhost:${port}`);
    console.log(`  Storage: ${REGISTRY_DIR}`);
    console.log(`  Endpoints: GET /packages, POST /packages, GET /search?q=`);
  });
  return server;
}

module.exports = { startRegistry, handleRequest, ensureRegistryDir };
