import { useState, useEffect, useId } from 'react'
import { ChevronDown, ChevronUp, Zap } from 'lucide-react'
import ContentHeading from './ContentHeading'
import { api } from '../utils/api'
import { proxyImage } from '../utils/image'

const INITIAL_ROWS = 8
const MAX_ROWS = 15

function formatViews(v) {
  if (v >= 100000000) return (v / 100000000).toFixed(1) + '亿'
  if (v >= 10000) return (v / 10000).toFixed(1) + '万'
  return Math.round(v).toLocaleString()
}

function Sparkline({ data }) {
  const gid = useId()
  if (!data || data.length < 2) return null
  const width = 112, height = 30
  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1
  const stepX = width / (data.length - 1)
  const padTop = 3, padBot = 2
  const plotH = height - padTop - padBot
  const pts = data.map((v, i) => ({
    x: i * stepX,
    y: padTop + plotH - ((v - min) / range) * plotH,
  }))
  const lineD = pts.map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ').slice(1) // 去掉开头L
  const areaD = `M0,${height} L${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L')} L${width},${height} Z`
  return (
    <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="block w-full">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.21" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaD} fill={`url(#${gid})`} />
      <path d={`M${lineD}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  )
}

export default function BurstingVideos() {
  const [videos, setVideos] = useState(null)
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState(false)
  const listId = useId()

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const res = await api.getBurstingVideos()
        if (!cancelled && res.success && res.data) {
          setVideos(res.data.videos || [])
        }
      } catch (e) { /* 静默 */ } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    const timer = setInterval(load, 5 * 60 * 1000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [])

  if (loading) {
    return (
      <section>
        <ContentHeading as="h2" title="正在爆发" />
        <div className="kb-card p-5"><div className="inner">
          <div className="text-sm text-haze-400 py-4 text-center">加载增速数据...</div>
        </div>
      </div></section>
    )
  }

  if (!videos || videos.length === 0) return null

  const rows = videos.slice(0, MAX_ROWS)
  const burstingCount = rows.filter(v => v.is_bursting).length

  return (
    <section>
      <ContentHeading as="h2" title="正在爆发" meta={burstingCount > 0 ? (
        <span className="kb-burst-count"><Zap size={14} aria-hidden="true" />{burstingCount} 个爆发</span>
      ) : <span className="text-xs text-haze-300">近 2 小时增速榜</span>} />
      <div className="kb-card kb-burst"><div className="inner">
        <div className="kb-burst-grid kb-burst-labels" aria-hidden="true">
          <span>排名</span><span>视频</span><span data-col="spark">播放趋势</span>
          <span data-col="views">总播放</span><span>每小时新增</span>
        </div>
        <div id={listId}>
          {rows.slice(0, expanded ? MAX_ROWS : INITIAL_ROWS).map((v, i) => (
            <a key={v.bvid} href={`https://www.bilibili.com/video/${v.bvid}`}
              target="_blank" rel="noopener noreferrer"
              className="kb-burst-grid kb-burst-row" data-bursting={!!v.is_bursting}>
              <span data-col="rank" className={`kb-rank kb-rank--${i < 3 ? i + 1 : 'n'}`}>{i + 1}</span>
              <div data-col="meta" className="flex items-center gap-2.5 min-w-0">
                <img className="kb-burst-cover rounded-md object-cover shrink-0" src={proxyImage(v.pic)} alt="" loading="lazy" />
                <div className="min-w-0">
                  <div className="kb-burst-title" title={v.title}>{v.title}</div>
                  <div className="flex items-center gap-2 mt-1 text-xs text-haze-300">
                    <span className="truncate">{v.owner?.name}</span>
                    {v.is_bursting && <span className="kb-burst-count"><Zap size={12} aria-hidden="true" />爆发</span>}
                  </div>
                </div>
              </div>
              <span data-col="spark"><Sparkline data={v.spark} /></span>
              <span data-col="views"><span className="sr-only">总播放</span>{formatViews(v.views)}</span>
              <span data-col="speed"><span className="sr-only">每小时新增</span>+{formatViews(v.speed)}<span className="kb-burst-unit" aria-hidden="true">/h</span></span>
            </a>
          ))}
        </div>
        {rows.length > INITIAL_ROWS && (
          <button className="kb-burst-toggle" aria-expanded={expanded} aria-controls={listId}
            onClick={() => setExpanded(open => !open)}>
            {expanded ? <>收起 <ChevronUp size={14} /></> : <>展开更多 <ChevronDown size={14} /></>}
          </button>
        )}
      </div></div>
    </section>
  )
}
