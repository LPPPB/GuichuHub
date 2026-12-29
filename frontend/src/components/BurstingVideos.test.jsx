import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { api } from '../utils/api'
import BurstingVideos from './BurstingVideos'

vi.mock('../utils/api', () => ({ api: { getBurstingVideos: vi.fn() } }))

async function show(count) {
  const videos = Array.from({ length: count }, (_, i) => ({
    bvid: 'BV' + i, title: '投稿' + i, owner: { name: '作者' }, pic: 'https://i.hdslb.com/a.jpg',
    views: 123456, speed: 10000, is_bursting: i === 4, spark: i ? [1, 1, 2] : [],
  }))
  api.getBurstingVideos.mockResolvedValue({ success: true, data: { videos } })
  render(<BurstingVideos />)
  return screen.findAllByRole('link')
}

it('前三名沿用统一排名，只有真实爆发行有闪电与文字，第七名仍是普通增长', async () => {
  const links = await show(8)
  links.forEach((link, i) => {
    expect(link.querySelector('.kb-rank')).toHaveClass('kb-rank--' + (i < 3 ? i + 1 : 'n'))
    expect(link).toHaveAttribute('data-bursting', String(i === 4))
    expect(link).toHaveAttribute('href', 'https://www.bilibili.com/video/BV' + i)
    expect(link.querySelector('img').src).toContain('/api/proxy/image?url=')
    expect(link).toHaveTextContent('总播放12.3万')
    expect(link).toHaveTextContent('每小时新增+1.0万')
  })
  expect(within(links[4]).getByText('爆发').querySelector('svg')).toBeTruthy()
  expect(screen.getAllByText('爆发')).toHaveLength(1)
  expect(screen.queryByRole('button')).toBeNull()
})

it('没有历史数据时留空，有数据时趋势线及填充使用独立标识', async () => {
  const links = await show(3)
  const charts = links.map(link => link.querySelector('[data-col="spark"] svg'))
  expect(charts[0]).toBeNull()
  expect(charts[1].querySelector('path[stroke="currentColor"]')).toBeTruthy()
  const id = chart => chart.querySelector('linearGradient').id
  expect(id(charts[1])).not.toBe(id(charts[2]))
  expect(charts[1].querySelector('path')).toHaveAttribute('fill', 'url(#' + id(charts[1]) + ')')
})

it('默认八条，展开最多十五条，收起后隐藏的链接退出键盘导航', async () => {
  const user = userEvent.setup()
  expect(await show(16)).toHaveLength(8)
  const button = screen.getByRole('button', { name: '展开更多' })
  await user.click(button)
  expect(button).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getAllByRole('link')).toHaveLength(15)
  await user.click(button)
  expect(button).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getAllByRole('link')).toHaveLength(8)
})
