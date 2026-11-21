/** A source of random numbers in [0, 1). */
export type Random = () => number;

/** A seeded Random (mulberry32): the same seed gives the same sequence, so NPCs play reproducibly. */
export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number spread evenly between `min` and `max`. */
export function between(random: Random, min: number, max: number): number {
  return min + (max - min) * random();
}
