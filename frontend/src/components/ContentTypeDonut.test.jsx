import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import ContentTypeDonut from './ContentTypeDonut'

vi.mock('framer-motion', () => ({ useReducedMotion: () => true }))

describe('内容类型分布', () => {
  it('联动图例和扇区，保留最后一类，支持恢复', () => {
    const { container } = render(<ContentTypeDonut items={[{ type: '日常', count: 3 }, { type: '音MAD', count: 1 }]} />)
    const daily = screen.getByRole('button', { name: /日常/ })
    fireEvent.focus(daily)
    expect(screen.getByText('占比 75.0%')).toBeTruthy()
    fireEvent.click(container.querySelector('.u097-sg'))
    expect(daily.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: /音MAD/ }))
    expect(container.querySelector('b').textContent).toBe('1')
    fireEvent.click(screen.getByText('全部恢复'))
    expect(container.querySelector('b').textContent).toBe('4')
  })

  it('折叠只影响图例，隐藏末尾小分类后可直接恢复', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ type: '分类' + i, count: 1 }))
    const { container, rerender } = render(<ContentTypeDonut items={items} />)
    expect(container.querySelector('b').textContent).toBe('12')
    expect(screen.queryByText('分类11')).toBeNull()
    fireEvent.click(container.querySelectorAll('.u097-sg')[11])
    fireEvent.click(screen.getByText('分类11'))
    fireEvent.click(screen.getByText('收起'))
    expect(container.querySelector('b').textContent).toBe('12')
    rerender(<ContentTypeDonut items={[]} />)
    expect(screen.getByText('暂无数据')).toBeTruthy()
  })
})
