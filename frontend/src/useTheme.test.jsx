import { act, renderHook, cleanup } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useTheme } from './useTheme'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.removeItem('kb-theme')
  document.documentElement.classList.remove('dark')
})

it('follows system changes until explicitly toggled and syncs other tabs', () => {
  const media = Object.assign(new EventTarget(), { matches: false })
  vi.stubGlobal('matchMedia', () => media)
  const { result } = renderHook(() => useTheme())
  expect(result.current[0]).toBe('light')
  media.matches = true
  act(() => media.dispatchEvent(new Event('change')))
  expect(result.current[0]).toBe('dark')
  expect(localStorage.getItem('kb-theme')).toBeNull()
  act(() => result.current[1]())
  expect(localStorage.getItem('kb-theme')).toBe('light')
  act(() => media.dispatchEvent(new Event('change')))
  expect(result.current[0]).toBe('light')
  localStorage.removeItem('kb-theme')
  act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'kb-theme' })))
  expect(result.current[0]).toBe('dark')
  expect(document.documentElement).toHaveClass('dark')
})

it('keeps a manual choice when storage is blocked', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error('blocked') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('blocked') })
  const { result } = renderHook(() => useTheme())
  act(() => result.current[1]())
  expect(result.current[0]).toBe('dark')
})
