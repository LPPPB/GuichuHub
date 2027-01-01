import { render, screen, fireEvent } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { api } from '../utils/api'
import PotentialReport from './PotentialReport'

vi.mock('../utils/api', () => ({ api: { publicPotentialReport: vi.fn() } }))

test('loads on demand and explains missing outcomes', async () => {
  api.publicPotentialReport.mockResolvedValueOnce({ success: true, data: {
    slot: 0, total: 100, valid: 77, top_valid: 9, growth_bounds: [0, 0.4], random: 0.1,
  } })
  render(<PotentialReport />)
  expect(api.publicPotentialReport).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText(/评分回测报告/))
  await screen.findByText('0.0% ～ 40.0%')
  screen.getByText('10.0%')
  screen.getByText(/23 条缺少有效追踪/)
  screen.getByText(/08:00/)
})

test.each([[true, /暂无通过核对/], [false, /加载失败/]])('handles success=%s without data', async (success, message) => {
  api.publicPotentialReport.mockResolvedValueOnce({ success, data: null })
  render(<PotentialReport />)
  fireEvent.click(screen.getByText(/评分回测报告/))
  await screen.findByText(message)
})
