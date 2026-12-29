// <!-- Lucian UX/UI Prompt #273 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#273 -->
// <!-- Lucian UX/UI Prompt #043 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#043 -->
// <!-- Lucian UX/UI Prompt #416 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#416 -->
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ChevronUp, ChevronDown, X } from 'lucide-react'

export const labels = { hot_memes: '热梗库', meme_materials: '梗素材库' }
export const actions = { hide: '隐藏', add: '补录', position: '调序', revoke: '解除调整' }
export const date = (ts) => (ts ? new Date(ts * 1000).toLocaleString('zh-CN') : '暂无')
export const keyOf = (word) =>
  word
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/(?<=[\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g, '')
export const wordsOf = (text) => [
  ...new Set(
    text
      .split(/[\n,，、]+/)
      .map((w) => w.trim())
      .filter(Boolean),
  ),
]
export function check(res) {
  if (!res.success) throw Error(res.message || '操作失败')
  return res.data
}

export function Tabs({ tabs, value, onChange, children }) {
  const uid = useId(),
    n = tabs.length,
    index = tabs.findIndex(([k]) => k === value)
  const prev = useRef(index),
    forward = index >= prev.current
  useLayoutEffect(() => {
    prev.current = index
  }, [index])
  function navigate(e) {
    const to = { ArrowRight: (index + 1) % n, ArrowLeft: (index + n - 1) % n, Home: 0, End: n - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    onChange(tabs[to][0])
    e.currentTarget.querySelectorAll('[role=tab]')[to].focus()
  }
  return (
    <>
      <div
        className="ux u416-tl"
        style={{ width: n * 88 + 8 }}
        role="tablist"
        aria-label="审核管理"
        onKeyDown={navigate}
      >
        <span
          className="u416-th"
          aria-hidden="true"
          style={{
            '--l': 'calc(4px + (100% - 8px) * ' + index / n + ')',
            '--r': 'calc(4px + (100% - 8px) * ' + (n - index - 1) / n + ')',
            '--tl': forward ? '.62s' : '.38s',
            '--tr': forward ? '.38s' : '.62s',
          }}
        />
        {tabs.map(([k, title]) => (
          <button
            key={k}
            id={uid + k}
            role="tab"
            className="u416-tab"
            aria-controls={uid}
            aria-selected={value === k}
            tabIndex={value === k ? 0 : -1}
            onClick={() => onChange(k)}
          >
            {title}
          </button>
        ))}
      </div>
      <div id={uid} role="tabpanel" aria-labelledby={uid + value} tabIndex={0}>
        {children}
      </div>
    </>
  )
}

export function Pager({ page, total, onChange }) {
  const ref = useRef(),
    start = Math.max(0, Math.min(page - 2, total - 5))
  const [direction, setDirection] = useState('')
  useLayoutEffect(() => {
    const root = ref.current,
      btn = root?.querySelector('[aria-current]')
    if (!btn) return
    const move = () => {
      root.style.setProperty('--l', btn.offsetLeft + 'px')
      root.style.setProperty('--r', root.clientWidth - btn.offsetWidth - btn.offsetLeft + 'px')
    }
    move()
    if (!window.ResizeObserver) return
    const observer = new ResizeObserver(move)
    observer.observe(root)
    return () => observer.disconnect()
  }, [page, total])
  if (total <= 1) return null
  function go(i) {
    if (i < 0 || i >= total) return
    setDirection(i > page ? 'go-r' : 'go-l')
    onChange(i)
  }
  return (
    <nav
      aria-label="分页"
      className={'ux u043-pager ' + direction}
      ref={ref}
      onKeyDown={(e) => {
        if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
          e.preventDefault()
          go(page + (e.key === 'ArrowRight' ? 1 : -1))
          requestAnimationFrame(() => ref.current?.querySelector('[aria-current]')?.focus())
        }
      }}
    >
      <span className="u043-ind" />
      <button className="u043-ar" aria-label="上一页" aria-disabled={!page} onClick={() => go(page - 1)}>
        <ChevronLeft />
      </button>
      {Array.from({ length: Math.min(5, total) }, (_, i) => start + i).map((i) => (
        <button key={i} className="u043-pg" aria-current={i === page ? 'page' : undefined} onClick={() => go(i)}>
          {i + 1}
        </button>
      ))}
      <button
        className="u043-ar"
        aria-label="下一页"
        aria-disabled={page === total - 1}
        onClick={() => go(page + 1)}
      >
        <ChevronRight />
      </button>
    </nav>
  )
}

export function Sheet({ title, children, close, index = 0, total = 1, move, side = false }) {
  const root = useRef(),
    last = useRef(index)
  useLayoutEffect(() => {
    const dialog = root.current
    dialog.showModal?.()
    if (!dialog.open) dialog.setAttribute('open', '')
    const frame = requestAnimationFrame(() => dialog.classList.add('is-open'))
    return () => {
      cancelAnimationFrame(frame)
      dialog.close?.()
    }
  }, [])
  useEffect(() => {
    if (index === last.current) return
    const pg = root.current.querySelector('.u273-pg')
    pg.scrollTop = 0
    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      pg.style.transition = 'none'
      pg.style.transform = 'translateY(' + (index > last.current ? 40 : -40) + 'px)'
      pg.style.opacity = 0
      void pg.offsetWidth
      pg.style.transition = pg.style.transform = pg.style.opacity = ''
    }
    last.current = index
  }, [index])
  return (
    <dialog
      ref={root}
      className={'ux u273 rv-dialog ' + (side ? 'rv-side' : '')}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === root.current) close()
      }}
      onKeyDown={(e) => {
        if (!move || e.target.matches('input,textarea,select') || e.ctrlKey || e.metaKey || e.altKey) return
        if (e.key === 'j' && index < total - 1) move(index + 1)
        if (e.key === 'k' && index > 0) move(index - 1)
      }}
    >
      <div className="u273-pn">
        <div className="u273-tb">
          <strong>{title}</strong>
          <span>{move && index + 1 + ' / ' + total}</span>
          {move && (
            <>
              <button aria-label="上一个词" disabled={index <= 0} onClick={() => move(index - 1)}>
                <ChevronUp />
              </button>
              <button aria-label="下一个词" disabled={index >= total - 1} onClick={() => move(index + 1)}>
                <ChevronDown />
              </button>
            </>
          )}
          <button aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        <div className="u273-bd">
          <div className="u273-pg rv-stack">{children}</div>
        </div>
      </div>
    </dialog>
  )
}
