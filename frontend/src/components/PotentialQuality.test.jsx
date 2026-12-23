import { fireEvent, render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import PotentialQuality from './PotentialQuality'
import { api } from '../utils/api'

vi.mock('./BacktestPanel', () => ({ default: () => <div>旧面板</div> }))
vi.mock('../utils/api', () => ({ api: { potentialWeek: vi.fn(), potentialReport: vi.fn() } }))

const coverage = { total: 10, pending: 0, valid: 8, unknown: 2 }
const week = { success: true, data: {
  now: 1800604799, start: 1800000000, stop: 1800604800, slots: [{ slot: 1800001000, gap: true, attempts: [] }],
  summary: { eligible: 1, gaps: 1, top10: coverage, full_valid: 0, full_planned: 4 },
  budgets: [], batches: [{ batch_id: 'batch', official_slot: 1, qualified_count: 10 }],
} }
const result = { success: true, data: {
  batch: { batch_id: 'batch', flags: [] }, state: 'closed', horizon: 48,
  replay: { matched: true, public_match: true, public_count: 10 },
  coverage: Object.fromEntries(['top10','low5','pool','outside','low'].map(k => [k, coverage])),
  reasons: { missing: 2 }, items: [],
} }

it('keeps coverage visible without a spurious score and isolates legacy', async () => {
  api.potentialWeek.mockResolvedValue(week)
  api.potentialReport.mockResolvedValue(result)
  render(<PotentialQuality/>)
  expect(await screen.findByText(/仅在正式批次/)).toBeInTheDocument()
  expect(screen.getByText('8/10')).toBeInTheDocument()
  expect(screen.queryByText(/随机期望/)).toBeNull()
  fireEvent.click(screen.getByText('历史记录分诊断'))
  expect(screen.getByText('旧面板')).toBeInTheDocument()
  expect(screen.queryByText('8/10')).toBeNull()
})

it('drops a stale response on horizon change', async () => {
  let done
  api.potentialWeek.mockResolvedValue(week)
  api.potentialReport.mockReturnValueOnce(new Promise(resolve => { done = resolve }))
    .mockResolvedValueOnce({ success: false, message: '无权访问' })
  render(<PotentialQuality/>)
  fireEvent.click(await screen.findByRole('button', { name: '12h' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('无权访问')
  done(result)
  expect(await screen.findByRole('alert')).toHaveTextContent('无权访问')
  expect(api.potentialReport).toHaveBeenLastCalledWith('batch', 12, 10)
})
