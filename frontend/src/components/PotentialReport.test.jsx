import { render, screen, fireEvent } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { api } from '../utils/api'
import PotentialReport from './PotentialReport'

vi.mock('../utils/api', () => ({ api: { publicPotentialReport: vi.fn() } }))

test('shows the summary and explains missing outcomes', async () => {
  api.publicPotentialReport.mockResolvedValueOnce({ success: true, data: {
    slot: 0, total: 100, valid: 77, top_valid: 9, growth_bounds: [0, 0.4], random: 0.1,
  } })
  render(<PotentialReport />)
  await screen.findByText('0%–40%')
  screen.getByText('77%')
  const dialog = document.querySelector('dialog')
  dialog.showModal = () => dialog.setAttribute('open', '')
  dialog.close = () => dialog.removeAttribute('open')
  fireEvent.click(screen.getByRole('button', { name: '查看回测面板' }))
  screen.getByRole('dialog')

  await screen.findByText('0.0% ～ 40.0%')
  screen.getByText('10.0%')
  screen.getByText(/23 条缺少有效追踪/)
  fireEvent.click(screen.getByLabelText('关闭回测面板'))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test.each([[true, /暂无通过核对/], [false, /加载失败/]])('handles success=%s without data', async (success, message) => {
  api.publicPotentialReport.mockResolvedValueOnce({ success, data: null })
  render(<PotentialReport />)

  await screen.findByText(message)
})
