export const trendWidth = 1.5

export function trendLine(color, type = 'solid') {
  return {
    type: 'line',
    smooth: 0.32,
    lineStyle: { width: trendWidth, color, type, join: 'round' },
  }
}

// Equally spaced observations. A zero tangent at each reversal and a
// harmonic mean elsewhere keep each segment within its two measurements.
export function trendCurve(points) {
  const slopes = points.slice(1).map(([, y], i) => y - points[i][1])
  const tangent = points.map((_, i) => {
    const a = slopes[i - 1] ?? slopes[i]
    const b = slopes[i] ?? a
    return a * b > 0 ? 2 * a * b / (a + b) : 0
  })
  let path = 'M' + points[0]
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1]
    const [nextX, nextY] = points[i]
    const dx = (nextX - x) / 3
    path += ' C' + [x + dx, y + tangent[i - 1] / 3, nextX - dx, nextY - tangent[i] / 3, nextX, nextY]
  }

  // The returning cursor uses the same cubic as the stroke and fill.
  function yAt(position) {
    const i = Math.floor(position)
    const t = position - i
    const y = points[i][1]
    if (!t) return y
    return y + t * t * (3 - 2 * t) * slopes[i]
      + t * (1 - t) * ((1 - t) * tangent[i] - t * tangent[i + 1])
  }
  return { path, yAt }
}
