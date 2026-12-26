// <!-- Lucian UX/UI Prompt #096 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#096 -->
import {useId, useState} from 'react'

const dayLabel = ts => new Date(ts * 1000).toLocaleDateString('zh-CN', {
  timeZone:'Asia/Shanghai', month:'numeric', day:'numeric',
})

export function hasWeek(values) {
  return values?.length === 7 && values.every(n => Number.isFinite(n) && n >= 0)
}

// A cached snapshot can cross midnight before the next successful collection.
export function hasCurrentWeek(row, meta) {
  return !!meta && hasWeek(row.daily_series) &&
    (meta.window_start == null || meta.data_as_of >= meta.window_start + 6 * 86400)
}

// The compact and expanded plots use the same seven real observations.
// Snap to days, with no interpolated samples between dates.
function Plot({values, selected, compact = false}) {
  const id = useId()
  const peak = Math.max(...values, 1)
  const height = compact ? 44 : 180
  const points = values.map((n, i) => [i * 100 / 6, 6 + (height - 12) * (1 - n / peak)])
  const [x, y] = points[selected]
  const d = 'M' + points.join(' L')
  return <>
  <svg className="u096-plot" aria-hidden="true" viewBox={'0 0 100 '+height} preserveAspectRatio="none">
    <defs>
      <linearGradient id={id+'-fade'} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="currentColor" stopOpacity=".32"/>
        <stop offset="1" stopColor="currentColor" stopOpacity=".015"/>
      </linearGradient>
      <clipPath id={id+'-cut'}><rect x="-1" width={x+1.4} height={height}/></clipPath>
    </defs>
    <path d={'M0 '+(height-6)+' H100'} stroke="currentColor" strokeOpacity=".55" strokeDasharray="3 3"/>
    {!compact && <path className="u096-base" d={d}/>}
    <g clipPath={'url(#'+id+'-cut)'}>
      <path d={d+' L100 '+height+' H0 Z'} fill={'url(#'+id+'-fade)'}/>
      <path className="u096-line" d={d}/>
    </g>
    {!compact && <path className="u096-cur" d={'M'+x+' 0 V'+height}/>}
  </svg>
  {!compact && points.map(([left,top],i)=>
    <span className="u096-point" aria-hidden="true" aria-current={selected===i} key={i}
      style={{left:left+'%',top:top*100/height+'%'}}>{values[i]}</span>)}
  </>
}

export function MemeSpark({values}) {
  return hasWeek(values) && <span className="meme-spark" role="img" aria-label={'七日投稿量 '+values.join('、')}>
    <Plot values={values} selected={6} compact/>
  </span>
}

export default function MemeTrend({row, meta}) {
  const [authors, setAuthors] = useState(false)
  const [cursor, setCursor] = useState(null)
  const byCreator = authors && hasWeek(row.daily_creators)
  const values = byCreator ? row.daily_creators : row.daily_series
  if (!hasWeek(values)) return null
  const index = cursor ?? 6
  const labels = values.map((_, i) => meta.window_start ? dayLabel(meta.window_start + i * 86400) : '第'+(i+1)+'日')
  const unit = byCreator ? ' 位' : ' 部'
  const metric = byCreator ? '参与 UP 主' : '投稿量'
  const select = i => setCursor(Math.max(0, Math.min(6, i)))
  function scrub(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width) select(Math.round((e.clientX - rect.left) * 6 / rect.width))
  }
  function onKey(e) {
    const keys = {ArrowRight:index+1, ArrowLeft:index-1, Home:0, End:6, Escape:6}
    if (Object.hasOwn(keys, e.key)) {
      e.preventDefault()
      select(keys[e.key])
    }
  }
  return <section className={'ux u096'+(cursor == null ? '' : ' scrub')}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="u096-h">
        <small>{labels[index]} · {metric}{index===6 && '（未完）'}</small>
        <b className="u096-p">{values[index]}{unit}</b>
      </div>
      {hasWeek(row.daily_creators) && <div className="u096-rg" role="group" aria-label="趋势指标">
        {['投稿量','UP 主数'].map((label,i)=><button key={label} aria-pressed={byCreator===!!i}
          onClick={()=>setAuthors(!!i)}>{label}</button>)}
      </div>}
    </div>
    <div className="u096-ch" role="slider" aria-label={'七日'+metric+'趋势'} tabIndex={0}
      aria-valuemin={0} aria-valuemax={6} aria-valuenow={index} aria-valuetext={labels[index]+' '+values[index]+unit}
      onPointerDown={scrub} onPointerMove={scrub} onPointerLeave={()=>setCursor(null)}
      onPointerCancel={()=>setCursor(null)} onBlur={()=>setCursor(null)} onKeyDown={onKey}>
      <Plot values={values} selected={index}/>
      <div className="u096-ticks" aria-hidden="true">{labels.map((date,i)=>
        <span key={date} style={{left:i*100/6+'%'}} aria-current={i===index}>{date}</span>)}</div>
    </div>
    <p className="text-xs text-haze-300">单日最高 {Math.max(...values)}{unit} · {byCreator?'每天按 UID 去重':'按北京时间投稿日期统计'}</p>
  </section>
}
