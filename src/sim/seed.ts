function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), t | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SeededGlobalsOptions {
  seed: number;
  dateNowBase?: number;
}

export function withSeededGlobals<T>(options: SeededGlobalsOptions, fn: () => T): T {
  const { seed, dateNowBase = 1_700_000_000_000 } = options;
  const rand = mulberry32(seed);

  const originalRandom = Math.random;
  const originalDateNow = Date.now;
  let nowCounter = 0;

  Math.random = () => rand();
  Date.now = () => dateNowBase + nowCounter++;

  try {
    return fn();
  } finally {
    Math.random = originalRandom;
    Date.now = originalDateNow;
  }
}

