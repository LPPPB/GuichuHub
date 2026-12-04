import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

vi.mock('./EChart', () => ({ default: () => null }))
vi.mock('../utils/api', () => ({
  api: {
    getPublishHabits: vi.fn().mockResolvedValue({ success: false }),
    getFollowerGrowth: vi.fn().mockResolvedValue({ success: false }),
    getUpTrendsHotGrowth: vi.fn().mockResolvedValue({ success: false }),
    getCalendarRecent: vi.fn().mockResolvedValue({ success: false }),
    upTrendsCheck: vi.fn().mockResolvedValue({ has_list: true }),
    upTrendsAnalysis: vi.fn().mockResolvedValue({
      success: true,
      data: {
        created_at: 1_780_000_000,
        tracked_up_count: 1,
        up_details: [],
        analysis: {
          summary: {
            total_ups: 1,
            pool_total_videos: 2,
            pool_total_views: 300,
            pool_avg_views_per_video: 150,
          },
        },
      },
    }),
    upTrendsHistory: vi.fn().mockResolvedValue({ success: true, data: { batches: [] } }),
  },
}))

import { api } from '../utils/api'
import UpTrends from './UpTrends'

describe('UP 主动态页面表面层级', () => {
  it('环境装饰被限制在首屏卡片内部，不在页面根节点另铺一层背景', async () => {
    render(<UpTrends formatNumber={String} isAdmin={false} />)

    await screen.findByRole('heading', { name: 'UP主动态', level: 1 })
    await screen.findByRole('button', { name: '增长率' })
    const header = screen.getByRole('heading', {name: 'UP主动态', level: 1}).closest('section')
    const pageRoot = header.parentElement
    const pageLevelDecorations = [...pageRoot.children]
      .filter((element) => element !== header && element.getAttribute('aria-hidden') === 'true')

    expect(pageLevelDecorations).toHaveLength(0)
  })

  it('切换后采用对应榜单、主指标和条长', async () => {
    const first = { bvid: 'A', title: '增量第一', url: '/A', growth_views: 500, growth_rate: 50,
      prev_views: 1000, speed: 250, hours: 2, latest_ts: 200000, pub_date: 199000 }
    const second = { ...first, bvid: 'B', title: '新进增长率榜', growth_views: 10, growth_rate: 1000,
      prev_views: 1, speed: 5, pub_date: 1000 }
    api.getUpTrendsHotGrowth.mockImplementation(async (_days, _limit, mode) => ({
      success: true, data: mode === 'growth_views' ? [first] : [second, first],
    }))
    render(<UpTrends formatNumber={String} isAdmin={false} />)
    const row = (await screen.findByText('增量第一')).closest('a')
    expect(row.querySelector('.font-bold.text-green-600')).toHaveTextContent('+500')
    expect(row).toHaveTextContent('发布未满 24 小时')
    const toggle = screen.getByRole('button', { name: '增长率' })
    fireEvent.click(toggle)
    const winner = (await screen.findByText('新进增长率榜')).closest('a')
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(winner.querySelector('.font-bold.text-green-600')).toHaveTextContent('+1000%')
    expect(winner).not.toHaveTextContent('发布未满')
    expect(winner).toHaveTextContent('+10 播放 · 5/时')
    expect(screen.getByText('增量第一').closest('a').querySelector('[style]')).toHaveStyle({ width: '5%' })
    fireEvent.click(screen.getByRole('button', { name: '播放增量' }))
    await screen.findByText('增量第一')
    expect(screen.queryByText('新进增长率榜')).toBeNull()
  })
})
