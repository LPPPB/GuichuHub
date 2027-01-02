import { TopicSkeleton } from './LoadingSkeleton'
import { startTransition, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Disc3 } from 'lucide-react'
import { api } from '../utils/api'
import './TopicRanking.css'

export function useTopics(initial, enabled) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!enabled) return
    let active = true
    async function load() {
      try {
        const reply = await api.topics()
        if (!active) return
        startTransition(() => {
          if (reply.success) setResult(reply.data)
          else setError(reply.message || '专题暂时无法加载')
        })
      } catch {
        if (active) startTransition(() => setError('专题暂时无法加载'))
      }
    }
    load()
    return () => { active = false }
  }, [enabled])
  return { topics: result ?? initial, error }
}

export function TopicArt({topic, compact = false}) {
  return <span className={'topic-art' + (compact ? ' topic-art-small' : '')}
               style={{'--topic-color': topic.color}}>
    {topic.cover
      ? <img src={topic.cover} alt="" style={{objectPosition: '50% ' + topic.focus + '%'}} />
      : <span className="topic-record" aria-hidden="true"><Disc3 /></span>}
    <span className="topic-caption">
      <strong>{topic.name}</strong>
      {topic.subtitle && <span>{topic.subtitle}</span>}
    </span>
  </span>
}

export default function TopicRanking({topics, error}) {
  const [id, setId] = useState('')
  const [detail, setDetail] = useState(null)
  const [failure, setFailure] = useState('')
  const [index, setIndex] = useState(0)
  const [touchStart, setTouchStart] = useState(null)
  useEffect(() => {
    const sync = () => setId(window.location.pathname.split('/')[3] || '')
    sync()
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])
  useEffect(() => {
    if (!id) return
    let active = true
    setDetail(null)
    setFailure('')
    api.topic(id).then(reply => {
      if (!active) return
      if (reply.success) setDetail(reply.data)
      else setFailure(reply.message || '专题暂时无法加载')
    }).catch(() => { if (active) setFailure('专题暂时无法加载') })
    return () => { active = false }
  }, [id])
  if (id) return <section>
    <a href="/rankings/topics" className="text-sm text-primary-500">← 全部专题</a>
    {detail ? <>
      <h1 className="my-4 text-2xl font-bold" data-back-to-top-target tabIndex={-1}>{detail.name}作品播放榜</h1>
      <TopicArt topic={detail} />
      <p className="my-4 text-sm text-haze-400">已收录 {detail.count} 条 · 按累计播放量排序 · {detail.updated
        ? '最近采集 ' + new Date(detail.updated * 1000).toLocaleString('zh-CN')
        : '首期页面快照（2026 年 11 月 30 日查阅）'}</p>
      <ol className="kb-card divide-y px-5">{detail.works.map((work,i) =>
        <li key={work.bvid}><a className="flex items-center gap-4 py-4" href={'https://www.bilibili.com/video/' + work.bvid + '/'} target="_blank" rel="noopener noreferrer">
          <b>{i + 1}</b><span className="min-w-0 flex-1"><strong>{work.title}</strong>
            <small className="block text-haze-400">{work.author}{work.published && ' · ' + new Date(work.published*1000).toLocaleDateString('zh-CN')}</small></span>
          <span>{work.views.toLocaleString('zh-CN')} 播放{work.observed !== detail.updated &&
            <small className="block text-haze-400">{work.observed ? new Date(work.observed*1000).toLocaleDateString('zh-CN') : '首期快照'}</small>}</span>
        </a></li>)}</ol>
    </> : failure ? <p role="status">{failure}</p> : <TopicSkeleton/>}
  </section>
  const count = topics?.length || 0
  const pos = count ? index % count : 0
  const link = t => '/rankings/topics/' + encodeURIComponent(t.id)
  return <section>
    <h1 className="mb-4 md:mb-5 text-2xl font-bold" data-back-to-top-target={count <= 1 ? '' : undefined} tabIndex={count <= 1 ? -1 : undefined}>专题榜</h1>
    {count ? <>
      <a href={link(topics[pos])} onTouchStart={e=>setTouchStart(e.touches[0].clientX)}
         onTouchEnd={e=>{
           const delta=e.changedTouches[0].clientX-touchStart
           if (touchStart !== null && count>1 && Math.abs(delta)>50) {
             e.preventDefault()
             setIndex((pos+count+(delta<0?1:-1))%count)
           }
           setTouchStart(null)
         }}><TopicArt topic={topics[pos]} /></a>
      {count > 1 && <>
        <div className="topic-controls" role="group" aria-label="专题切换" data-back-to-top-target tabIndex={-1}>
          <button aria-label="上一个专题" onClick={() => setIndex((pos+count-1)%count)}><ChevronLeft /></button>
          <span>{pos+1} / {count}</span>
          <button aria-label="下一个专题" onClick={() => setIndex((pos+1)%count)}><ChevronRight /></button>
        </div>
        <h2 className="my-4 font-bold">全部专题</h2>
        <div className="grid gap-4 md:grid-cols-2">{topics.map(t =>
          <a key={t.id} href={link(t)}><TopicArt topic={t} compact /></a>)}</div>
      </>}
    </> : error || topics ? <p role="status">{error || '暂无已发布专题'}</p> : <TopicSkeleton/>}
  </section>
}
