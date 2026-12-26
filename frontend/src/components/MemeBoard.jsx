import {useState} from 'react'
import {Bookmark, ChevronDown, Flame, Search, TrendingUp} from 'lucide-react'

const stamp = ts => new Date(ts*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
const matches = (row,q) => [row.keyword,...(row.aliases||[]),...(row.related_tags||[]).map(t=>t.keyword)]
  .some(name=>name?.toLowerCase().includes(q))

function Works({title,items}) {
  return <div className="min-w-0"><h4 className="font-semibold mb-2">{title}</h4>
    {(items||[]).map(v=><a className="block truncate py-1 text-haze-300 hover:text-neon-rose" key={v.bvid}
      href={'https://www.bilibili.com/video/'+encodeURIComponent(v.bvid)} target="_blank" rel="noopener noreferrer">{v.title}</a>)}
    {!items?.length && <span>暂无作品</span>}</div>
}

function Spark({series=[]}) {
  const peak=Math.max(1,...series)
  return <span className="inline-flex gap-1 items-end h-8" aria-label={'七日投稿量 '+series.join('、')}>
    {series.map((value,i)=><span key={i} title={value+' 部'} className={'w-2 rounded-sm '+(i===6?'bg-neon-amber':'bg-neon-rose')}
      style={{height:Math.max(2,32*value/peak),opacity:value?1:0.15}}/>)}
  </span>
}

export default function MemeBoard({rows,board,favorite,isFav,formatNumber}) {
  const [rising,setRising]=useState(false), [query,setQuery]=useState(''), [opened,setOpened]=useState('')
  const meta=board.meta
  const list=(rising?board.rising:rows)||[]
  const q=query.toLowerCase().trim()
  const shown=list.map((row,i)=>({row,i})).filter(({row})=>matches(row,q))
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex gap-1 kb-card p-1">
        {[[false,'活跃榜',Flame],[true,'升温榜',TrendingUp]].map(([value,label,Icon])=>
          <button key={label} aria-pressed={rising===value} onClick={()=>{setRising(value);setOpened('')}}
            className={'inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold '+(rising===value?'bg-rose-600 text-white':'text-haze-300')}>
            <Icon size={16}/>{label}</button>)}
      </div>
      <label className="kb-card flex items-center gap-2 px-4 py-3 text-haze-300 w-full sm:w-72">
        <Search size={16}/><input className="bg-transparent min-w-0 flex-1 text-sm" type="search" placeholder="搜索梗名、别名或关联标签" aria-label="搜索梗名、别名或关联标签" value={query} onChange={e=>setQuery(e.target.value)}/>
      </label>
    </div>
    <div className="text-xs leading-6 text-haze-300">
      <p>{rising?'比较最近 48 小时与此前 48 小时，按新加入的 UP 主数排序。':'按近 7 个自然日参与创作的 UP 主数排序。同一作者的作品最多两部参与同分比较。'}</p>
      <p>{meta.stale?'采集延迟 · ':''}数据截至 {stamp(meta.data_as_of)}（北京） · 已观测 {meta.observed} 部，{meta.tagged} 部含标签<span className="hidden md:inline"> · 柱形表示每日投稿，末柱为今天</span></p>
    </div>
    {rising&&!meta.trend_available ? <div className="kb-card p-6">
      <h3 className="font-bold">{meta.stale?'等待下一次采集':'当前样本不足以判断升温'}</h3>
      <p className="text-sm text-haze-300 mt-2">两个窗口均需至少 50 位作者，标签覆盖达到 70%，且相差不超过 10 个百分点。</p>
      {meta.windows.map((w,i)=><p className="text-sm mt-2" key={i}>{i?'此前':'最近'} 48 小时 · {w.authors} 位作者 · {w.tagged} / {w.observed} 部含标签</p>)}
    </div> : <div className="kb-card divide-y divide-slate-400/20 overflow-hidden">
      {!shown.length && <p className="p-8 text-center">{q?'没有匹配的热点':'暂无达到条件的热点'}</p>}
      {shown.map(({row:m,i})=>{
        const open=opened===m.meme_id, saved=isFav?.(m)
        return <article key={m.meme_id} className="px-3 sm:px-5">
          <div className="flex gap-2 items-center">
            <button aria-expanded={open} onClick={()=>setOpened(open?'':m.meme_id)}
              className="flex-1 min-w-0 grid grid-cols-[2rem_minmax(0,1fr)_auto] md:grid-cols-[3rem_minmax(0,1fr)_8rem_8rem_2rem] gap-2 items-center text-left py-5">
              <span className={'font-bold tabular-nums '+(i<3?'text-neon-rose':'text-haze-400')}>{String(i+1).padStart(2,'0')}</span>
              <span className="min-w-0"><strong className="block break-words text-haze-50">{m.keyword}</strong>
                <span className="block mt-1 text-xs text-haze-300">{m.manual?'人工收录 · ':m.manual_position?'人工调序 · ':''}{m.video_count??'—'} 部作品
                {!!m.aliases?.length && ' · 又名 '+m.aliases.slice(0,2).join('、')}</span>
                {!!m.related_tags?.length && <span className="block mt-1 text-xs text-haze-300 break-words">相关 · {m.related_tags.map(t=>t.keyword).slice(0,3).join(' / ')}</span>}
              </span>
              <span className="hidden md:flex"><Spark series={m.daily_series}/></span>
              <span className="text-right text-xs text-haze-300"><strong className="text-xl text-neon-rose tabular-nums">{rising?'+'+m.joined_creators:m.creator_count??'—'}</strong> {rising?'新加入':'位 UP 主'}
                {rising&&<span className="block">{m.previous_creators} → {m.recent_creators} 人</span>}</span>
              <ChevronDown size={17} className={'hidden md:block mx-auto '+(open?'rotate-180':'')}/>
            </button>
            {favorite&&<button className="kb-icon-btn shrink-0" title="收藏热梗" aria-label={'收藏 '+m.keyword} aria-pressed={saved} onClick={()=>favorite(m)}><Bookmark size={17} fill={saved?'currentColor':'none'}/></button>}
          </div>
          {open && <div className="text-sm pb-6 space-y-3 md:pl-14">
            <p className="text-haze-300">每日投稿　{m.daily_series?.join(' · ')||'—'}　 /　播放中位数 {m.median_views==null?'—':formatNumber(m.median_views)}（{m.measured_count??0} 部实测）</p>
            {!!m.aliases?.length && <p>合并别名　{m.aliases.join('、')}</p>}
            {m.related_tags?.map(t=><p key={t.keyword}>{t.keyword} · {t.shared} 部共同作品 · {t.creator_count} 位作者{t.folded?' · 已折叠':''}</p>)}
            <div className="grid sm:grid-cols-2 gap-5"><Works title="代表作品" items={m.related_videos}/><Works title="最新投稿" items={m.latest_videos}/></div>
          </div>}
        </article>
      })}
    </div>}
  </div>
}
