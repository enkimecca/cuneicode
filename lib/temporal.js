'use strict';

/**
 * Cuneicode Temporal Types — v2.0
 *
 * Immutable date/time types inspired by Java's java.time and TC39 Temporal.
 * All operations return new instances. No mutation.
 *
 * Types:
 *   Instant  — a point in time (millisecond precision)
 *   Period   — a duration (days, hours, minutes, seconds, millis)
 *   DateRange — an interval between two Instants
 *
 * Usage:
 *   mark now = Temporal.now()
 *   mark tomorrow = now.add(Temporal.days(1))
 *   inscribe Temporal.format(tomorrow, "YYYY-MM-DD")
 */

const { Rational } = require('./rational');
const bi = (fn) => ({ __builtin: true, fn });
const fromF = (f) => new Rational(typeof f === 'number' ? f : 0);

class Instant {
  constructor(timestamp) {
    this.__instant = true;
    this.timestamp = timestamp instanceof Date ? timestamp.getTime()
      : (typeof timestamp === 'number' ? timestamp : Date.now());
  }

  add(period) {
    if (period instanceof Period) return new Instant(this.timestamp + period.millis);
    if (typeof period === 'number') return new Instant(this.timestamp + period);
    return this;
  }

  sub(other) {
    if (other instanceof Instant) return new Period(this.timestamp - other.timestamp);
    if (other instanceof Period) return new Instant(this.timestamp - other.millis);
    return this;
  }

  eq(o) { return o instanceof Instant && this.timestamp === o.timestamp; }
  lt(o) { return o instanceof Instant && this.timestamp < o.timestamp; }
  gt(o) { return o instanceof Instant && this.timestamp > o.timestamp; }
  lte(o) { return this.lt(o) || this.eq(o); }
  gte(o) { return this.gt(o) || this.eq(o); }

  toDate() { return new Date(this.timestamp); }
  toISO() { return new Date(this.timestamp).toISOString(); }
  toEpoch() { return Math.floor(this.timestamp / 1000); }
  toEpochMillis() { return this.timestamp; }

  year() { return new Date(this.timestamp).getFullYear(); }
  month() { return new Date(this.timestamp).getMonth() + 1; }
  day() { return new Date(this.timestamp).getDate(); }
  hour() { return new Date(this.timestamp).getHours(); }
  minute() { return new Date(this.timestamp).getMinutes(); }
  second() { return new Date(this.timestamp).getSeconds(); }
  dayOfWeek() { return new Date(this.timestamp).getDay(); }

  format(fmt) {
    const d = new Date(this.timestamp);
    return fmt
      .replace('YYYY', d.getFullYear())
      .replace('MM', String(d.getMonth() + 1).padStart(2, '0'))
      .replace('DD', String(d.getDate()).padStart(2, '0'))
      .replace('HH', String(d.getHours()).padStart(2, '0'))
      .replace('mm', String(d.getMinutes()).padStart(2, '0'))
      .replace('ss', String(d.getSeconds()).padStart(2, '0'));
  }

  toString() { return this.toISO(); }
}

class Period {
  constructor(millis = 0) {
    this.__period = true;
    this.millis = typeof millis === 'number' ? millis : 0;
  }

  add(other) {
    if (other instanceof Period) return new Period(this.millis + other.millis);
    return new Period(this.millis + (typeof other === 'number' ? other : 0));
  }

  sub(other) {
    if (other instanceof Period) return new Period(this.millis - other.millis);
    return new Period(this.millis - (typeof other === 'number' ? other : 0));
  }

  mul(factor) { return new Period(this.millis * (typeof factor === 'number' ? factor : 1)); }

  toDays() { return this.millis / (24 * 60 * 60 * 1000); }
  toHours() { return this.millis / (60 * 60 * 1000); }
  toMinutes() { return this.millis / (60 * 1000); }
  toSeconds() { return this.millis / 1000; }
  toMillis() { return this.millis; }

  abs() { return new Period(Math.abs(this.millis)); }
  isZero() { return this.millis === 0; }
  isNegative() { return this.millis < 0; }

  toString() {
    const abs = Math.abs(this.millis);
    const d = Math.floor(abs / 86400000);
    const h = Math.floor((abs % 86400000) / 3600000);
    const m = Math.floor((abs % 3600000) / 60000);
    const s = Math.floor((abs % 60000) / 1000);
    const parts = [];
    if (d) parts.push(`${d}d`);
    if (h) parts.push(`${h}h`);
    if (m) parts.push(`${m}m`);
    if (s || parts.length === 0) parts.push(`${s}s`);
    return (this.millis < 0 ? '-' : '') + parts.join(' ');
  }

  static days(n) { return new Period(n * 24 * 60 * 60 * 1000); }
  static hours(n) { return new Period(n * 60 * 60 * 1000); }
  static minutes(n) { return new Period(n * 60 * 1000); }
  static seconds(n) { return new Period(n * 1000); }
  static millis(n) { return new Period(n); }
}

class DateRange {
  constructor(start, end) {
    this.__daterange = true;
    this.start = start instanceof Instant ? start : new Instant(start);
    this.end = end instanceof Instant ? end : new Instant(end);
  }

  contains(instant) {
    const ts = instant instanceof Instant ? instant.timestamp : instant;
    return ts >= this.start.timestamp && ts <= this.end.timestamp;
  }

  overlaps(other) {
    return this.start.timestamp <= other.end.timestamp && this.end.timestamp >= other.start.timestamp;
  }

  duration() { return new Period(this.end.timestamp - this.start.timestamp); }
  days() { return this.duration().toDays(); }

  toString() { return `[${this.start.toISO()} .. ${this.end.toISO()}]`; }
}

// ── Cuneicode Module ─────────────────────────────────────────────────────

const makeClay = (obj) => { const m = new Map(); for (const [k, v] of Object.entries(obj)) m.set(k, v); return { __clay: true, __data: m }; };

const TemporalModule = {
  now: bi(() => new Instant()),
  instant: bi(a => new Instant(a[0] instanceof Rational ? Number(a[0].n) / Number(a[0].d) * 1000 : Number(a[0]) || Date.now())),
  parse: bi(a => new Instant(new Date(String(a[0])).getTime())),
  epoch: bi(a => new Instant(Number(a[0]) * 1000)),

  // Period constructors
  days: bi(a => Period.days(Number(a[0]) || 0)),
  hours: bi(a => Period.hours(Number(a[0]) || 0)),
  minutes: bi(a => Period.minutes(Number(a[0]) || 0)),
  seconds: bi(a => Period.seconds(Number(a[0]) || 0)),

  // Operations
  add: bi(a => { if (a[0]?.__instant) return a[0].add(a[1]); if (a[0]?.__period) return a[0].add(a[1]); return null; }),
  sub: bi(a => { if (a[0]?.__instant) return a[0].sub(a[1]); if (a[0]?.__period) return a[0].sub(a[1]); return null; }),
  diff: bi(a => { if (a[0]?.__instant && a[1]?.__instant) return a[0].sub(a[1]); return null; }),

  // Formatting
  format: bi(a => { if (a[0]?.__instant) return a[0].format(String(a[1] || 'YYYY-MM-DD HH:mm:ss')); return ''; }),
  to_iso: bi(a => a[0]?.__instant ? a[0].toISO() : ''),
  to_epoch: bi(a => a[0]?.__instant ? fromF(a[0].toEpoch()) : fromF(0)),

  // Extraction
  year: bi(a => a[0]?.__instant ? fromF(a[0].year()) : fromF(0)),
  month: bi(a => a[0]?.__instant ? fromF(a[0].month()) : fromF(0)),
  day: bi(a => a[0]?.__instant ? fromF(a[0].day()) : fromF(0)),
  hour: bi(a => a[0]?.__instant ? fromF(a[0].hour()) : fromF(0)),
  minute: bi(a => a[0]?.__instant ? fromF(a[0].minute()) : fromF(0)),
  day_of_week: bi(a => a[0]?.__instant ? fromF(a[0].dayOfWeek()) : fromF(0)),

  // DateRange
  range: bi(a => new DateRange(a[0], a[1])),
  contains: bi(a => a[0]?.__daterange ? a[0].contains(a[1]) : false),
  overlaps: bi(a => a[0]?.__daterange && a[1]?.__daterange ? a[0].overlaps(a[1]) : false),
  duration: bi(a => {
    if (a[0]?.__daterange) return a[0].duration();
    if (a[0]?.__period) return fromF(a[0].toMillis());
    return null;
  }),

  // Period introspection
  to_days: bi(a => a[0]?.__period ? fromF(a[0].toDays()) : fromF(0)),
  to_hours: bi(a => a[0]?.__period ? fromF(a[0].toHours()) : fromF(0)),
  to_minutes: bi(a => a[0]?.__period ? fromF(a[0].toMinutes()) : fromF(0)),
};

module.exports = { Instant, Period, DateRange, TemporalModule, Decimal: null };
