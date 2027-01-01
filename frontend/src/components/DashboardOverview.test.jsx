import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import DashboardOverview from './DashboardOverview'

it('summarizes measured rows only and never mutates the dashboard order', () => {
  const data = {
    kichu_rank: [{ views: 8000 }, { views: null }, { views: 12000 }],
    kichu_rank_meta: { historical: true, item_count: 100 },
    hot_videos: [{ views: 100000 }, { views: 99999 }, { views: null }],
    hot_memes: [{ keyword: '测试梗', video_count: 7, submission_trend: {
      window_start: 0, data_as_of: 86400 * 3, daily_series: [0,2,1,0,null,null,null],
    } }],
    danmaku_words: Object.freeze([{ word: '第二', count: 88 }, { word: '最高', count: 120 }]),
  }
  render(<DashboardOverview data={data} />)
  const [rank, meme, potential, word] = screen.getAllByRole('link')
  expect(rank).toHaveTextContent('2 万')
  expect(rank).toHaveTextContent('历史榜 2 部作品有数据')
  expect(meme).toHaveTextContent('测试梗')
  expect(within(meme).getByRole('img')).toHaveAccessibleName('已观测 4 天投稿量 0、2、1、0')
  expect(potential).toHaveTextContent('1 部')
  expect(potential).toHaveTextContent('50%')
  expect(word).toHaveTextContent('最高出现 120 次')
})

it('keeps missing values distinct from measured zero on refresh', () => {
  const { rerender } = render(<DashboardOverview data={{}} />)
  expect(screen.getAllByText('—')).toHaveLength(4)
  expect(screen.queryByRole('img')).toBeNull()
  rerender(<DashboardOverview data={{
    kichu_rank: [{ views: 0 }], hot_videos: [{ views: 0 }],
    last_updated: '2027-01-01 02:30:00',
  }} />)
  const [rank, , potential] = screen.getAllByRole('link')
  expect(within(rank).getByText('0')).toBeVisible()
  expect(potential).toHaveTextContent('0 部')
  expect(within(potential).getByText('0%')).toBeVisible()
  expect(screen.getByText('更新于 2027-01-01 02:30')).toBeVisible()
})

it('exposes real URLs and delegates normal clicks to public navigation', async () => {
  const navigate = vi.fn()
  const user = userEvent.setup()
  render(<DashboardOverview data={{}} onNavigate={navigate} />)
  const links = screen.getAllByRole('link')
  expect(links.map(link => link.getAttribute('href'))).toEqual([
    '/rankings/kichu', '/memes', '/rankings/potential', '/insights/discussion',
  ])
  for (const link of links) await user.click(link)
  expect(navigate.mock.calls.flat()).toEqual(['kichu-rank', 'memes', 'videos', 'danmaku'])
})

it('opens exact totals outside the navigation link and dismisses on Escape or focus change', async () => {
  const user = userEvent.setup()
  const navigate = vi.fn()
  const rank = Array.from({ length: 6 }, (_, i) => ({ title: '作品' + (i + 1), views: 12501 }))
  render(<DashboardOverview data={{ kichu_rank: rank }} onNavigate={navigate} />)
  const info = screen.getByRole('button', { name: '鬼畜榜累计播放说明' })
  await user.click(info)
  const panel = screen.getByRole('region', { name: '鬼畜榜累计播放明细' })
  expect(panel).toHaveTextContent('75,006 次')
  expect(within(panel).getAllByRole('listitem')).toHaveLength(5)
  expect(panel).not.toHaveTextContent('作品6')
  await user.keyboard('{Escape}')
  expect(info).toHaveFocus()
  expect(info).toHaveAttribute('aria-expanded', 'false')
  await user.keyboard('{Enter}')
  expect(info).toHaveAttribute('aria-expanded', 'true')
  await user.tab()
  expect(info).toHaveAttribute('aria-expanded', 'false')
  expect(navigate).not.toHaveBeenCalled()
})

it('keeps unknown days out of details and updates the open panel with the current snapshot', async () => {
  const user = userEvent.setup()
  const trend = { window_start: 0, data_as_of: 86400, daily_series: [1,0,null,null,null,null,null] }
  const { rerender } = render(<DashboardOverview data={{ hot_memes: [{ keyword: '热梗', submission_trend: trend }] }} />)
  await user.click(screen.getByRole('button', { name: '热梗榜首说明' }))
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  expect(screen.getByText('0 部')).toBeVisible()
  rerender(<DashboardOverview data={{ hot_memes: [] }} />)
  expect(screen.queryByRole('listitem')).toBeNull()
  expect(screen.getByText('暂无连续投稿数据。')).toBeVisible()
  await user.click(document.body)
  expect(screen.queryByText('暂无连续投稿数据。')).toBeNull()
})
