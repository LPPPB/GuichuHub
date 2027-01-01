import { trendCurve } from './trendLine'
// <!-- Lucian UX/UI Prompt #096 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#096 -->
import {useId, useState} from 'react'

const dayLabel = ts => new Date(ts * 1000).toLocaleDateString('zh-CN', {
  timeZone:'Asia/Shanghai', month:'numeric', day:'numeric',
})

// The publication window can advance before the next collection. Only draw
// dates reached by the snapshot, keeping genuine zeroes within that interval.
export function observedSeries(values, meta) {
  if (!meta || !Array.isArray(values) || values.length !== 7) return null
  const days = meta.window_start == null ? 7 : 1 + Math.floor((meta.data_as_of - meta.window_start) / 86400)
  if (!Number.isFinite(days) || days < 2) return null
  const series = values.slice(0, days)
  return series.every(n => Number.isFinite(n) && n >= 0) ? series : null
}

// The compact and expanded plots share a fixed seven-day axis.
// Snap to days, with no interpolated samples between dates.
function Plot({values, selected, compact = false}) {
  const id = useId()
  const peak = Math.max(...values, 1)
  const height = compact ? 44 : 180
  const points = values.map((n, i) => [i * 100 / 6, 6 + (height - 12) * (1 - n / peak)])
  const [x] = points[selected]
  const end = points.at(-1)[0]
  const { path: d } = trendCurve(points)
  return <>
  <svg className="meme-trend-plot" aria-hidden="true" viewBox={'0 0 100 '+height} preserveAspectRatio="none">
    <defs>
      <linearGradient id={id+'-fade'} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="currentColor" stopOpacity=".32"/>
        <stop offset="1" stopColor="currentColor" stopOpacity=".015"/>
      </linearGradient>
      <clipPath id={id+'-cut'}><rect x="-1" width={x+1.4} height={height}/></clipPath>
    </defs>
    <path d={'M0 '+(height-6)+' H100'} stroke="currentColor" strokeOpacity=".55" strokeDasharray="3 3"/>
    {!compact && <path className="meme-trend-base" d={d}/>}
    <g clipPath={'url(#'+id+'-cut)'}>
      <path d={d+' L'+end+' '+height+' H0 Z'} fill={'url(#'+id+'-fade)'}/>
      <path className="meme-trend-line" d={d}/>
    </g>
    {!compact && <path className="meme-trend-cur" d={'M'+x+' 0 V'+height}/>}
  </svg>
  {!compact && points.map(([left,top],i)=>
    <span className="meme-trend-point" aria-hidden="true" aria-current={selected===i} key={i}
      style={{left:left+'%',top:top*100/height+'%'}}>{values[i]}</span>)}
  </>
}

export function MemeSpark({values}) {
  return <span className="meme-spark" role="img" aria-label={'已观测 '+values.length+' 天投稿量 '+values.join('、')}>
    <Plot values={values} selected={values.length-1} compact/>
  </span>
}

export default function MemeTrend({row, meta}) {
  const [authors, setAuthors] = useState(false)
  const [cursor, setCursor] = useState(null)
  const creators = observedSeries(row.daily_creators, meta)
  const byCreator = authors && !!creators
  const values = byCreator ? creators : observedSeries(row.daily_series, meta)
  if (!values) return null
  const last = values.length - 1
  const index = Math.min(cursor ?? last, last)
  const labels = row.daily_series.map((_, i) => meta.window_start != null ? dayLabel(meta.window_start + i * 86400) : '第'+(i+1)+'日')
  const unit = byCreator ? ' 位' : ' 部'
  const metric = byCreator ? '参与 UP 主' : '投稿量'
  const select = i => setCursor(Math.max(0, Math.min(last, i)))
  function scrub(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width) select(Math.round((e.clientX - rect.left) * 6 / rect.width))
  }
  function onKey(e) {
    const keys = {ArrowRight:index+1, ArrowLeft:index-1, Home:0, End:last, Escape:last}
    if (Object.hasOwn(keys, e.key)) {
      e.preventDefault()
      select(keys[e.key])
    }
  }
  return <section className={'ux meme-trend'+(cursor == null ? '' : ' scrub')}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="meme-trend-h">
        <small>{labels[index]} · {metric}{index===last && '（未完）'}</small>
        <b className="meme-trend-p">{values[index]}{unit}</b>
      </div>
      {creators && <div className="meme-trend-rg" role="group" aria-label="趋势指标">
        {['投稿量','UP 主数'].map((label,i)=><button key={label} aria-pressed={byCreator===!!i}
          onClick={()=>setAuthors(!!i)}>{label}</button>)}
      </div>}
    </div>
    <div className="meme-trend-ch" role="slider" aria-label={'七日'+metric+'趋势'} tabIndex={0}
      aria-valuemin={0} aria-valuemax={last} aria-valuenow={index} aria-valuetext={labels[index]+' '+values[index]+unit}
      onPointerDown={scrub} onPointerMove={scrub}
      onPointerLeave={e=>{if (e.pointerType!=='touch') setCursor(null)}}
      onPointerCancel={()=>setCursor(null)} onBlur={()=>setCursor(null)} onKeyDown={onKey}>
      <Plot values={values} selected={index}/>
      <div className="meme-trend-ticks" aria-hidden="true">{labels.map((date,i)=>
        <span key={date} style={{left:i*100/6+'%'}} aria-current={i===index}>{date}</span>)}</div>
    </div>
    <p className="text-xs text-haze-300">单日最高 {Math.max(...values)}{unit} · {byCreator?'每天按 UID 去重':'按北京时间投稿日期统计'}
      {last<6 && <span> · {labels[last+1]}{last<5 && ' 至 '+labels[6]} 待采集</span>}
    </p>
  </section>
}
