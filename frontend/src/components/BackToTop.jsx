import { useEffect, useState } from 'react'
import { ArrowUp } from 'lucide-react'

const targetSelector = '[data-back-to-top-target]'

function targetScrollTop(target) {
  const header = target.closest('.app-shell').querySelector('.site-header')
  const clearance = (header?.offsetHeight ?? 0) + 16
  return Math.max(0, window.scrollY + target.getBoundingClientRect().top - clearance)
}

export function useBackToTop(mainRef, activeTab) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const main = mainRef.current
    const footer = main.querySelector('.site-footer')
    let frame = 0
    const update = () => {
      frame = 0
      const target = main.querySelector(targetSelector)
      if (!target) {
        setVisible(false)
        return
      }
      const screen = document.documentElement.clientHeight
      const threshold = targetScrollTop(target) + screen
      const contentEnd = (footer?.getBoundingClientRect().top ?? main.getBoundingClientRect().bottom) + window.scrollY
      setVisible(window.scrollY > threshold && contentEnd > threshold + screen)
    }
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    resizeObserver?.observe(main)
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    update()

    return () => {
      resizeObserver?.disconnect()
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [activeTab, mainRef])

  if (!visible) return null

  return () => {
    const target = mainRef.current.querySelector(targetSelector)
    if (!target) return
    const top = targetScrollTop(target)
    target.focus({ preventScroll: true })
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top, behavior: reduceMotion ? 'instant' : 'smooth' })
  }
}

export default function BackToTop({ onClick }) {
  return <button type="button" className="back-to-top" aria-label="回到顶部" title="回到顶部" onClick={onClick}>
    <ArrowUp size={17} aria-hidden="true" />
    <span className="back-to-top__label">回到顶部</span>
  </button>
}
