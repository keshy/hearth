// Transcendental functions that give bit-identical results in every JavaScript engine.
//
// Math.sin, Math.exp, Math.pow and friends are only required to be approximately right, and V8
// (Chrome, Android) and JavaScriptCore (Safari, every iOS browser) round them differently in the
// last bit. Online matches replay the same deterministic sim on two devices, so one stray bit
// in a ball's flight can turn a catch into a drop on one screen only. These are built from
// + - * / alone, which IEEE 754 rounds the same everywhere. Accuracy is within a few ulps.

const PI = 3.141592653589793;
const HALF_PI = 1.5707963267948966;
// pi/2 split so k * HALF_PI_HI is exact for the k the sim ever needs (Cody–Waite reduction).
const HALF_PI_HI = 1.5707963267341256;
const HALF_PI_LO = 6.077100506506192e-11;
const LN2_HI = 0.6931471803691238;
const LN2_LO = 1.9082149292705877e-10;
const INV_LN2 = 1.4426950408889634;
const SQRT_HALF = 0.7071067811865476;

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
const HI = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1 ? 1 : 0;

/** x * 2^k exactly (for finite, normal results). */
function scale2(x, k) {
  while (k > 1000) { x *= 2 ** 1000; k -= 1000; }
  while (k < -1000) { x *= 2 ** -1000; k += 1000; }
  f64[0] = 1;
  u32[HI] = ((k + 1023) << 20) >>> 0;
  u32[1 - HI] = 0;
  return x * f64[0];
}

function sinPoly(r) {
  const z = r * r;
  return r + r * z * (-1 / 6 + z * (1 / 120 + z * (-1 / 5040 + z * (1 / 362880 + z * (-1 / 39916800 + z * (1 / 6227020800 + z * (-1 / 1307674368000)))))));
}

function cosPoly(r) {
  const z = r * r;
  return 1 + z * (-1 / 2 + z * (1 / 24 + z * (-1 / 720 + z * (1 / 40320 + z * (-1 / 3628800 + z * (1 / 479001600 + z * (-1 / 87178291200)))))));
}

/** Reduces x to r in [-pi/4, pi/4] with x = k * pi/2 + r; returns [k mod 4, r]. */
function reduce(x) {
  const k = Math.round(x / HALF_PI);
  const r = (x - k * HALF_PI_HI) - k * HALF_PI_LO;
  return [((k % 4) + 4) % 4, r];
}

function atanCore(x) {
  // |x| <= 1. Halve the angle twice (atan x = 2 atan(x / (1 + sqrt(1 + x^2)))) so the series converges fast.
  let a = x, mult = 1;
  for (let i = 0; i < 2; i++) {
    a = a / (1 + Math.sqrt(1 + a * a));
    mult *= 2;
  }
  const z = a * a;
  let s = 0;
  for (let n = 21; n >= 1; n -= 2) s = 1 / n - z * s;
  return mult * a * s;
}

export const DetMath = {
  sin(x) {
    if (!Number.isFinite(x)) return NaN;
    const [q, r] = reduce(x);
    return q === 0 ? sinPoly(r) : q === 1 ? cosPoly(r) : q === 2 ? -sinPoly(r) : -cosPoly(r);
  },

  cos(x) {
    if (!Number.isFinite(x)) return NaN;
    const [q, r] = reduce(x);
    return q === 0 ? cosPoly(r) : q === 1 ? -sinPoly(r) : q === 2 ? -cosPoly(r) : sinPoly(r);
  },

  atan(x) {
    if (Number.isNaN(x)) return NaN;
    if (x > 1) return HALF_PI - atanCore(1 / x);
    if (x < -1) return -HALF_PI - atanCore(1 / x);
    return atanCore(x);
  },

  atan2(y, x) {
    if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
    if (x === 0 && y === 0) return 0;
    if (x > 0) return DetMath.atan(y / x);
    if (x < 0) return y >= 0 ? DetMath.atan(y / x) + PI : DetMath.atan(y / x) - PI;
    return y > 0 ? HALF_PI : -HALF_PI;
  },

  exp(x) {
    if (Number.isNaN(x)) return NaN;
    if (x > 709.7) return Infinity;
    if (x < -745) return 0;
    const k = Math.round(x * INV_LN2);
    const r = (x - k * LN2_HI) - k * LN2_LO;
    // Taylor series of e^r for |r| <= ln2 / 2.
    let s = 1;
    for (let n = 17; n >= 1; n--) s = 1 + (r * s) / n;
    return scale2(s, k);
  },

  log(x) {
    if (Number.isNaN(x) || x < 0) return NaN;
    if (x === 0) return -Infinity;
    if (x === Infinity) return Infinity;
    // x = m * 2^e with m in [sqrt(1/2), sqrt(2)).
    let e = 0;
    let m = x;
    if (m < 2 ** -1000) { m *= 2 ** 1000; e -= 1000; }
    f64[0] = m;
    e += ((u32[HI] >>> 20) & 0x7ff) - 1023;
    u32[HI] = (u32[HI] & 0x800fffff) | (1023 << 20);
    m = f64[0];
    if (m < SQRT_HALF * 2 && m >= SQRT_HALF) { /* in range */ } else if (m >= SQRT_HALF * 2) { m /= 2; e++; }
    if (m < SQRT_HALF) { m *= 2; e--; }
    // log m = 2 atanh(s), s = (m - 1) / (m + 1), |s| < 0.172.
    const s = (m - 1) / (m + 1);
    const z = s * s;
    let t = 0;
    for (let n = 27; n >= 1; n -= 2) t = 1 / n + z * t;
    return e * LN2_HI + (2 * s * t + e * LN2_LO);
  },

  /** x^y for x >= 0 (all the sim needs); integer powers are exact products. */
  pow(x, y) {
    if (Number.isInteger(y) && Math.abs(y) <= 64) return DetMath.ipow(x, y);
    if (x === 0) return y > 0 ? 0 : Infinity;
    if (x < 0) return NaN;
    return DetMath.exp(y * DetMath.log(x));
  },

  /** x^n by repeated squaring (n an integer). */
  ipow(x, n) {
    if (n < 0) return 1 / DetMath.ipow(x, -n);
    let result = 1, b = x;
    while (n > 0) {
      if (n & 1) result *= b;
      b *= b;
      n >>= 1;
    }
    return result;
  },
};
