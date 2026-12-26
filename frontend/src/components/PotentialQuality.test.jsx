import { fireEvent, render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import PotentialQuality from './PotentialQuality'
import { api } from '../utils/api'

vi.mock('./EChart', () => ({ default: () => null }))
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
  fireEvent.click(screen.getByText('留档质量'))
  expect(screen.getByText(/七天留档核对/)).toBeInTheDocument()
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

it('explores observed scores without filling seats or enabling complete diagnostics', async () => {
  const data = {...result.data, k:5, exploration:{total:10, valid:8, top_valid:4, random:.5, groups:[],
    growth:{ rho:.7, bounds:[.2,.6] }, delta:{ rho:0, bounds:[.4,.8] }},
    items:[{rank:1, bvid:'BVdemo', score:85, title:'测试候选', inputs:{}, task:{}, status:'valid', result:{growth:1,delta:100}}]}
  api.potentialWeek.mockResolvedValue(week)
  api.potentialReport.mockResolvedValue({ success:true, data })
  render(<PotentialQuality/>)
  expect(await screen.findByText('0.700')).toBeInTheDocument()
  expect(screen.getByText('0.000')).toBeInTheDocument()
  expect(screen.getByText('20.0% – 60.0%')).toBeInTheDocument()
  expect(screen.getByText(/全池随机基线 50.0%/)).toBeInTheDocument()
  const scale = screen.getByRole('button',{name:'对数轴'})
  fireEvent.click(scale)
  expect(scale).toHaveAttribute('aria-pressed', 'false')
  fireEvent.click(screen.getByRole('button',{name:'播放增量'}))
  expect(screen.getByText('40.0% – 80.0%')).toBeInTheDocument()
  expect(screen.getByText(/仅在正式批次/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:/#1 · 85 分/}))
  expect(screen.getByText(/#1 · 85 分 · 100/)).toBeInTheDocument()
  fireEvent.change(screen.getByRole('searchbox'), {target:{value:'missing'}})
  expect(screen.getByText('候选明细 · 0 条')).toBeInTheDocument()
})
