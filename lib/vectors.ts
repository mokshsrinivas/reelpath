/** Small dense-vector helpers. Pure; used by scoring and the embedding client. */

export type Vec = Float32Array | number[];

export function dot(a: Vec, b: Vec): number {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

export function magnitude(a: Vec): number {
  return Math.sqrt(dot(a, a));
}

export function normalize(a: Vec): Float32Array {
  const m = magnitude(a);
  const out = new Float32Array(a.length);
  if (m === 0) return out;
  for (let i = 0; i < a.length; i++) out[i] = a[i] / m;
  return out;
}

export function cosine(a: Vec, b: Vec): number {
  const d = magnitude(a) * magnitude(b);
  return d === 0 ? 0 : dot(a, b) / d;
}

/** Σ wᵢ·vᵢ (vectors must share a dimension). */
export function weightedSum(items: { vec: Vec; weight: number }[], dims: number): Float32Array {
  const out = new Float32Array(dims);
  for (const { vec, weight } of items) for (let i = 0; i < dims; i++) out[i] += weight * vec[i];
  return out;
}
