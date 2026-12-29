import { startTransition, useEffect, useState } from 'react'

const key = 'kb-theme'
const system = () => window.matchMedia?.('(prefers-color-scheme: dark)')
function readPreference() {
  try {
    const value = window.localStorage.getItem(key)
    if (value === 'dark' || value === 'light') return value
  } catch { /* Private browsing may block storage. */ }
  return null
}

export function useTheme(hydrating = false) {
  const [theme, setTheme] = useState(() =>
    hydrating || typeof window === 'undefined' ? 'dark' :
      readPreference() ?? (system()?.matches ? 'dark' : 'light'))

  useEffect(() => {
    const media = system()
    let preference = readPreference()
    const sync = () => {
      const next = preference ?? (media?.matches ? 'dark' : 'light')
      document.documentElement.classList.toggle('dark', next === 'dark')
      // Defer React updates while lazy public content hydrates.
      startTransition(() => setTheme(next))
    }
    const onStorage = event => {
      if (event.key !== key && event.key !== null) return
      preference = readPreference()
      sync()
    }
    const onChoice = event => {
      preference = event.detail
      sync()
    }
    sync()
    media?.addEventListener?.('change', sync)
    window.addEventListener('storage', onStorage)
    window.addEventListener('kb:theme', onChoice)
    return () => {
      media?.removeEventListener?.('change', sync)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('kb:theme', onChoice)
    }
  }, [])

  function toggleTheme() {
    const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark'
    try { window.localStorage.setItem(key, next) } catch { /* Session only. */ }
    window.dispatchEvent(new CustomEvent('kb:theme', { detail: next }))
  }
  return [theme, toggleTheme]
}
