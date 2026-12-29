// Lucian UX/UI Prompt #343 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#343
import { useEffect, useRef, useState } from 'react'
import { usePlayer } from '../utils/player'
import './BackToTop.css'

const circumference = 2 * Math.PI * 24
const targetSelector = '[data-back-to-top-target]'
const duration = 900

function targetScrollTop(target) {
  const header = target.closest('.app-shell').querySelector('.site-header')
  return Math.max(0, window.scrollY + target.getBoundingClientRect().top - (header?.offsetHeight ?? 0) - 16)
}

export default function BackToTop({ mainRef }) {
  const root = useRef(null)
  const ring = useRef(null)
  const rocket = useRef(null)
  const flight = useRef(null)
  const [visible, setVisible] = useState(false)
  const { isOpen, currentBvid } = usePlayer()

  useEffect(() => {
    const player = isOpen && mainRef.current.parentElement.querySelector('.mini-player')
    const position = () => {
      const bounds = player && player.getBoundingClientRect()
      const headerBottom = mainRef.current.parentElement.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0
      const beside = bounds && bounds.top < headerBottom + 60 && bounds.left >= 76
      root.current.style.bottom = bounds && !beside ? window.innerHeight - bounds.top + 8 + 'px' : ''
      root.current.style.right = beside ? window.innerWidth - bounds.left + 8 + 'px' : ''
    }
    position()
    if (!player) return
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(position)
    observer.observe(player)
    window.addEventListener('resize', position)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', position)
    }
  }, [mainRef, isOpen, currentBvid])

  useEffect(() => {
    const main = mainRef.current
    let frame = 0
    function draw() {
      frame = 0
      const target = main.querySelector(targetSelector)
      if (!target) return setVisible(false)
      const start = targetScrollTop(target)
      const distance = window.scrollY - start
      const max = document.documentElement.scrollHeight - document.documentElement.clientHeight - start
      const progress = max > 0 ? Math.min(1, Math.max(0, distance / max)) : 0
      ring.current.style.strokeDashoffset = (circumference * (1 - progress)).toFixed(1)
      if (!flight.current) {
        const end = main.querySelector('.site-footer')?.getBoundingClientRect().top ?? main.getBoundingClientRect().bottom
        setVisible(distance > 120 && end + distance > document.documentElement.clientHeight + 120)
      }
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw)
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    observer?.observe(main)
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    draw()
    return () => {
      observer?.disconnect()
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      cancelAnimationFrame(frame)
      if (flight.current) {
        cancelAnimationFrame(flight.current.frame)
        clearTimeout(flight.current.timer)
        flight.current.animation?.cancel()
      }
    }
  }, [mainRef])

  function launch() {
    const target = mainRef.current.querySelector(targetSelector)
    if (!target || flight.current) return
    const from = window.scrollY
    const top = targetScrollTop(target)
    target.focus({ preventScroll: true })
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      window.scrollTo({ top, behavior: 'instant' })
      setVisible(false)
      return
    }

    const run = {}
    flight.current = run
    root.current.classList.add('fly')
    run.animation = rocket.current.animate?.([
      { transform: 'none' }, { transform: 'translateY(4px)', offset: 0.15 }, { transform: 'translateY(-260px)' },
    ], { duration, fill: 'forwards', easing: 'cubic-bezier(.6,0,.8,.4)' })
    const start = performance.now()
    function tick(now) {
      const k = Math.min(1, Math.max(0, (now - start) / duration))
      const eased = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2
      window.scrollTo({ top: from + (top - from) * eased, behavior: 'instant' })
      if (k < 1) {
        run.frame = requestAnimationFrame(tick)
        return
      }
      run.timer = setTimeout(() => {
        run.animation?.cancel()
        flight.current = null
        root.current.classList.remove('fly')
        setVisible(window.scrollY - top > 120)
      }, 200)
    }
    run.frame = requestAnimationFrame(tick)
  }

  return <div ref={root} className={visible ? 'u343 show' : 'u343'}>
    <button type="button" className="u343-up" aria-label="回到顶部" title="回到顶部"
      disabled={!visible} aria-hidden={!visible} onClick={launch}>
      <svg viewBox="0 0 52 52" aria-hidden="true">
        <circle ref={ring} className="u343-ring" cx="26" cy="26" r="24" strokeDasharray={circumference} />
        <path className="u343-ar" d="M26 34V18M19 25l7-7 7 7" />
        <g ref={rocket} className="u343-rk">
          <path d="M20 22 15 28V34L22 30H30L37 34V28L32 22Z" />
          <path className="b" d="M26 10Q17 18 21 31H31Q35 18 26 10Z" />
          <circle cx="26" cy="21" r="2.8" />
          <path className="u343-flame" fill="#ff812e" d="M23 34H29L26 42Z" />
        </g>
      </svg>
    </button>
  </div>
}
