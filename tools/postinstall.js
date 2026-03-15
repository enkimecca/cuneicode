#!/usr/bin/env node
'use strict';

// Cuneicode postinstall — runs after npm install
const fs = require('fs');
const path = require('path');

const version = require('../package.json').version;
const green = '\x1b[32m';
const dim = '\x1b[90m';
const reset = '\x1b[0m';

console.log(`\n${green}𒀭 Cuneicode v${version} installed${reset}`);
console.log(`${dim}   Exact rational arithmetic. Quantum computing. Write Once, Inscribe Forever.${reset}`);
console.log(`${dim}   Run: cune                  Start REPL${reset}`);
console.log(`${dim}   Run: cune init my-project   Create new project${reset}`);
console.log(`${dim}   Run: cune --help            Show all commands${reset}`);
console.log(`${dim}   Docs: https://cuneicode.dev${reset}\n`);

// Validate Node version
const [major] = process.version.slice(1).split('.').map(Number);
if (major < 16) {
  console.log(`\x1b[33m⚠ Warning: Cuneicode requires Node.js >= 16. You have ${process.version}.\x1b[0m\n`);
}
