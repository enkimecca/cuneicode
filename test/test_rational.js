'use strict';
const { Rational } = require('../lib/rational');

let passed = 0, failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch(e) {
    console.log(`  ❌ ${name}: ${e.message}`);
    failed++;
  }
}

function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function eq(a, b, msg) { assert(a === b, `${msg || ''} expected ${b}, got ${a}`); }

console.log('𒀭 Rational Number Tests\n');

console.log('Construction:');
test('from integer', () => { const r = Rational.of(42); eq(r.n, 42n); eq(r.d, 1n); });
test('from fraction', () => { const r = Rational.of(3, 4); eq(r.n, 3n); eq(r.d, 4n); });
test('auto-reduce', () => { const r = Rational.of(6, 8); eq(r.n, 3n); eq(r.d, 4n); });
test('negative', () => { const r = Rational.of(-5, 3); eq(r.n, -5n); eq(r.d, 3n); });
test('neg denom', () => { const r = Rational.of(5, -3); eq(r.n, -5n); eq(r.d, 3n); });
test('from float', () => { const r = new Rational(3.14); eq(r.n, 157n); eq(r.d, 50n); });
test('from sexa', () => { const r = Rational.fromSexagesimal('1;30'); eq(r.toFloat(), 1.5); });
test('zero', () => { const r = Rational.of(0); assert(r.isZero()); });

console.log('\nArithmetic:');
test('add', () => { eq(Rational.of(1,3).add(Rational.of(1,6)).toString(), '0.5'); });
test('sub', () => { eq(Rational.of(3,4).sub(Rational.of(1,4)).toString(), '0.5'); });
test('mul', () => { eq(Rational.of(2,3).mul(Rational.of(3,5)).toString(), '0.4'); });
test('div', () => { eq(Rational.of(2,3).div(Rational.of(4,5)).toString(), '5/6'); });
test('div by zero', () => { try { Rational.of(1).div(Rational.of(0)); assert(false); } catch(e) { assert(e.message.includes('void')); }});
test('mod', () => { eq(Rational.of(7).mod(Rational.of(3)).toString(), '1'); });
test('pow int', () => { eq(Rational.of(2).pow(Rational.of(10)).toString(), '1024'); });
test('pow neg', () => { eq(Rational.of(2).pow(Rational.of(-1)).toString(), '0.5'); });
test('neg', () => { eq(Rational.of(5).neg().toString(), '-5'); });
test('abs', () => { eq(Rational.of(-5).abs().toString(), '5'); });
test('floor', () => { eq(Rational.of(7,3).floor().toString(), '2'); });
test('ceil', () => { eq(Rational.of(7,3).ceil().toString(), '3'); });
test('floor neg', () => { eq(Rational.of(-7,3).floor().toString(), '-3'); });

console.log('\nComparison:');
test('eq', () => { assert(Rational.of(1,2).eq(Rational.of(2,4))); });
test('neq', () => { assert(Rational.of(1,2).neq(Rational.of(1,3))); });
test('lt', () => { assert(Rational.of(1,3).lt(Rational.of(1,2))); });
test('gt', () => { assert(Rational.of(2,3).gt(Rational.of(1,2))); });
test('lte', () => { assert(Rational.of(1,2).lte(Rational.of(1,2))); });

console.log('\nBabylonian:');
test('regular 12', () => { assert(Rational.of(1,12).isRegular()); });
test('regular 60', () => { assert(Rational.of(1,60).isRegular()); });
test('irregular 7', () => { assert(!Rational.of(1,7).isRegular()); });
test('irregular 11', () => { assert(!Rational.of(1,11).isRegular()); });
test('reciprocal 12', () => { eq(Rational.of(12).reciprocal60().toString(), '5'); });
test('reciprocal 8', () => { eq(Rational.of(8).reciprocal60().toString(), '7.5'); });

console.log('\nSexagesimal:');
test('1;30 = 1.5', () => { const r = Rational.fromSexagesimal('1;30'); assert(r.eq(Rational.of(3,2))); });
test('1;24,51,10 (ROOT2)', () => { 
  const r = Rational.fromSexagesimal('1;24,51,10');
  assert(r.eq(Rational.of(30547, 21600)));
});
test('display regular', () => { 
  const r = Rational.of(3, 2);
  eq(r.toSexagesimal(), '1;30');
});
test('display integer', () => { eq(Rational.of(42).toSexagesimal(), '42'); });

console.log('\nSacred Constants:');
test('SHAR', () => { eq(Rational.SHAR.toString(), '60'); });
test('SAR', () => { eq(Rational.SAR.toString(), '3600'); });
// v1.1: ROOT2 is now the continued-fraction convergent 886731088897/627013566048
// — matches Math.sqrt(2) exactly at 64-bit float precision.
test('ROOT2 exact', () => { eq(Rational.ROOT2.n, 886731088897n); eq(Rational.ROOT2.d, 627013566048n); });
test('ROOT2 float accuracy', () => {
  const got = Number(Rational.ROOT2.n) / Number(Rational.ROOT2.d);
  assert(Math.abs(got - Math.sqrt(2)) < 1e-15);
});
test('ROOT2 sexagesimal prefix', () => {
  // New ROOT2 starts with 1;24,51,10,... (Babylonian scribes knew this prefix)
  assert(Rational.ROOT2.toSexagesimal(3).startsWith('1;24,51,10'));
});
// v1.1: PI is now a 40-decimal-digit BigInt convergent, not the Babylonian 25/8.
test('PI float accuracy', () => {
  const got = Number(Rational.PI.n) / Number(Rational.PI.d);
  assert(Math.abs(got - Math.PI) < 1e-14);
});
test('PI regular', () => { assert(Rational.PI.isRegular()); });

console.log('\nString Output:');
test('integer', () => { eq(Rational.of(42).toString(), '42'); });
test('half', () => { eq(Rational.of(1,2).toString(), '0.5'); });
test('third', () => { eq(Rational.of(1,3).toString(), '1/3'); });
test('quarter', () => { eq(Rational.of(1,4).toString(), '0.25'); });
test('display fraction', () => { eq(Rational.of(1,7).display(), '1/7'); });
test('display sexa', () => { eq(Rational.of(1,4).display(), '0;15'); });

console.log(`\n${'═'.repeat(40)}`);
console.log(`Results: ${passed} passed, ${failed} failed / ${passed + failed} total`);
console.log(`${'═'.repeat(40)}`);
process.exit(failed > 0 ? 1 : 0);
