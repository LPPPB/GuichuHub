import { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight, Clock3, Info, X } from 'lucide-react'
import PublicLink from '../routing/PublicLink'
import { observedSeries } from './MemeTrend'
import { trendCurve, trendWidth } from './trendLine'
import './DashboardOverview.css'

const hasCount = value => Number.isFinite(value) && value >= 0
const hasViews = video => hasCount(video.views)
const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 })
const day = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric' })
const PLAY_TARGET = 100000

function plays(total) {
  if (total >= 1e8) return [format.format(total / 1e8), '亿']
  if (total >= 1e4) return [format.format(total / 1e4), '万']
  return [format.format(total), '']
}

function Bars({ values, label }) {
  const max = Math.max(...values, 0)
  if (!max) return null
  return (
    <span className="overview-bars" role="img" aria-label={label + '：' + values.join('、')}>
      {values.map((value, i) => (
        <span key={i} className={value === max ? 'peak' : undefined}>
          <span style={{ height: (value / max * 100) + '%' }} />
        </span>
      ))}
    </span>
  )
}

function Trend({ values }) {
  const id = useId()
  const max = Math.max(1, ...values)
  const points = values.map((v, i) => [3 + i * 84 / (values.length - 1), 38 - 32 * v / max])
  const { path: line } = trendCurve(points)
  const [x, y] = points.at(-1)
  return (
    <svg className="overview-trend" viewBox="0 0 92 44" role="img"
      aria-label={`已观测 ${values.length} 天投稿量 ${values.join('、')}`}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".26" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={line + ' V44 H3 Z'} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={trendWidth} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x} cy={y} r="4" stroke="var(--home-card-bg)" strokeWidth="1.5" fill="currentColor" />
    </svg>
  )
}

function Share({ count, total }) {
  const percent = count / total * 100
  return (
    <span className="overview-share">
      <svg aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="5">
        <circle cx="24" cy="24" r="21" opacity=".15" />
        {percent > 0 && <circle cx="24" cy="24" r="21" pathLength="100" strokeDasharray={percent + ' 100'}
          strokeLinecap="round" transform="rotate(-90 24 24)" />}
      </svg>
      <span>{Math.round(percent)}%</span>
    </span>
  )
}

function Metric({ tab, navigate, label, value, unit, detail, link, chart, children }) {
  const [open, setOpen] = useState(false)
  const info = useRef(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const outside = event => {
      if (!info.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open])

  return (
    <div className={'overview-tile overview-' + tab}>
      <PublicLink tabId={tab} onNavigate={navigate} className="overview-link" title={`查看${link}`}>
        <span className="overview-label">{label}<ArrowUpRight size={14} aria-hidden="true" /></span>
        <span className="overview-copy">
          <strong title={value ?? undefined}>{value ?? '—'}{unit && <small> {unit}</small>}</strong>
          <span>{detail}</span>
        </span>
        {chart && <span className="overview-chart">{chart}</span>}
        <span className="sr-only">查看{link}</span>
      </PublicLink>
      <div className="overview-info" ref={info}>
        <button type="button" aria-label={label + '说明'} aria-expanded={open} aria-controls={open ? id : undefined}
          onClick={() => setOpen(current => !current)} onKeyDown={event => {
            if (event.key === 'Escape') setOpen(false)
          }}>
          {open ? <X size={16} /> : <Info size={15} />}
        </button>
        {open && <div className="overview-popover" role="region" id={id} aria-label={label + '明细'}>
          {children}
        </div>}
      </div>
    </div>
  )
}

export default function DashboardOverview({ data, onNavigate }) {
  const rank = data.kichu_rank ?? []
  const ranked = rank.filter(hasViews)
  const historical = data.kichu_rank_meta?.historical || data.kichu_rank_meta?.stale
  const total = ranked.reduce((sum, video) => sum + video.views, 0)
  const [views, unit] = ranked.length ? plays(total) : []
  const leaders = rank.slice(0, 5)
  const showLeaders = leaders.every(hasViews) && leaders.some(video => video.views > 0)
  const meme = data.hot_memes?.[0]
  const trend = meme?.submission_trend
  const series = observedSeries(trend?.daily_series, trend)
  const potential = (data.hot_videos ?? []).filter(hasViews)
  const reached = potential.filter(video => video.views >= PLAY_TARGET).length
  const words = (data.danmaku_words ?? []).filter(row => row.word && hasCount(row.count))
    .sort((a, b) => b.count - a.count).slice(0, 10)
  const first = words[0]
  const updated = typeof data.last_updated === 'string' ? data.last_updated.slice(0, 16) : null

  return (
    <section className="dashboard-overview" aria-labelledby="overview-title">
      <header>
        <h2 id="overview-title">观测概览</h2>
        {updated && <span><Clock3 size={14} aria-hidden="true" />更新于 {updated}</span>}
      </header>
      <div className="overview-tiles">
        <Metric tab="kichu-rank" navigate={onNavigate} label="鬼畜榜累计播放" value={views} unit={unit}
          detail={ranked.length ? `${historical ? '历史榜' : '榜内'} ${ranked.length} 部作品${ranked.length < rank.length ? '有数据' : ''}` : '暂无播放数据'}
          link="鬼畜榜" chart={showLeaders &&
            <Bars values={leaders.map(video => video.views)} label={`前 ${leaders.length} 部作品的播放量`} />}>
          <b>累计播放{ranked.length ? ' ' + format.format(total) + ' 次' : '暂无数据'}</b>
          <p>累计播放统计榜内所有已知播放量。{showLeaders && `柱图按排名展示前 ${leaders.length} 部作品。`}</p>
          {leaders.length > 0 && <ol>{leaders.map((video, i) => (
            <li key={i}><span>{i + 1}. {video.title}</span><b>{hasViews(video) ? plays(video.views).join('') : '—'}</b></li>
          ))}</ol>}
        </Metric>
        <Metric tab="memes" navigate={onNavigate} label="热梗榜首" value={meme?.keyword || null}
          detail={hasCount(meme?.video_count) ? `关联 ${meme.video_count} 部作品` : '暂无关联数据'}
          link="热梗库" chart={series && <Trend values={series} />}>
          <b>{meme?.keyword || '暂无热梗'}</b>
          <p>{series ? '折线按日展示投稿量，仅包含已有观测的日期。' : '暂无连续投稿数据。'}</p>
          {series && <ol>{series.map((count, i) => (
            <li key={i}><span>{Number.isFinite(trend.window_start) ? day.format((trend.window_start + i * 86400) * 1000) : `第 ${i + 1} 天`}</span><b>{count} 部</b></li>
          ))}</ol>}
        </Metric>
        <Metric tab="videos" navigate={onNavigate} label="播放达 10 万"
          value={potential.length ? String(reached) : null} unit={potential.length ? '部' : ''}
          detail={potential.length ? `潜力榜 · 已统计 ${potential.length} 部` : '暂无潜力榜数据'}
          link="潜力视频" chart={potential.length > 0 && <Share count={reached} total={potential.length} />}>
          <b>播放量达到 10 万的作品占比</b>
          <p>按本次潜力榜中有播放数据的作品计算，恰好 10 万次也计入。</p>
          {potential.length > 0 && <ol>
            <li>达到 10 万次<b>{reached} 部</b></li>
            <li>未达 10 万次<b>{potential.length - reached} 部</b></li>
          </ol>}
        </Metric>
        <Metric tab="danmaku" navigate={onNavigate} label="最高频弹幕词" value={first?.word}
          detail={first ? `出现 ${format.format(first.count)} 次` : '暂无弹幕数据'}
          link="弹幕与评论" chart={first && <Bars values={words.map(row => row.count)} label="热门弹幕词出现次数，从高到低排列" />}>
          <b>弹幕词频</b>
          <p>{first ? `按出现次数排列的前 ${words.length} 个弹幕词。` : '暂无弹幕数据。'}</p>
          {first && <ol>{words.map(({word, count}, i) => (
            <li key={i}><span>{word}</span><b>{format.format(count)} 次</b></li>
          ))}</ol>}
        </Metric>
      </div>
    </section>
  )
}
