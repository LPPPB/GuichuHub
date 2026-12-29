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
          <defs>
            <linearGradient id="u343-metal" x2="0" y2="1">
              <stop stopColor="#26d8ff" />
              <stop offset=".55" stopColor="#258cff" />
              <stop offset="1" stopColor="#7955ef" />
            </linearGradient>
            <linearGradient id="u343-exhaust" x2="0" y2="1">
              <stop stopColor="#ff6840" />
              <stop offset="1" stopColor="#ffbc32" />
            </linearGradient>
          </defs>
          <g className="u343-flame">
            <path fill="url(#u343-exhaust)" d="M22.4 34Q22 39 26 44.5Q30 39 29.6 34Z" />
            <path fill="#fff4a1" d="M24 34Q24 38 26 40Q28 38 28 34Z" />
          </g>
          <path fill="url(#u343-metal)" d="M20 22Q14 25 14.7 34Q15 35 16 34L22 31H30L36 34Q37 35 37.3 34Q38 25 32 22Z" />
          <rect x="21.5" y="30" width="9" height="5" rx="2" fill="url(#u343-metal)" />
          <path className="b" d="M25 8.5Q26 7.7 27 8.5C33 13.6 34.6 23.5 31 31Q26 32.5 21 31C17.4 23.5 19 13.6 25 8.5Z" />
          <path fill="#609fff" opacity=".25" d="M27 9C31 15 31 26 26 31L30.5 30.5Q36 18 27 9Z" />
          <path fill="url(#u343-metal)" d="M20.8 14.7Q26 13.2 31.2 14.7Q29.4 10.2 26 8Q22.6 10.2 20.8 14.7Z" />
          <circle cx="26" cy="21" r="4.1" fill="url(#u343-metal)" />
          <circle cx="25" cy="19.7" r="1.25" fill="white" opacity=".92" />
        </g>
      </svg>
    </button>
  </div>
}
