import { fireEvent, render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import BacktestPanel from './BacktestPanel'
import { api } from '../utils/api'

vi.mock('./EChart', () => ({ default: () => null }))
vi.mock('../utils/api', () => ({ api: {
  getDevBacktestBatches: vi.fn(), runDevBacktest: vi.fn(),
} }))

async function run(state) {
  api.getDevBacktestBatches.mockResolvedValue({ success: true, data: [{ ts: 100, count: 7, time: '15:00' }] })
  api.runDevBacktest.mockResolvedValue({ success: true, data: {
    meta: { state, source: 'legacy_recorded', top_n: 20, window_hours: 48,
      n_eligible: 7, n_scored: 7, n_with_followup: 5, n_in_target_window: 0, n_verified: 0,
      closes_at: 1798000000, min_hours: 6.5, max_hours: 8.5, median_hours: 8.5,
      reasons: ['K_NOT_SMALLER_THAN_POOL', 'INCOMPLETE_POOL'] },
    metrics: { spearman: null, hit_rate_growth: null }, legacy: { spearman: .2 },
    table: [], missing: [], scatter: [], buckets: [],
  } })
  render(<BacktestPanel />)
  await screen.findByText(/15:00/)
  fireEvent.click(screen.getByText('运行回测'))
  await screen.findByText(/有后续观测 5\/7/)
}

it('shows progress only until the endpoint closes', async () => {
  await run('observing')
  expect(screen.getByText('观察中')).toBeInTheDocument()
  expect(screen.getByText(/6.5～8.5/)).toBeInTheDocument()
  expect(screen.queryByText(/命中率/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByText('24h'))
  expect(screen.queryByText('观察中')).not.toBeInTheDocument()
})

it('keeps the requested K and distinguishes unavailable from zero', async () => {
  await run('closed')
  expect(screen.getByText(/命中率无区分度/)).toBeInTheDocument()
  expect(screen.getByText('Top 20 增速命中率')).toBeInTheDocument()
  expect(screen.queryByText(/^(0|100)(\.0)?%$/)).not.toBeInTheDocument()
  expect(screen.getAllByText('—')).toHaveLength(5)
})
