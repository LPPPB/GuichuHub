// Lucian UX/UI Prompt #097 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#097
import { useEffect, useMemo, useRef, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { ChevronDown, ChevronUp } from 'lucide-react'
import './ContentTypeDonut.css'

const colors = ['#FF8A3D', '#FF6B8B', '#3D8BFF', '#7B61FF', '#22C3A6',
  '#E6B032', '#BB62CE', '#2597AC', '#EA5959', '#85B74A']
const colorFor = i => colors[i] ?? `hsl(${i * 137.5} 60% 52%)`
const circumference = 160 * Math.PI
const format = n => Math.round(n).toLocaleString('zh-CN')

export default function ContentTypeDonut({ items }) {
  const data = useMemo(() => items.filter(item => item.count > 0), [items])
  return (
    <section className="u097 rounded-xl border border-slate-200 p-5 min-w-0">
      <h3 className="kb-heading-compact text-lg font-bold">内容类型分布</h3>
      {data.length ? (
        <Distribution key={JSON.stringify(data.map(d => [d.type, d.count]))} data={data} />
      ) : <span className="text-sm text-slate-400">暂无数据</span>}
    </section>
  )
}

// Keep the current frame when a second click interrupts the transition.
function useDistributionFrame(target) {
  const reduce = useReducedMotion()
  const current = useRef(null)
  const [frame, setFrame] = useState(null)
  useEffect(() => {
    const from = current.current
    const start = performance.now()
    let id
    function tick(now) {
      const elapsed = Math.max(0, now - start)
      const k = reduce ? 1 : Math.min(1, elapsed / (from ? 600 : 1100))
      const roll = reduce ? 1 : Math.min(1, elapsed / 600)
      const next = {
        total: target.total + ((from?.total ?? 0) - target.total) * (1 - roll) ** 3,
        shares: target.shares.map((share, i) => {
          // Fit the stagger into 40% of the duration even for long lists.
          const delay = i * 0.4 / Math.max(4, target.shares.length - 1)
          const t = from ? k : Math.min(1, Math.max(0, (k - delay) / 0.6))
          const ease = t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3
          return share + ((from?.shares[i] ?? 0) - share) * (1 - ease)
        }),
      }
      current.current = next
      setFrame(next)
      if (k < 1) id = requestAnimationFrame(tick)
    }
    tick(start)
    return () => cancelAnimationFrame(id)
  }, [target, reduce])
  return reduce ? target : frame
}

function Distribution({ data }) {
  const [hidden, setHidden] = useState([])
  const [active, setActive] = useState(null)
  const [limit, setLimit] = useState(10)
  const selected = data.length - hidden.length
  const target = useMemo(() => {
    const counts = data.map((item, i) => hidden.includes(i) ? 0 : Number(item.count))
    const total = counts.reduce((sum, count) => sum + count, 0)
    return { total, shares: counts.map(count => count / total) }
  }, [data, hidden])
  const frame = useDistributionFrame(target)
  const focus = hidden.includes(active) ? null : data[active]
  const expanded = limit >= data.length

  function toggle(i) {
    if (hidden.includes(i)) {
      setHidden(hidden.filter(index => index !== i))
    } else {
      if (selected === 1) return
      setHidden([...hidden, i])
      if (i >= limit) setLimit(Math.ceil((i + 1) / 10) * 10)
    }
    setActive(null)
  }

  let offset = 0
  return (
    <>
      <div className="flex justify-between items-center text-xs mt-1">
        <span>点击扇区或图例可隐藏类型</span>
        {hidden.length > 0 && (
          <button type="button" className="font-bold" onClick={() => {
            setHidden([])
            setActive(null)
          }}>全部恢复</button>
        )}
      </div>
      <div className="u097-body">
        <div className="u097-dn">
          <svg viewBox="0 0 216 216" aria-hidden="true" onPointerLeave={() => setActive(null)}>
            <circle className="u097-trk" cx="108" cy="108" r="80" />
            {data.map((item, i) => {
              const length = (frame?.shares[i] ?? 0) * circumference
              const start = offset
              offset += length
              if (!length) return null
              const angle = (start + length / 2) / 80
              const gap = selected === 1 ? 0 : Math.min(3, length / 4)
              const on = focus && active === i
              return (
                <circle key={item.type} className="u097-sg" cx="108" cy="108" r="80"
                  stroke={colorFor(i)}
                  strokeWidth={on ? 34 : 26} opacity={focus && !on ? 0.38 : 1}
                  strokeDasharray={`${length - gap} ${circumference}`} strokeDashoffset={-start - gap / 2}
                  style={{ transform: on ? `translate(${Math.cos(angle)*7}px,${Math.sin(angle)*7}px)` : undefined }}
                  onPointerEnter={() => setActive(i)} onClick={() => toggle(i)} />
              )
            })}
          </svg>
          <div className="u097-c" key={focus?.type ?? 'total'}>
            <small>{focus?.type ?? (hidden.length ? `已选 ${selected} 类` : '视频总数')}</small>
            <b>{format(focus?.count ?? frame?.total ?? 0)}</b>
            <span>{focus ? `占比 ${(target.shares[active] * 100).toFixed(1)}%` : `共 ${data.length} 种类型`}</span>
          </div>
        </div>
        <div className="min-w-0">
          <div className="u097-lg" role="group" aria-label="内容类型">
            {data.slice(0, limit).map(({ type, count }, i) => (
              <button key={type} type="button" title={type} className="u097-it"
                data-active={active === i} aria-pressed={!hidden.includes(i)} aria-disabled={selected === 1 && !hidden.includes(i)}
                aria-label={`${type}，${count} 个视频，占比 ${(target.shares[i] * 100).toFixed(1)}%`}
                onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)} onBlur={() => setActive(null)} onClick={() => toggle(i)}>
                <i style={{ '--c': colorFor(i) }} />
                <span className="truncate">{type}</span>
                <small>{format(count)}</small>
              </button>
            ))}
          </div>
          {data.length > 10 && (
            <button type="button" aria-expanded={expanded} onClick={() => setLimit(expanded ? 10 : limit + 10)}
              className="mt-3 ml-auto flex items-center gap-1 text-xs">
              {expanded ? <>收起 <ChevronUp size={13} /></> : <>展开更多 <ChevronDown size={13} /></>}
            </button>
          )}
        </div>
      </div>
    </>
  )
}
