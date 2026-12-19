// Deterministic xorshift RNG. All sim randomness must come from here so a match replays
// identically from its seed and inputs. 64-bit state kept in a BigInt, same sequence as the C#.

const M64 = (1n << 64n) - 1n;

export class SimRandom {
  /** @param {number|bigint} seed */
  constructor(seed) {
    // SplitMix64 scramble: xorshift's first outputs are highly correlated for nearby seeds.
    let z = (BigInt.asUintN(64, BigInt(seed)) + 0x9E3779B97F4A7C15n) & M64;
    z = ((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n) & M64;
    z = ((z ^ (z >> 27n)) * 0x94D049BB133111EBn) & M64;
    z ^= z >> 31n;
    this._state = z === 0n ? 0x9E3779B97F4A7C15n : z;
  }

  nextULong() {
    let x = this._state;
    x ^= (x << 13n) & M64;
    x ^= x >> 7n;
    x ^= (x << 17n) & M64;
    this._state = x;
    return x;
  }

  /** Uniform in [0, 1). */
  nextFloat() { return Number(this.nextULong() >> 40n) / 16777216; }

  /** Float in [min, max). C# Range(float, float). */
  range(min, max) { return min + (max - min) * this.nextFloat(); }

  /** Integer in [minInclusive, maxExclusive). C# Range(int, int). */
  rangeInt(minInclusive, maxExclusive) {
    return minInclusive + Number(this.nextULong() % BigInt(maxExclusive - minInclusive));
  }

  chance(probability) { return this.nextFloat() < probability; }

  /** Approximately normal (mean 0, sd 1) via sum of uniforms. */
  nextGaussian() {
    let sum = 0;
    for (let i = 0; i < 6; i++) sum += this.nextFloat();
    return (sum - 3) * 1.41421356;
  }

  pick(items) { return items[this.rangeInt(0, items.length)]; }
}

/** Mixes seeds the way the C# does with ulong arithmetic (wraps at 64 bits). */
export function seedMix(a, mul, add) {
  return BigInt.asUintN(64, BigInt.asUintN(64, BigInt(a)) * BigInt(mul) + BigInt(add));
}

/** A fresh random 31-bit seed, like UnityEngine.Random.Range(1, int.MaxValue). */
export function randomSeed() {
  return 1 + Math.floor(Math.random() * 2147483646);
}
