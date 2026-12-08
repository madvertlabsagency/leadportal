import { normalizeText } from "./normalize";

/**
 * 64-bit SimHash over words and word pairs. Near-identical texts (reposts, cross-posts, small
 * edits) land within ~6 bits of each other while different posts on the same topic are 15+ bits
 * apart (calibrated in pipeline.test.ts); the database compares with bit_count(a # b).
 * Returned as a signed 64-bit decimal string, because Postgres `bigint` is signed and JSON
 * numbers cannot hold 64 bits exactly.
 */

const FNV_OFFSET = BigInt("0xcbf29ce484222325");
const FNV_PRIME = BigInt("0x100000001b3");
const MASK = (BigInt(1) << BigInt(64)) - BigInt(1);
const encoder = new TextEncoder();

export function fnv1a64(input: string): bigint {
  let hash = FNV_OFFSET;
  for (const byte of encoder.encode(input)) {
    hash ^= BigInt(byte);
    hash = (hash * FNV_PRIME) & MASK;
  }
  return hash;
}

/** Bits that may differ for two texts to count as the same post (mirrors find_similar_signal's default). */
export const SIMHASH_MAX_DISTANCE = 6;
/** Minimum words before a SimHash is meaningful. */
export const SIMHASH_MIN_WORDS = 8;

export function simhash64(...parts: (string | null | undefined)[]): bigint | null {
  const words = normalizeText(...parts).split(" ").filter(Boolean);
  if (words.length < SIMHASH_MIN_WORDS) return null;

  const weights = new Array<number>(64).fill(0);
  const features: string[] = [...words];
  for (let i = 0; i + 1 < words.length; i++) features.push(`${words[i]} ${words[i + 1]}`);
  for (const feature of features) {
    const hash = fnv1a64(feature);
    for (let bit = 0; bit < 64; bit++) {
      weights[bit] += (hash >> BigInt(bit)) & BigInt(1) ? 1 : -1;
    }
  }
  let result = BigInt(0);
  for (let bit = 0; bit < 64; bit++) {
    if (weights[bit] > 0) result |= BigInt(1) << BigInt(bit);
  }
  return BigInt.asIntN(64, result);
}

export function simhashString(...parts: (string | null | undefined)[]): string | null {
  const value = simhash64(...parts);
  return value === null ? null : value.toString();
}

export function hammingDistance(a: bigint, b: bigint): number {
  let x = BigInt.asUintN(64, a ^ b);
  let count = 0;
  while (x > BigInt(0)) {
    x &= x - BigInt(1);
    count++;
  }
  return count;
}
