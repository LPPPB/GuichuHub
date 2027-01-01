import { ArrowRight, Clock3, Flame, MessageCircle, Play, Zap } from 'lucide-react'
import PublicLink from '../routing/PublicLink'
import { MemeSpark, observedSeries } from './MemeTrend'
import './DashboardOverview.css'

const hasCount = value => Number.isFinite(value) && value >= 0
const hasViews = video => hasCount(video.views)
const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 })

function plays(total) {
  if (total >= 1e8) return format.format(total / 1e8) + ' 亿'
  if (total >= 1e4) return format.format(total / 1e4) + ' 万'
  return format.format(total)
}

function Bars({ values, label }) {
  const max = Math.max(...values, 0)
  if (!max) return null
  return (
    <span className="overview-bars" role="img" aria-label={label + '：' + values.join('、')} title={label}>
      {values.map((value, i) => (
        <span key={i} style={{ height: (value / max * 100) + '%' }} className={value === max ? 'peak' : undefined} />
      ))}
    </span>
  )
}

function Share({ count, total }) {
  const percent = count / total * 100
  return (
    <span className="overview-share" style={{ '--share': percent + '%' }}>
      <span>{Math.round(percent)}%</span>
    </span>
  )
}

function Metric({ tab, navigate, icon: Icon, label, value, detail, link, children }) {
  return (
    <PublicLink tabId={tab} onNavigate={navigate} className={'overview-tile overview-' + tab}>
      <span className="overview-label"><Icon size={16} aria-hidden="true" />{label}</span>
      <span className="overview-body">
        <span className="overview-copy">
          <strong title={value ?? undefined}>{value ?? '—'}</strong>
          <span>{detail}</span>
        </span>
        {children}
      </span>
      <span className="overview-link">{link}<ArrowRight size={15} aria-hidden="true" /></span>
    </PublicLink>
  )
}

export default function DashboardOverview({ data, onNavigate }) {
  const rank = data.kichu_rank ?? []
  const ranked = rank.filter(hasViews)
  const historical = data.kichu_rank_meta?.historical || data.kichu_rank_meta?.stale
  const meme = data.hot_memes?.[0]
  const trend = meme?.submission_trend
  const series = observedSeries(trend?.daily_series, trend)
  const potential = (data.hot_videos ?? []).filter(hasViews)
  const reached = potential.filter(video => video.views >= 100000).length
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
        <Metric tab="kichu-rank" navigate={onNavigate} icon={Play} label="鬼畜榜累计播放"
          value={ranked.length ? plays(ranked.reduce((sum, video) => sum + video.views, 0)) : null}
          detail={ranked.length ? `${historical ? '历史榜' : '榜内'} ${ranked.length} 部作品${ranked.length < rank.length ? '有数据' : ''}` : '暂无播放数据'}
          link="查看鬼畜榜">
          {rank.slice(0, 5).every(hasViews) &&
            <Bars values={rank.slice(0, 5).map(video => video.views)} label={`榜内前 ${Math.min(rank.length, 5)} 部作品的累计播放量`} />}
        </Metric>
        <Metric tab="memes" navigate={onNavigate} icon={Flame} label="热梗榜首"
          value={meme?.keyword || null}
          detail={hasCount(meme?.video_count) ? `关联 ${meme.video_count} 部作品` : '暂无关联数据'}
          link="浏览热梗库">
          {series && <span className="overview-trend" title={`最近 ${series.length} 个观测日的投稿量：${series.join('、')}`}><MemeSpark values={series} /></span>}
        </Metric>
        <Metric tab="videos" navigate={onNavigate} icon={Zap} label="播放达 10 万"
          value={potential.length ? reached + ' 部' : null}
          detail={potential.length ? `潜力榜 · 已统计 ${potential.length} 部` : '暂无潜力榜数据'}
          link="查看潜力视频">
          {potential.length > 0 && <Share count={reached} total={potential.length} />}
        </Metric>
        <Metric tab="danmaku" navigate={onNavigate} icon={MessageCircle} label="最高频弹幕词"
          value={first?.word} detail={first ? `出现 ${format.format(first.count)} 次` : '暂无弹幕数据'}
          link="查看弹幕与评论">
          <Bars values={words.map(row => row.count)} label="热门弹幕词出现次数，从高到低排列" />
        </Metric>
      </div>
    </section>
  )
}
