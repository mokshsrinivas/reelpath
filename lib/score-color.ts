/** Color for a 0–100 match score (teal = strong, violet = good, gray = weak). */
export function scoreColor(score: number): string {
  if (score >= 75) return "#4fd1c5";
  if (score >= 50) return "#8b7cff";
  return "#8a90a6";
}
