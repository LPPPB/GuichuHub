import {useEffect, useState} from 'react'
import {api} from '../utils/api'
import './AdminOverview.css'

const number = n => n == null ? '—' : Number(n).toLocaleString('zh-CN')
const clock = ts => ts ? new Date(ts * 1000).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai', hour12:false}) : '暂无记录'
const phase = {success:'成功', running:'运行中', waiting:'等待中', failed:'失败', deferred:'待续跑', partial:'部分完成', cooldown:'冷却中'}
const trigger = {startup:'启动采集', scheduled:'定时采集', manual:'手动采集'}

function History({days, now, missing}) {
  const [metric, setMetric] = useState('registered')
  const max = Math.max(1, ...days.map(d => d[metric] || 0))
  return <section className="ov-card"><div className="ov-head"><h2>近 7 天采集量</h2>
    <select aria-label="采集量指标" value={metric} onChange={e => setMetric(e.target.value)}>
      <option value="registered">全量登记视频次数</option><option value="observed">实际写入观测点数</option>
    </select></div>
    {missing.includes(metric) ? <p>此指标暂时无法获取</p> : <div className="ov-bars">{days.map(d => <div className="ov-column" key={d.day}>
      <span>{d[metric] == null ? '无记录' : number(d[metric])}{metric === 'registered' && d.incomplete && d.registered != null ? '*' : ''}</span>
      <div className="ov-track"><i style={{height:(100*(d[metric] || 0)/max)+'%'}} /></div>
      <time dateTime={d.day}>{d.day.slice(5)}</time></div>)}</div>}
    <small>北京时间 · 今日截至 {clock(now)}{metric === 'registered' && days.some(d=>d.incomplete) && ' · 部分历史批次缺少登记数，* 为已知合计'}</small>
  </section>
}

export default function AdminOverview() {
  const [state,setState] = useState({loading:true})
  useEffect(() => {
    let active=true, timer
    async function refresh() {
      const [summary, live] = await Promise.allSettled([api.adminOverview(), api.overviewLiveness()])
      if (!active) return
      const data = summary.value?.success ? summary.value.data : null
      setState(old => ({data, apiLive:live.value?.status === 'live', last:data?.now || old.last}))
      timer=setTimeout(refresh, 30000)
    }
    refresh()
    return () => {active=false; clearTimeout(timer)}
  },[])
  if (state.loading) return <p role="status">正在读取运行状态…</p>
  const d=state.data, full=d?.collection_status || {}, obs=d?.observation_status || {}, batch=d?.latest
  const working=['waiting','running'].includes(full.phase)
  const stale=d && full.last_scheduled_success_at && full.last_scheduled_success_at < d.scheduled_due
  const freshness=!d || !full.last_scheduled_success_at ? '未知' : !stale ? '按期更新' : working && full.trigger==='scheduled' ? '本轮进行中' : '滞后'
  const missing = d?.unavailable || []
  const worker=!d || missing.includes('heartbeat') ? '未知' : !d.heartbeat || d.now-d.heartbeat>120 ? '心跳超时' : '正常'
  const alarms=[]
  if (!state.apiLive && !d) alarms.push('API 暂不可达，服务状态待确认')
  else if (!d) alarms.push('运行摘要暂时无法读取')
  if (missing.length) alarms.push('部分指标暂时无法获取')
  if (worker==='心跳超时') alarms.push('Worker 心跳超时 · 最后心跳 '+clock(d.heartbeat))
  if (full.phase==='failed') alarms.push('全量采集失败 · '+(full.error_code || '请查看采集记录'))
  if (obs.phase==='failed') alarms.push('本轮观测失败')
  if (freshness==='滞后') alarms.push('定时采集未按期更新 · 上次成功 '+clock(full.last_scheduled_success_at))
  const segments=[obs.observed,obs.failed,obs.remaining]
  const total=segments.every(Number.isFinite) && segments.reduce((a,b)=>a+b,0)
  return <div className="ov">
    {alarms.length>0 && <section className="ov-alert" role="alert"><strong>需要关注</strong>{alarms.map(a=><div key={a}>{a}</div>)}<small>最近读取成功：{clock(state.last)}</small></section>}
    <div className="ov-pair"><section className="ov-card"><div className="ov-head"><h2>最近全量采集</h2><b className="ov-badge" data-phase={full.phase}>{phase[full.phase] || '未知'}</b></div>
      <strong className="ov-number">{number(batch?.registered)}</strong> 次视频登记
      <p>{trigger[batch?.trigger_source] || '暂无批次'} · 开始 {clock(batch?.started_at)} · 完成 {clock(batch?.finished_at)}
      {batch?.finished_at && ' · 耗时 '+(batch.finished_at-batch.started_at)+' 秒'}</p>
      <small>最近成功 {clock(full.last_success_at)}</small>
      <div className="ov-observation"><h3>观测队列</h3><p>成功 {number(obs.observed)} · 失败 {number(obs.failed)} · 剩余 {number(obs.remaining)}</p>
      {total>0 && <div className="ov-progress" aria-hidden="true">{segments.map((n,i)=><i key={i} style={{width:(100*n/total)+'%'}} />)}</div>}
      <small>{obs.reason==='time_budget' && obs.remaining>0 ? '本轮时间预算已用完，下轮续跑' : obs.remaining===0 ? '队列已清空' : phase[obs.phase] || '未知'} · {clock(obs.updated_at)}</small></div>
    </section><section className="ov-card"><h2>审核待办</h2>
      <a href="/admin/creators"><span>UP 主观测申请</span><b>{d?.pending != null ? number(d.pending)+' 条待审' : '未知'} →</b></a>
      <a href="/admin/memes"><span>梗库审核</span><b>{!d || missing.includes('review') ? '未知' : d.review ? '有新一期待审' : '暂无新期次'} →</b></a>
    </section></div>
    <section className="ov-card"><h2>服务状态</h2><div className="ov-services">{[
      ['API',state.apiLive || d ? '可达' : '暂不可达'],['Worker',worker],['PostgreSQL',d ? '查询正常' : '未知'],['数据新鲜度',freshness]
    ].map(([name,status])=><div key={name}><small>{name}</small><strong data-tone={['可达','正常','查询正常','按期更新'].includes(status) ? 'ok' :
        ['心跳超时','滞后','暂不可达'].includes(status) ? 'warn' : undefined}>{status}</strong></div>)}</div>
    <small>检查于 {clock(state.last)} · Worker 最后心跳 {clock(d?.heartbeat)}</small></section>
    {d ? <History days={d.days} now={d.now} missing={missing}/> : <section className="ov-card"><h2>近 7 天采集量</h2><p>暂时无法获取</p></section>}
  </div>
}
