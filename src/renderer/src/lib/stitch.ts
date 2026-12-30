// Find the vertical displacement by matching sampled RGB rows in the overlap.
// Reject stationary, blank, and ambiguous repeated patterns.
export function displacement(a: Uint8ClampedArray, b: Uint8ClampedArray, w: number, h: number): number {
  let best = Infinity,
    second = Infinity,
    offset = 0
  const scores: number[] = []
  for (let d = 0; d <= h * 0.8; d++) {
    let error = 0,
      count = 0,
      contrast = 0
    const step = Math.max(1, Math.floor((h - d) / 80))
    for (let y = 1; y < h - d; y += step) {
      for (let x = 2; x < w - 2; x++) {
        const i = (y * w + x) * 4,
          j = i + d * w * 4
        error += Math.abs(a[j] - b[i]) + Math.abs(a[j + 1] - b[i + 1]) + Math.abs(a[j + 2] - b[i + 2])
        contrast += Math.abs(b[i + 1] - b[i + 1 - 4 * w])
        count++
      }
    }
    const score = contrast > count * 0.35 ? error / (3 * count) : Infinity
    scores.push(score)
    if (score < best) {
      best = score
      offset = d
    }
  }
  scores.forEach((score, i) => {
    if (Math.abs(i - offset) > 2) second = Math.min(second, score)
  })
  return offset > 2 && best < 7 && best + 0.15 < second ? offset : 0
}
