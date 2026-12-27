import {useState} from 'react'
import {Bookmark, ChevronDown, Flame, Search, TrendingUp} from 'lucide-react'
import MemeDetails from './MemeDetails'
import {MemeSpark, observedSeries} from './MemeTrend'
import './MemeBoard.css'

const stamp = ts => new Date(ts*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
const matches = (row,q) => [row.keyword, row.name, ...(row.aliases||[]), ...(row.related_tags||[]).map(t=>t.keyword)]
  .some(name=>name?.toLowerCase().includes(q))

function findMaterial(row, materials) {
  return materials.find(m => m.meme_id && row.meme_id ? m.meme_id === row.meme_id :
    m.name === row.keyword || row.aliases?.includes(m.name) || m.aliases?.includes(row.keyword))
}

function Coverage({meta}) {
  return <div className="meme-sheet p-6">
    <h3 className="font-bold">{meta.stale?'等待下一次采集':'当前样本不足以判断升温'}</h3>
    <p className="text-sm text-haze-300 mt-2">两个窗口均需至少 50 位作者，标签覆盖达到 70%，且相差不超过 10 个百分点。</p>
    {meta.windows?.map((w,i)=><p className="text-sm mt-2" key={i}>{i?'此前':'最近'} 48 小时 · {w.authors} 位作者 · {w.tagged} / {w.observed} 部含标签</p>)}
  </div>
}

function Entry({row, material, rank, rising, meta, open, toggle, favorite, isFav, formatNumber, renderSong}) {
  const keyword = row.keyword || row.name
  const saved = isFav?.(row) || (material && isFav?.(material))
  const activity = row.submission_trend ?? row
  const plotted = observedSeries(activity.daily_series, meta)
  const partial = row.measured_count != null && row.measured_count < row.video_count
  const estimated = row.submission_trend?.measured_count < row.video_count
  const value = row.total_views
  const count = row.video_count ?? (!meta ? row.related_videos?.length : null)
  const badge = rising ? '+'+row.joined_creators+' 新 UP' :
    activity.creator_count != null ? activity.creator_count+' 位 UP 主' : row.trend_label || (row.name?'素材':'')
  return <article className={'meme-entry'+(open?' is-open':'')}>
    <div className="meme-line">
      <button className="meme-quote" aria-expanded={open} onClick={toggle}>
        {rank && <span className={'meme-rank'+(rank<=3?' top':'')}>{String(rank).padStart(2,'0')}</span>}
        <span className="meme-title">
          <strong>{keyword}</strong>
          <span>{row.manual?'人工收录 · ':row.manual_position?'人工调序 · ':''}
            {count!=null ? count+' 部视频' : '相关作品'}
            {row.submission_trend && row.trend_label && <span className="meme-phase"> · {row.trend_label}</span>}
            {plotted?.length===7 && !meta.stale && <span className="meme-today"> · 今日 {plotted[6]} 部</span>}
            {partial && <span> · {row.measured_count} 部实测</span>}
          </span>
        </span>
        {plotted && <MemeSpark values={plotted}/>}
        <span className="meme-value">
          {value!=null ? <strong><span className="sr-only">{partial?'实测播放小计':estimated?'总播放量（含估算）':'总播放量'}</span>{estimated && '≈'}{formatNumber(value)}{partial && '*'}{!meta && <small> 播放</small>}</strong> :
            <strong>{!meta && row.heat!=null ? '热度 '+formatNumber(row.heat) : '—'}</strong>}
          {badge && <span>{badge}</span>}
        </span>
        <ChevronDown size={16} className="meme-chevron"/>
      </button>
      {favorite && <button className="meme-save" aria-label={'收藏 '+keyword} aria-pressed={!!saved}
        onClick={()=>favorite(row)}><Bookmark size={17} fill={saved?'currentColor':'none'}/></button>}
    </div>
    {open && <MemeDetails row={row} material={material} meta={meta} formatNumber={formatNumber} renderSong={renderSong}/>}
  </article>
}

export default function MemeBoard({rows=[], board, materials=[], favorite, isFav, formatNumber=String, renderSong}) {
  const [tab,setTab] = useState('active')
  const [query,setQuery] = useState('')
  const [opened,setOpened] = useState(null)
  const meta = board?.meta
  const rising = !!meta && tab==='rising'
  const list = rising ? board.rising || [] : rows || []
  const trend = !meta && list.find(row=>row.submission_trend)?.submission_trend
  const library = materials || []
  const q = query.toLowerCase().trim()
  const entries = list.map((row,i)=>({row,rank:i+1,material:findMaterial(row, library)}))
  const shown = entries.filter(({row,material})=>matches(row,q) || (material && matches(material,q)))
  const linked = new Set(entries.map(e=>e.material))
  const extra = rising ? [] : library.filter(m=>!linked.has(m) && matches(m,q))
  const renderEntry = ({row,rank,material})=>{
    const id = (rank?'hot:':'material:') + (row.meme_id || row.keyword || row.name)
    return <Entry key={id} row={row} rank={rank} material={material} rising={rising} meta={rank?(meta ?? row.submission_trend):null}
      open={opened===id} toggle={()=>setOpened(opened===id?null:id)}
      favorite={favorite} isFav={isFav} formatNumber={formatNumber} renderSong={renderSong}/>
  }
  return <div className="meme-board">
    <div className="meme-tools">
      {meta && <div className="meme-tabs" role="group" aria-label="热梗榜单">
        {[['active','活跃榜',Flame],['rising','升温榜',TrendingUp]].map(([value,label,Icon])=>
          <button key={label} aria-pressed={tab===value} onClick={()=>{setTab(value);setOpened(null)}}>
            <Icon size={16}/>{label}</button>)}
      </div>}
      <label className="meme-find"><Search size={16}/><input type="search" placeholder="搜索梗名、别名或关联标签"
        aria-label="搜索梗名、别名或关联标签" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    </div>
    {meta && <div className="meme-caption">
      <span>{rising?'比较相邻两个 48 小时，按新加入的 UP 主数排序':'近 7 天按参与 UP 主数排序'} · 折线为每日投稿量</span>
      <span>{meta.stale?'采集延迟 · ':''}截至 {stamp(meta.data_as_of)}（北京） · {meta.tagged} / {meta.observed} 部含标签</span>
    </div>}
    {trend && <div className="meme-caption">
      <span>近 14 天按热度排序 · 折线为近 7 天每日投稿量</span>
      <span>截至 {stamp(trend.data_as_of)}（北京）{list.some(r=>r.submission_trend?.measured_count < r.video_count) && ' · ≈ 表示含估算播放量'}</span>
    </div>}
    {rising && !meta.trend_available ? <Coverage meta={meta}/> :
      <div className="meme-sheet">
        {!!shown.length && (meta || trend) && <div className="meme-columns"><span>排名　关键词</span><span>7 日投稿趋势</span><span>总播放量</span></div>}
        {shown.map(renderEntry)}
        {shown.some(({row})=>row.total_views!=null && row.measured_count!=null && row.measured_count<row.video_count) &&
          <p className="text-xs text-haze-300 p-3">* 部分视频缺少播放数据，仅合计已实测的作品。</p>}
        {!shown.length && !extra.length && <p className="p-8 text-center">{q?'没有匹配的热点':meta?'暂无达到条件的热点':'暂无热梗数据'}</p>}
      </div>}
    {!!extra.length && <section>
      <h3 className="font-bold mb-3">更多素材 <span className="text-xs font-normal text-haze-300">近 30 天 · {extra.length} 个关键词</span></h3>
      <div className="meme-sheet">{extra.map(row=>renderEntry({row,material:row}))}</div>
    </section>}
  </div>
}
