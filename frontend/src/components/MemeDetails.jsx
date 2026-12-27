import {useState} from 'react'
import {Play} from 'lucide-react'
import {proxyImage} from '../utils/image'
import MemeTrend, {observedSeries} from './MemeTrend'

function distinctVideos(...groups) {
  const entries = new Map()
  for (const video of groups.flat()) {
    if (!video) continue
    const v = typeof video === 'string' ? {title:video} : video
    const key = v.bvid || v.title
    if (!entries.has(key)) entries.set(key, v)
  }
  return [...entries.values()]
}

function Works({title, videos, formatNumber}) {
  if (!videos.length) return null
  return <section>
    <h4>{title}</h4>
    <div className="grid gap-x-6 gap-y-3 md:grid-cols-2 xl:grid-cols-3">
      {videos.map(v=>{
        if (!v.bvid) return <span key={v.title}>{v.title}</span>
        const href = 'https://www.bilibili.com/video/'+encodeURIComponent(v.bvid)
        const name = v.author || v.up_name || (v.mid > 0 && 'UID '+v.mid)
        return <div className="flex gap-3 items-center min-w-0" key={v.bvid}>
          <a className="meme-cover" href={href} target="_blank" rel="noreferrer" tabIndex={-1} aria-hidden="true">
            <Play size={16}/>
            {v.cover && <img src={proxyImage(v.cover)} alt="" loading="lazy" onError={e=>{e.currentTarget.hidden=true}}/>}
          </a>
          <div className="min-w-0">
            <a className="line-clamp-2 font-medium hover:text-neon-rose" href={href} target="_blank" rel="noreferrer">{v.title || v.bvid}</a>
            <p className="truncate mt-1 text-xs text-haze-300">
              {name && name+' · '}{v.views == null ? '播放量待采集' : formatNumber(v.views)+' 播放'}
            </p>
          </div>
        </div>
      })}
    </div>
  </section>
}

function Creators({items}) {
  const [all, setAll] = useState(false)
  if (!items.length) return null
  return <section>
    <h4>相关 UP 主</h4>
    <div className="flex flex-wrap gap-2">
      {items.slice(0, all ? items.length : 6).map(c=>
        <a className="meme-person" key={c.mid} href={'https://space.bilibili.com/'+encodeURIComponent(c.mid)}
          target="_blank" rel="noreferrer">{c.name || 'UID '+c.mid}
          {c.video_count != null && <span>{c.video_count} 部</span>}
        </a>)}
      {items.length>6 && <button className="text-xs text-haze-300 hover:text-neon-rose" aria-expanded={all}
        onClick={()=>setAll(!all)}>{all?'收起':'再看 '+(items.length-6)+' 位'}</button>}
    </div>
  </section>
}

export default function MemeDetails({row, material, meta, formatNumber, renderSong}) {
  const library = new Map((material?.related_videos || []).map(v=>[v.bvid,v]))
  const works = distinctVideos(row.related_videos, row.latest_videos).map(v=>{
    const match = library.get(v.bvid)
    return !match ? v : {...v, cover:v.cover || match.cover, author:v.author || match.author, mid:v.mid || match.mid}
  })
  const ids = new Set(works.map(v=>v.bvid))
  const extras = distinctVideos(material?.related_videos).filter(v=>!ids.has(v.bvid))
  const songs = material?.related_songs || []
  const aliases = [...new Set([...(row.aliases || []), ...(material?.aliases || [])])].filter(a=>a!==row.keyword)
  const activity = row.submission_trend ?? row
  const creators = activity.creators?.length ? activity.creators : [...new Map([...works,...extras].filter(v=>v.mid>0 || v.up_mid>0)
    .map(v=>[v.mid || v.up_mid, {mid:v.mid || v.up_mid, name:v.author || v.up_name}])).values()]
  const week = observedSeries(activity.daily_series, meta)
  return <div className="meme-details">
    <div className={week?'grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]':''}>
      {week && <MemeTrend row={activity} meta={meta}/>}
      <div className="space-y-4 min-w-0">
        {meta && (row.submission_trend || row.creator_count!=null) && <section>
          <h4>近 {row.submission_trend ? 14 : 7} 天 · {row.keyword}</h4>
          {!week && <p className="text-haze-300">等待更新七日趋势</p>}
          <p className="text-haze-300">
            {row.total_views != null && <>{row.submission_trend ? '播放合计' : '实测播放合计'} <b className="text-haze-50">{row.total_views.toLocaleString('zh-CN')}</b>
              {row.submission_trend && activity.measured_count < row.video_count && '（含估算）'} · </>}
            {activity.measured_count ?? 0} 部实测{activity.median_views!=null && ' · 实测中位数 '+formatNumber(activity.median_views)}
          </p>
          {meta.trend_available && row.joined_creators != null && <p className="mt-1">近 48 小时参与人数 {row.previous_creators} → {row.recent_creators}，新加入 {row.joined_creators} 位</p>}
        </section>}
        {aliases.length>0 && <p>别名　{aliases.join('、')}</p>}
        {!!row.related_tags?.length && <p className="text-haze-300">关联标签　{row.related_tags.map(t=>t.keyword+'（共 '+t.shared+' 部）').join('、')}</p>}
        {material?.description && !/^相关视频[：:]/.test(material.description) && <p>{material.description}</p>}
        <Creators items={creators}/>
      </div>
    </div>
    <Works title={row.name?'相关视频 · 近 30 天':'相关视频 · 代表与最新作品'} videos={works} formatNumber={formatNumber}/>
    <Works title="补充素材 · 近 30 天" videos={extras} formatNumber={formatNumber}/>
    {!!songs.length && <section><h4>相关 BGM</h4>
      {songs.map((song,i)=>renderSong ? renderSong(song,i) :
        <a className="block py-1" key={song.bvid || i} href={'https://www.bilibili.com/video/'+encodeURIComponent(song.bvid)}
          target="_blank" rel="noreferrer">{song.name}</a>)}</section>}
    {!works.length && !extras.length && !songs.length && <p className="text-haze-300">暂无关联作品</p>}
  </div>
}
