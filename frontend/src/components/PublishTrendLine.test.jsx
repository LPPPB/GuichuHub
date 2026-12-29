import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import PublishTrendLine from './PublishTrendLine'

vi.mock('framer-motion', () => ({ useReducedMotion: () => true }))
const props = {
  data: [8, 3, 11].map((count, i) => ({
    dateStr: '2026-12-0' + (i + 1), endDateStr: '2026-12-0' + (i + 1), count, views: i * 50,
  })),
  year: 2026, mode: 'count', granularity: 'day', rangeLabel: '近30天',
  ranges: [{ key: '30d', label: '近30天' }, { key: 'year', label: '全年' }],
  rangeKey: '30d', formatNumber: String, onRangeChange: vi.fn(),
}

describe('发布趋势游标', () => {
  it('按日期切分折线，低于首日变红，退出时返回末日', () => {
    const { container } = render(<PublishTrendLine {...props} />)
    const chart = screen.getByRole('slider')
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(chart).toHaveAttribute('aria-valuetext', '2026-12-02，日发布量 3')
    expect(container.querySelector('.u096')).toHaveClass('dn', 'scrub')
    expect(screen.getByText(/-62.50%/)).toBeVisible()
    fireEvent.keyDown(chart, { key: 'Home' })
    expect(chart).toHaveAttribute('aria-valuenow', '0')
    fireEvent.keyDown(chart, { key: 'Escape' })
    expect(chart).toHaveAttribute('aria-valuenow', '2')
    fireEvent.click(screen.getByText('全年'))
    expect(props.onRangeChange).toHaveBeenCalledWith('year')
  })

  it('播放量从零起步时不显示百分比，单周可显示日期范围', () => {
    const { container, rerender } = render(<PublishTrendLine {...props} mode="views" />)
    expect(container.querySelector('.u096-d').textContent).toContain('+100')
    expect(container.querySelector('.u096-d').textContent).not.toContain('%')
    rerender(<PublishTrendLine {...props} granularity="week" data={[{ ...props.data[0], endDateStr: '2026-12-07' }]} />)
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', '2026-12-01 至 12/07，周发布量 8')
    expect(container.querySelector('.u096-line').getAttribute('d')).not.toContain('NaN')
  })
})
