import { expect, it } from 'vitest'
import { trendCurve } from './trendLine'

it('passes through each observation without overshooting peaks or flat runs', () => {
  const values = [0, 1, 0, 1, 1, 0, 20, 21, 0]
  const { path, yAt } = trendCurve(values.map((y, i) => [i * 3, y]))
  expect(path.match(/C/g)).toHaveLength(values.length - 1)
  values.forEach((y, i) => {
    expect(yAt(i)).toBe(y)
    if (!i) return
    for (let j = 1; j < 100; j++) {
      const sample = yAt(i - j / 100)
      expect(sample).toBeGreaterThanOrEqual(Math.min(y, values[i - 1]))
      expect(sample).toBeLessThanOrEqual(Math.max(y, values[i - 1]))
    }
  })
})

it('keeps a single reading stationary and follows the cubic on return', () => {
  expect(trendCurve([[50, 10]]).path).toBe('M50,10')
  expect(trendCurve([[50, 10]]).yAt(0)).toBe(10)
  expect(trendCurve([[0, 0], [3, 8], [6, 0]]).yAt(0.5)).toBe(5)
})
