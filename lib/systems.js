'use strict';

/**
 * Cuneicode Systems Library — v1.2
 *
 * Provides low-level operations: binary I/O, bitwise arithmetic,
 * struct packing/unpacking, buffer manipulation, and endianness control.
 *
 * While Cuneicode is an interpreted language (not suitable for kernel-level
 * systems programming), these primitives enable: binary file format parsing,
 * network protocol implementation, hardware register manipulation via FFI,
 * and data serialization.
 *
 * Registered as Sys namespace.
 */

const fs = require('fs');
const { Rational } = require('./rational');
const bi = (fn) => ({ __builtin: true, fn });
const toF = (v) => v instanceof Rational ? v.toFloat() : Number(v) || 0;
const toI = (v) => Math.floor(toF(v));
const fromF = (f) => new Rational(typeof f === 'number' ? f : 0);
const makeClay = (obj) => { const m = new Map(); for (const [k,v] of Object.entries(obj)) m.set(k,v); return { __clay: true, __data: m }; };

// ── Buffer Operations ────────────────────────────────────────────────────

class CuneBuffer {
  constructor(size) {
    this.__buffer = true;
    this.buf = Buffer.alloc(size);
    this.pos = 0; // read/write cursor
  }

  static from(data) {
    const cb = new CuneBuffer(0);
    if (typeof data === 'string') cb.buf = Buffer.from(data, 'utf8');
    else if (Array.isArray(data)) cb.buf = Buffer.from(data.map(v => toI(v) & 0xFF));
    else if (Buffer.isBuffer(data)) cb.buf = Buffer.from(data);
    return cb;
  }

  static fromHex(hex) { const cb = new CuneBuffer(0); cb.buf = Buffer.from(hex, 'hex'); return cb; }
  static fromBase64(b64) { const cb = new CuneBuffer(0); cb.buf = Buffer.from(b64, 'base64'); return cb; }

  get length() { return this.buf.length; }
  toHex() { return this.buf.toString('hex'); }
  toBase64() { return this.buf.toString('base64'); }
  toBytes() { return Array.from(this.buf).map(b => new Rational(b)); }
  toUTF8() { return this.buf.toString('utf8'); }

  // Positional reads
  readU8() { const v = this.buf.readUInt8(this.pos); this.pos += 1; return v; }
  readU16LE() { const v = this.buf.readUInt16LE(this.pos); this.pos += 2; return v; }
  readU16BE() { const v = this.buf.readUInt16BE(this.pos); this.pos += 2; return v; }
  readU32LE() { const v = this.buf.readUInt32LE(this.pos); this.pos += 4; return v; }
  readU32BE() { const v = this.buf.readUInt32BE(this.pos); this.pos += 4; return v; }
  readI8() { const v = this.buf.readInt8(this.pos); this.pos += 1; return v; }
  readI16LE() { const v = this.buf.readInt16LE(this.pos); this.pos += 2; return v; }
  readI32LE() { const v = this.buf.readInt32LE(this.pos); this.pos += 4; return v; }
  readF32LE() { const v = this.buf.readFloatLE(this.pos); this.pos += 4; return v; }
  readF64LE() { const v = this.buf.readDoubleLE(this.pos); this.pos += 8; return v; }
  readF32BE() { const v = this.buf.readFloatBE(this.pos); this.pos += 4; return v; }
  readF64BE() { const v = this.buf.readDoubleBE(this.pos); this.pos += 8; return v; }

  // Positional writes
  writeU8(v) { this.buf.writeUInt8(v & 0xFF, this.pos); this.pos += 1; }
  writeU16LE(v) { this.buf.writeUInt16LE(v & 0xFFFF, this.pos); this.pos += 2; }
  writeU16BE(v) { this.buf.writeUInt16BE(v & 0xFFFF, this.pos); this.pos += 2; }
  writeU32LE(v) { this.buf.writeUInt32LE(v >>> 0, this.pos); this.pos += 4; }
  writeU32BE(v) { this.buf.writeUInt32BE(v >>> 0, this.pos); this.pos += 4; }
  writeF64LE(v) { this.buf.writeDoubleLE(v, this.pos); this.pos += 8; }
  writeF64BE(v) { this.buf.writeDoubleBE(v, this.pos); this.pos += 8; }

  seek(pos) { this.pos = Math.max(0, Math.min(pos, this.buf.length)); }
  slice(start, end) { return CuneBuffer.from(this.buf.slice(start, end)); }
}

// ── Struct Pack/Unpack (Python struct-style) ─────────────────────────────

// Format characters: b=i8 B=u8 h=i16 H=u16 i=i32 I=u32 f=f32 d=f64
// Prefix: < little-endian, > big-endian (default: little)
function structSize(fmt) {
  const sizes = { b:1, B:1, h:2, H:2, i:4, I:4, f:4, d:8, q:8, Q:8 };
  let total = 0;
  for (const ch of fmt.replace(/^[<>]/, '')) {
    total += sizes[ch] || 0;
  }
  return total;
}

function structPack(fmt, values) {
  const be = fmt.startsWith('>');
  const chars = fmt.replace(/^[<>]/, '');
  const buf = Buffer.alloc(structSize(fmt));
  let offset = 0, vi = 0;
  for (const ch of chars) {
    const v = toF(values[vi++] || 0);
    switch (ch) {
      case 'b': buf.writeInt8(v, offset); offset += 1; break;
      case 'B': buf.writeUInt8(v & 0xFF, offset); offset += 1; break;
      case 'h': be ? buf.writeInt16BE(v, offset) : buf.writeInt16LE(v, offset); offset += 2; break;
      case 'H': be ? buf.writeUInt16BE(v, offset) : buf.writeUInt16LE(v, offset); offset += 2; break;
      case 'i': be ? buf.writeInt32BE(v, offset) : buf.writeInt32LE(v, offset); offset += 4; break;
      case 'I': be ? buf.writeUInt32BE(v>>>0, offset) : buf.writeUInt32LE(v>>>0, offset); offset += 4; break;
      case 'f': be ? buf.writeFloatBE(v, offset) : buf.writeFloatLE(v, offset); offset += 4; break;
      case 'd': be ? buf.writeDoubleBE(v, offset) : buf.writeDoubleLE(v, offset); offset += 8; break;
    }
  }
  return CuneBuffer.from(buf);
}

function structUnpack(fmt, buffer) {
  const be = fmt.startsWith('>');
  const chars = fmt.replace(/^[<>]/, '');
  const buf = buffer.__buffer ? buffer.buf : Buffer.from(buffer);
  let offset = 0;
  const values = [];
  for (const ch of chars) {
    switch (ch) {
      case 'b': values.push(fromF(buf.readInt8(offset))); offset += 1; break;
      case 'B': values.push(fromF(buf.readUInt8(offset))); offset += 1; break;
      case 'h': values.push(fromF(be ? buf.readInt16BE(offset) : buf.readInt16LE(offset))); offset += 2; break;
      case 'H': values.push(fromF(be ? buf.readUInt16BE(offset) : buf.readUInt16LE(offset))); offset += 2; break;
      case 'i': values.push(fromF(be ? buf.readInt32BE(offset) : buf.readInt32LE(offset))); offset += 4; break;
      case 'I': values.push(fromF(be ? buf.readUInt32BE(offset) : buf.readUInt32LE(offset))); offset += 4; break;
      case 'f': values.push(fromF(be ? buf.readFloatBE(offset) : buf.readFloatLE(offset))); offset += 4; break;
      case 'd': values.push(fromF(be ? buf.readDoubleBE(offset) : buf.readDoubleLE(offset))); offset += 8; break;
    }
  }
  return values;
}

// ── Bitwise Operations (exact BigInt) ────────────────────────────────────

const BitwiseOps = {
  band: (a, b) => new Rational(BigInt(toI(a)) & BigInt(toI(b)), 1n),
  bor:  (a, b) => new Rational(BigInt(toI(a)) | BigInt(toI(b)), 1n),
  bxor: (a, b) => new Rational(BigInt(toI(a)) ^ BigInt(toI(b)), 1n),
  bnot: (a) => new Rational(~BigInt(toI(a)), 1n),
  shl:  (a, n) => new Rational(BigInt(toI(a)) << BigInt(toI(n)), 1n),
  shr:  (a, n) => new Rational(BigInt(toI(a)) >> BigInt(toI(n)), 1n),
  ushr: (a, n) => fromF((toI(a) >>> toI(n))),
  popcount: (a) => { let n = BigInt(toI(a)); if (n < 0n) n = -n; let c = 0; while (n > 0n) { c += Number(n & 1n); n >>= 1n; } return fromF(c); },
  clz32: (a) => fromF(Math.clz32(toI(a))),
  rotl32: (a, n) => { const v = toI(a) >>> 0, s = toI(n) & 31; return fromF(((v << s) | (v >>> (32 - s))) >>> 0); },
  rotr32: (a, n) => { const v = toI(a) >>> 0, s = toI(n) & 31; return fromF(((v >>> s) | (v << (32 - s))) >>> 0); },
};

// ── Module ───────────────────────────────────────────────────────────────

const SysModule = {
  // Buffer
  buffer: bi(a => new CuneBuffer(toI(a[0]) || 0)),
  buffer_from: bi(a => {
    if (typeof a[0] === 'string') return CuneBuffer.from(a[0]);
    if (Array.isArray(a[0])) return CuneBuffer.from(a[0]);
    return new CuneBuffer(0);
  }),
  from_hex: bi(a => CuneBuffer.fromHex(String(a[0]))),
  from_base64: bi(a => CuneBuffer.fromBase64(String(a[0]))),
  to_hex: bi(a => a[0]?.__buffer ? a[0].toHex() : ''),
  to_base64: bi(a => a[0]?.__buffer ? a[0].toBase64() : ''),
  to_bytes: bi(a => a[0]?.__buffer ? a[0].toBytes() : []),
  to_utf8: bi(a => a[0]?.__buffer ? a[0].toUTF8() : ''),
  buf_length: bi(a => a[0]?.__buffer ? fromF(a[0].length) : fromF(0)),
  buf_slice: bi(a => a[0]?.__buffer ? a[0].slice(toI(a[1]), toI(a[2])) : null),

  // Binary reads
  read_u8: bi(a => { if (!a[0]?.__buffer) return fromF(0); return fromF(a[0].readU8()); }),
  read_u16le: bi(a => a[0]?.__buffer ? fromF(a[0].readU16LE()) : fromF(0)),
  read_u16be: bi(a => a[0]?.__buffer ? fromF(a[0].readU16BE()) : fromF(0)),
  read_u32le: bi(a => a[0]?.__buffer ? fromF(a[0].readU32LE()) : fromF(0)),
  read_u32be: bi(a => a[0]?.__buffer ? fromF(a[0].readU32BE()) : fromF(0)),
  read_f64le: bi(a => a[0]?.__buffer ? fromF(a[0].readF64LE()) : fromF(0)),
  read_f64be: bi(a => a[0]?.__buffer ? fromF(a[0].readF64BE()) : fromF(0)),
  seek: bi(a => { if (a[0]?.__buffer) a[0].seek(toI(a[1])); return a[0]; }),

  // Binary file I/O
  read_binary: bi(a => { try { return CuneBuffer.from(fs.readFileSync(String(a[0]))); } catch(e) { return null; } }),
  write_binary: bi(a => { try { if (a[1]?.__buffer) fs.writeFileSync(String(a[0]), a[1].buf); return true; } catch(e) { return false; } }),

  // Struct pack/unpack
  pack: bi(a => structPack(String(a[0]), a[1] || [])),
  unpack: bi(a => structUnpack(String(a[0]), a[1])),
  pack_size: bi(a => fromF(structSize(String(a[0])))),

  // Bitwise
  band: bi(a => BitwiseOps.band(a[0], a[1])),
  bor: bi(a => BitwiseOps.bor(a[0], a[1])),
  bxor: bi(a => BitwiseOps.bxor(a[0], a[1])),
  bnot: bi(a => BitwiseOps.bnot(a[0])),
  shl: bi(a => BitwiseOps.shl(a[0], a[1])),
  shr: bi(a => BitwiseOps.shr(a[0], a[1])),
  popcount: bi(a => BitwiseOps.popcount(a[0])),
  clz32: bi(a => BitwiseOps.clz32(a[0])),
  rotl32: bi(a => BitwiseOps.rotl32(a[0], a[1])),
  rotr32: bi(a => BitwiseOps.rotr32(a[0], a[1])),

  // Endianness detection
  is_little_endian: bi(() => { const b = new ArrayBuffer(2); new DataView(b).setInt16(0, 1, true); return new Int16Array(b)[0] === 1; }),

  // v1.2: CRC32 checksum
  crc32: bi(a => {
    const data = a[0]?.__buffer ? a[0].buf : Buffer.from(String(a[0]), 'utf8');
    let crc = 0xFFFFFFFF;
    for (const byte of data) {
      crc ^= byte;
      for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
    }
    return fromF((crc ^ 0xFFFFFFFF) >>> 0);
  }),

  // v1.2: Endian conversion
  swap16: bi(a => { const v = toI(a[0]) & 0xFFFF; return fromF(((v & 0xFF) << 8) | ((v >> 8) & 0xFF)); }),
  swap32: bi(a => {
    const v = toI(a[0]) >>> 0;
    return fromF((((v & 0xFF) << 24) | ((v & 0xFF00) << 8) | ((v >> 8) & 0xFF00) | ((v >> 24) & 0xFF)) >>> 0);
  }),

  // v1.2: Bit field extraction
  bit_get: bi(a => fromF((toI(a[0]) >> toI(a[1])) & 1)),
  bit_set: bi(a => fromF(toI(a[0]) | (1 << toI(a[1])))),
  bit_clear: bi(a => fromF(toI(a[0]) & ~(1 << toI(a[1])))),
  bit_range: bi(a => {
    const v = toI(a[0]), lo = toI(a[1]), hi = toI(a[2]);
    const mask = ((1 << (hi - lo + 1)) - 1) << lo;
    return fromF((v & mask) >> lo);
  }),

  // v1.2: Memory view — interpret buffer region as typed array
  view_f64: bi(a => {
    if (!a[0]?.__buffer) return [];
    const buf = a[0].buf;
    const result = [];
    for (let i = 0; i + 8 <= buf.length; i += 8) result.push(fromF(buf.readDoubleLE(i)));
    return result;
  }),
  view_i32: bi(a => {
    if (!a[0]?.__buffer) return [];
    const buf = a[0].buf;
    const result = [];
    for (let i = 0; i + 4 <= buf.length; i += 4) result.push(fromF(buf.readInt32LE(i)));
    return result;
  }),

  // v1.2: Byte-level comparison
  buf_eq: bi(a => {
    if (!a[0]?.__buffer || !a[1]?.__buffer) return false;
    return a[0].buf.equals(a[1].buf);
  }),
  buf_concat: bi(a => {
    const bufs = (Array.isArray(a[0]) ? a[0] : [a[0], a[1]]).filter(b => b?.__buffer).map(b => b.buf);
    return CuneBuffer.from(Buffer.concat(bufs));
  }),
};

module.exports = { SysModule, CuneBuffer, structPack, structUnpack, BitwiseOps };
