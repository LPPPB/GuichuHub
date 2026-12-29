// Lucian UX/UI Prompt #096 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#096
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { animate, useReducedMotion } from 'framer-motion'
import './PublishTrendLine.css'

const clamp = (v, max) => Math.max(0, Math.min(max, v))
const shortDate = date => date.slice(5).replace('-', '/')
const ease = t => t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3

// Interpolate only the drawing. Labels always come from a real day or week.
function sample(points, position) {
  const i = Math.floor(position)
  return points[i] + ((points[i + 1] ?? points[i]) - points[i]) * (position - i)
}

function useCurve(values, reduce) {
  const [curve, setCurve] = useState([])
  const current = useRef([0])
  useEffect(() => {
    const min = Math.min(...values)
    const span = Math.max(...values) - min
    const target = values.map(v => span ? (v - min) / span : 0.5)
    const previous = current.current
    const from = target.map((_, i) => sample(previous,
      Math.min(previous.length - 1, i / Math.max(1, target.length - 1) * (previous.length - 1))))
    function draw(t) {
      current.current = target.map((v, i) => from[i] + (v - from[i]) * t)
      setCurve(current.current)
    }
    if (reduce) return draw(1)
    const animation = animate(0, 1, { duration: 0.65, ease, onUpdate: draw })
    return () => animation.stop()
  }, [values, reduce])
  return curve.length === values.length ? curve : values.map(() => 0)
}

export default function PublishTrendLine({
  data, granularity, rangeLabel, mode, year, formatNumber, ranges, rangeKey, onRangeChange,
}) {
  const id = useId()
  const reduce = useReducedMotion()
  const chart = useRef(null)
  const back = useRef(null)
  const [size, setSize] = useState({ width: 340, height: 200 })
  const [cursor, setCursor] = useState(null)
  const [scrub, setScrub] = useState(false)
  const values = useMemo(() => data.map(d => Number(d[mode]) || 0), [data, mode])
  const curve = useCurve(values, reduce)
  const last = values.length - 1
  const at = clamp(cursor ?? last, last)
  const index = Math.round(at)
  const point = data[index]
  const unit = granularity === 'day' ? '日' : '周'
  const label = unit + (mode === 'views' ? '播放量' : '发布量')
  const period = point.dateStr === point.endDateStr ? point.dateStr
    : point.dateStr + ' 至 ' + shortDate(point.endDateStr)
  const delta = values[index] - values[0]
  const sign = delta > 0 ? '+' : ''
  const peak = values.indexOf(Math.max(...values))
  const { width, height } = size
  const x = i => last ? 10 + i / last * (width - 28) : width / 2
  const y = i => height - 18 - sample(curve, i) * (height - 60)
  const path = curve.map((_, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(i)).join(' ')
  const ticks = Math.min(values.length, Math.max(2, Math.min(7, Math.floor(width / 85))))

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 28) setSize({ width, height })
    })
    observer.observe(chart.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    setCursor(null)
    setScrub(false)
    return () => back.current?.stop()
  }, [year, rangeKey, mode, last, reduce])

  function select(i) {
    back.current?.stop()
    setScrub(true)
    setCursor(clamp(Math.round(i), last))
  }

  function move(event) {
    const rect = chart.current.getBoundingClientRect()
    select((event.clientX - rect.left - 10) / Math.max(1, rect.width - 28) * last)
  }

  function release() {
    if (!scrub) return
    setScrub(false)
    if (reduce || at === last) return setCursor(null)
    back.current = animate(at, last, {
      duration: 0.45, ease: t => 1 - (1 - t) ** 3,
      onUpdate: setCursor, onComplete: () => setCursor(null),
    })
  }

  function keyDown(event) {
    if (event.key === 'Escape') return release()
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: last }[event.key]
    if (typeof next !== 'number') return
    event.preventDefault()
    select(next)
  }

  return (
    <section className={`u096 mt-4 pt-4 border-t border-slate-100${delta < 0 ? ' dn' : ''}${scrub ? ' scrub' : ''}`}>
      <div className="u096-h">
        <small><i />{year}年 {label}趋势 · {rangeLabel}</small>
        <small>最高 {formatNumber(values[peak])} {mode === 'views' ? '播放' : '个'}/{unit}</small>
      </div>
      <strong className="u096-p">{values[index].toLocaleString('zh-CN')}</strong>
      <div className="u096-d">
        <b>较首{unit} {sign}{delta.toLocaleString('zh-CN')}
          {values[0] > 0 && ` (${sign}${(delta / values[0] * 100).toFixed(2)}%)`}
        </b>
        <span>· {period}</span>
      </div>
      <div ref={chart} className="u096-ch" role="slider" tabIndex={0} aria-label={label + '趋势'}
        aria-valuemin={0} aria-valuemax={last} aria-valuenow={index}
        aria-valuetext={`${period}，${label} ${values[index]}`}
        onKeyDown={keyDown} onBlur={release}
        onPointerDown={e => {
          if (e.pointerType !== 'mouse') e.currentTarget.setPointerCapture(e.pointerId)
          move(e)
        }}
        onPointerMove={e => {
          if (e.pointerType === 'mouse' || e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
        }}
        onPointerUp={e => { if (e.pointerType !== 'mouse') release() }}
        onPointerCancel={release} onPointerLeave={e => { if (e.pointerType === 'mouse') release() }}>
        <svg aria-hidden="true">
          <defs>
            <linearGradient className="u096-gd" id={id + '-fill'} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopOpacity=".3" /><stop offset="1" stopOpacity="0" />
            </linearGradient>
            <clipPath id={id + '-clip'}><rect width={x(at)} height={height} /></clipPath>
          </defs>
          <line className="u096-ref" x1={0} x2={width} y1={y(0)} y2={y(0)} />
          <path className="u096-base" d={path} />
          <g clipPath={`url(#${id}-clip)`}>
            <path fill={`url(#${id}-fill)`} d={`${path} L${x(last)} ${height} L${x(0)} ${height} Z`} />
            <path className="u096-line" d={path} />
          </g>
          <circle className="u096-ev" cx={x(peak)} cy={y(peak)} r="4" />
          <line className="u096-cur" x1={x(at)} x2={x(at)} y1={24} y2={height} />
          <circle className="u096-ring" cx={x(at)} cy={y(at)} r="5" />
          <circle className="u096-dot" cx={x(at)} cy={y(at)} r="5.5" />
        </svg>
        <span className="u096-tag" style={{ left: `clamp(68px, ${x(at)}px, 100% - 68px)` }}>
          {index === peak && '峰值 · '}{shortDate(point.dateStr)}
          {point.endDateStr !== point.dateStr && '–' + shortDate(point.endDateStr)}
        </span>
      </div>
      <div className="u096-axis" aria-hidden="true">
        {Array.from({ length: ticks }, (_, i) => {
          const d = data[Math.round(i * last / Math.max(1, ticks - 1))]
          return <span key={d.dateStr}>{shortDate(d.dateStr)}</span>
        })}
      </div>
      <div className="u096-rg" role="group" aria-label="发布趋势时间区间"
        style={{ '--k': ranges.findIndex(r => r.key === rangeKey) }}>
        {ranges.map(r => (
          <button key={r.key} type="button" aria-pressed={rangeKey === r.key}
            onClick={() => onRangeChange(r.key)}>{r.label}</button>
        ))}
      </div>
    </section>
  )
}
