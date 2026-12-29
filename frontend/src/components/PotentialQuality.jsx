import { useEffect, useState } from 'react'
import { api } from '../utils/api'
import V1Analysis from './V1Analysis'
import BacktestPanel from './BacktestPanel'

const card = 'v1-card rounded-xl border border-slate-200 p-4 space-y-3 min-w-0'
const control = 'v1-control rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white hover:border-sky-500 disabled:opacity-40 max-w-full'
const selected = 'v1-active rounded-lg bg-sky-600 text-white px-3 py-2 text-xs'
const names = {
  excluded: '留档已排除', not_published: '未发布', superseded: '已被替代', duplicate_slot: '时段重复',
  ordinary_failure: '普通观测部分失败', no_budget: '额度不足', rate_limited: '限流', time_budget: '时间不足', full_pending: '全量采集等待',
  ordinary_target: '普通观测覆盖', full_pool: '全池预选', stratum: '分层抽样', opportunistic: '随普通观测',
  interrupted: '中断', outside_window: '超窗', cooldown: '冷却中', shadow_only: '未公开', empty: '空池',
  future: '未到时段', unrecorded: '暂无记录', eligible: '定时留档', archived: '已留档', disabled: '留档停用',
  missing: '缺失', partial: '部分成功', failed: '失败', startup: '启动', manual: '手动', scheduled: '定时',
  no_snapshot: '无快照', waiting: '等待锁定', observing: '观察中', closed: '已结算', incomplete: '追踪不全',
  settling: '待结算', unavailable: '无正式追踪', untracked: '未追踪', valid: '有效', pending: '未锁定',
  counter_reset: '计数回退', invalid_stat: '统计无效', unknown: '原因未知', dry_run: '预算演练', collect: '实采',
  top10: '原始前十', low5: '低播放前五', pool: '全池', low: '起始不足十万', outside: '榜外',
  v1: 'V1', freshness: '稿龄短优先', views: '当前播放', average_speed: '平均时速',
}
const name = key => names[key] || key
const when = t => t ? new Date(t * 1000 + 28800000).toISOString().slice(5, 16).replace('T', ' ') : '—'
const cnDay = t => new Date(t * 1000 + 28800000).toISOString().slice(0, 10)
const pct = n => n == null ? '—' : (n * 100).toFixed(1) + '%'
const format = n => n == null ? '—' : n.toFixed(3)
const ratio = c => c?.total ? c.valid + '/' + c.total : '—'

function save(file, data) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  link.download = file + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function Grid({ headings, children }) {
  return <div className="overflow-auto max-h-96">
    <table className="w-full text-left text-xs whitespace-nowrap tabular-nums">
      <thead className="sticky top-0 bg-slate-50 text-slate-600"><tr>
        {headings.map(h => <th className="p-2" key={h}>{h}</th>)}
      </tr></thead>
      <tbody className="divide-y divide-slate-100 [&_td]:p-2">{children}</tbody>
    </table>
  </div>
}

function EndDate({ week, setOffset }) {
  return <label className="text-xs">截止日 <input type="date" className={control} value={cnDay(week.stop-1)}
        min={cnDay(week.now - 3650*86400)} max={cnDay(week.now)}
        onChange={e => {
          const days = (Date.parse(cnDay(week.now)) - Date.parse(e.target.value))/86400000
          if (Number.isInteger(days) && days >= 0 && days <= 3650) setOffset(days)
        }}/></label>
}

function Ledger({ week, choose, setOffset }) {
  const { slots, summary: s, budgets } = week
  const last = budgets[0]
  return <section className={card}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">七天留档核对 · {when(week.start).slice(0,5)} 至 {when(week.stop-1).slice(0,5)}</h3>
      <EndDate week={week} setOffset={setOffset}/>
      <button className={control} onClick={() => save('V1-week-' + week.start, week)}>导出时段与预算</button>
    </div>
    <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
      {[
        ['定时留档 / 计划', s.eligible + '/' + slots.length], ['发布缺档时段', s.gaps],
        ['48h 原始前十', ratio(s.top10)], ['48h 低播放前五', ratio(s.low5)],
        ['48h 全池完整 / 预选', s.full_valid + '/' + s.full_planned],
      ].map(([label, value]) => <div key={label} className="bg-slate-50 rounded-lg p-3">
        <div className="text-xs text-slate-500">{label}</div>
        <div className="text-xl font-semibold mt-1">{value}</div>
      </div>)}
    </div>
    <p className="text-xs text-slate-600">北京时间 · 覆盖按有效终点 / 固定席位统计，含未到期席位。演练数据仅供排查，不能计入实采验收。</p>
    <details><summary className="cursor-pointer text-sky-700">查看计划时段、重试和各窗有效数</summary>
      <Grid headings={['时段', '发布', '采集记录', '12h', '24h', '48h', '48h 小体量', '48h 榜外', '48h 最晚锁定', '未追踪']}>
        {slots.map(r => <tr key={r.slot}>
          <td>{when(r.slot)} {r.full && '· 全池'}</td>
          <td>{r.gap && <strong className="text-amber-700">缺档 </strong>}
            {r.batch_id ? <button className="text-sky-700 underline" onClick={() => choose(r.batch_id)}>查看留档</button> : name(r.state)}</td>
          <td>{r.attempts.map(a => '#' + a.id + ' ' + name(a.state)).join(' · ') || '—'}</td>
          {[12,24,48].map(h => <td key={h}>{ratio(r.windows?.[h])}</td>)}<td>{ratio(r.low)}</td><td>{ratio(r.outside)}</td><td>{when(r.lock_at)}</td><td>{r.untracked ?? '—'}</td>
        </tr>)}
      </Grid>
    </details>
    {last ? <details><summary className="cursor-pointer text-sky-700">{name(last.mode)} · {when(last.at)} · 本期 {budgets.length} 条日志 · 补采请求 {budgets.reduce((n,r) => n + r.requested, 0)}</summary>
      <Grid headings={['时间','模式','普通占用','可用额度','待追 BV','模拟','请求','写入','停止原因']}>
        {budgets.map((r,i) => <tr key={i}><td>{when(r.at)}</td><td>{name(r.mode)}</td>
          {['occupied','budget','due_bvs','simulated','requested','saved','stop'].map(k => <td key={k}>{r[k] ?? '—'}</td>)}</tr>)}
      </Grid></details> : <p>本期尚无预算日志</p>}
  </section>
}

function Diagnostics({ data }) {
  const d = data.diagnostics
  if (!d) return <p className="text-amber-800">仅在正式批次已结算、全池有效且重放与公开榜均一致时显示对照。</p>
  return <div>
    <p>Top {data.k} · {d.random == null ? '样本不足以区分，隐藏命中率' : '随机期望 ' + pct(d.random)} · 无变化的序列不计算相关系数</p>
    <Grid headings={['诊断排序','增速 ρ','增速命中','超随机（增速）','增量 ρ','增量命中','超随机（增量）']}>
      {Object.entries(d.models).map(([key,m]) => <tr key={key}><td>{name(key)}</td>
        {['growth','delta'].map(t => [<td key={t}>{format(m[t+'_rho'])}</td>, <td key={t+'h'}>{pct(m[t+'_hit'])}</td>, <td key={t+'l'}>{pct(m[t+'_lift'])}</td>])}</tr>)}
    </Grid>
  </div>
}

function Report({ data, quality, metric, ...analysis }) {
  const [order, setOrder] = useState('rank')
  const [query, setQuery] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const { batch, items, coverage, replay, state, horizon, reasons } = data
  const file = 'V1-' + batch.batch_id + '-' + horizon + 'h'
  const missing = items.filter(i => !['valid','pending','settling'].includes(i.status))
  const displayed = (onlyMissing ? missing : items)
    .filter(i => [i.title, i.bvid].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  if (!quality && order !== 'rank') displayed.sort((a,b) => (b.result?.[metric] ?? -Infinity) - (a.result?.[metric] ?? -Infinity))
  const match = value => value == null ? '无法核验' : value ? '一致' : '不一致'
  return <>
    <div className="flex flex-wrap gap-3 items-center">
      <strong>{name(state)}</strong><span>最晚锁定 {when(data.lock_at)}</span>
      <span>全池重放{match(replay.matched)} · 留档公开前 {replay.public_count ?? '—'} 名{match(replay.public_match)}</span>
      <button className={control} onClick={() => save(file, data)}>导出复核报告</button>
      <button className={control} onClick={() => save(file+'-missing', { ...data, items: missing, subset: 'unknown' })}>导出失访与未追踪</button>
    </div>
    {!quality && <V1Analysis data={data} metric={metric} {...analysis}/>}
    <h3 className="font-semibold">留档与固定席位覆盖</h3>
    <p className="text-xs text-slate-500 break-all">批次 {batch.batch_id} · {name(batch.trigger)} · {batch.flags.map(name).join(' / ') || '正式时段'} · 采集 #{batch.crawl_run_id ?? '—'}</p>
    {replay.differences?.length > 0 && <details className="text-amber-800">
      <summary>全池重放发现 {replay.differences.length} 个差异席位</summary>
      <Grid headings={['名次', '原始 BV', '原始分', '重放 BV', '重放分']}>
        {replay.differences.map(r => <tr key={r.rank}><td>{r.rank}</td><td>{r.saved?.bvid}</td><td>{r.saved?.score}</td>
          <td>{r.recomputed?.bvid}</td><td>{r.recomputed?.score}</td></tr>)}
      </Grid>
    </details>}
    <Grid headings={['范围','应验','有效','未知','待锁定或待结算','最终覆盖']}>
      {['pool','top10','low5','low','outside'].map(key => {
        const c = coverage[key]
        return <tr key={key}><td>{name(key)}</td><td>{c.total}</td><td>{c.valid}</td><td>{c.unknown}</td><td>{c.pending}</td>
          <td>{state === 'closed' && c.total ? pct(c.valid/c.total) : '—'}</td></tr>
      })}
    </Grid>
    <p>{Object.entries(reasons).map(([k,n]) => name(k)+' '+n).join(' · ')}</p>
    <h3 className="font-semibold">全池对照 · 严格口径</h3>
    <Diagnostics data={data}/>
    <div className="flex flex-wrap items-center gap-3">
      <h3 className="font-semibold">候选明细 · {displayed.length} 条</h3>
      <input className={control} type="search" aria-label="搜索标题或 BV" placeholder="搜索标题或 BV" value={query} onChange={e=>setQuery(e.target.value)}/>
      {!quality && <select className={control} aria-label="明细排序" value={order} onChange={e=>setOrder(e.target.value)}>
        <option value="rank">原始名次</option><option value="result">{metric==='growth'?'增速':'增量'}从高到低</option>
      </select>}
    <label className="flex items-center gap-2"><input type="checkbox" checked={onlyMissing} onChange={e => setOnlyMissing(e.target.checked)}/>仅看失访与未追踪（{missing.length}）</label>
    </div>
    <Grid headings={['原始名次','视频与追踪时间','V1 分','起始播放','终点播放','增量','增速','状态','修订']}>
      {displayed.map(i => {
        const end = i.result?.endpoint
        return <tr key={i.bvid}><td>{i.rank ?? '—'}</td>
          <td><details className="max-w-xs whitespace-normal wrap-break-word">
            <summary className="cursor-pointer text-sky-700">{i.title || i.bvid}</summary>
            <div className="leading-6">{i.bvid} · {i.reason}<br/>发布 {when(i.inputs.pub_date)} · 历史 {when(i.task.plan?.history?.previous?.observed_at)}
              <br/>起点 {when(i.t0)} · 目标 {when(i.task.due_at)}<br/>窗口 {when(i.task.opens_at)} 至 {when(i.task.closes_at)}
              <br/>实际 {when(end?.observed_at)} · {end?.source ?? '—'} · 偏差 {i.result?.offset ?? '—'} 秒
              <br/>追踪 {i.task.reasons?.map(name).join(' / ') || '—'} · 尝试 {i.result?.attempt_count ?? '—'} 次</div>
          </details></td>
          <td>{i.score ?? '—'}</td><td>{i.views}</td><td>{end?.views ?? '—'}</td>
          <td>{i.result?.delta ?? '—'}</td><td>{pct(i.result?.growth)}</td><td>{name(i.status)}</td><td>{i.task.revision ?? '—'}</td>
        </tr>
      })}
    </Grid>
  </>
}

function Batch({ id, horizon, k, ...view }) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    let live = true
    api.potentialReport(id, horizon, k).then(r => { if (live) setResult(r) })
    return () => { live = false }
  }, [id, horizon, k])
  if (!result) return <p>正在核对留档…</p>
  return result.success ? <Report data={result.data} {...view}/> : <p role="alert">{result.message}</p>
}

function Week({ offset, setOffset, quality }) {
  const [metric, setMetric] = useState('growth')
  const [result, setResult] = useState(null)
  const [id, choose] = useState('')
  const [horizon, setHorizon] = useState(48)
  const [k, setK] = useState(10)
  useEffect(() => {
    let live = true
    api.potentialWeek(offset).then(r => {
      if (!live) return
      if (r.success) {
        const { slots, batches } = r.data
        const available = [48,24,12].find(h => slots.some(s => s.trend?.[h]))
        const closed = slots.find(s => s.trend?.[available])
        setHorizon(available || 48)
        choose(closed?.batch_id || batches.find(b => b.official_slot)?.batch_id || batches[0]?.batch_id || '')
      }
      setResult(r)
    })
    return () => { live = false }
  }, [offset])
  if (!result) return <p>正在读取时段…</p>
  if (!result.success) return <p role="alert">{result.message}</p>
  const week = result.data
  return <>
    {quality && <Ledger week={week} choose={choose} setOffset={setOffset}/>}
    {!quality && <div className="flex items-center flex-wrap gap-3 text-xs">
      <span>北京时间 · {cnDay(week.start)} 至 {cnDay(week.stop-1)} · {week.summary.eligible} 个正式批次</span>
      <EndDate week={week} setOffset={setOffset}/>
    </div>}
    <section className={card}>
      {!id ? <p>本期没有可查看的 V1 留档。</p> : <>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="留档批次" className={control} value={id} onChange={e => choose(e.target.value)}>
            {week.batches.map(b => <option key={b.batch_id} value={b.batch_id}>{when(b.official_slot || b.published_at)} · {b.official_slot ? '正式' : name(b.trigger)+'（排除）'} · {b.qualified_count} 条 · {b.batch_id.slice(0,6)}</option>)}
          </select>
          {[12,24,48].map(h => <button key={h} className={horizon === h ? selected : control} aria-pressed={horizon === h} onClick={() => setHorizon(h)}>{h}h</button>)}
          <select aria-label="命中席位" className={control} value={k} onChange={e => setK(Number(e.target.value))}>
            {[5,10,20,50].map(n => <option key={n} value={n}>Top {n}</option>)}
          </select>
        </div>
        <Batch key={[id,horizon,k].join('-')} id={id} horizon={horizon} k={k} quality={quality} week={week} choose={choose} metric={metric} setMetric={setMetric}/>
      </>}
    </section>
  </>
}

export default function PotentialQuality() {
  const [tab, setTab] = useState('analysis')
  const legacy = tab === 'legacy'
  const [offset, setOffset] = useState(0)
  const [revision, refresh] = useState(0)
  return <div className="v1-panel space-y-4 text-sm min-w-0">
    <div className="flex flex-wrap gap-2">
      {[['analysis','V1 回测分析'], ['quality','留档质量'], ['legacy','历史记录分诊断']].map(([id,title]) =>
        <button key={id} className={tab===id ? selected : control} aria-pressed={tab===id} onClick={()=>setTab(id)}>{title}</button>)}
      {!legacy && <>
        <button disabled={offset > 3643} className={control} onClick={() => setOffset(offset+7)}>前七天</button>
        <button disabled={!offset} className={control} onClick={() => setOffset(Math.max(0, offset-7))}>后七天</button>
        <button className={control} onClick={() => refresh(revision+1)}>刷新</button>
      </>}
    </div>
    {legacy ? <BacktestPanel/> : <Week quality={tab==='quality'} key={offset+'-'+revision} offset={offset} setOffset={setOffset}/>}
  </div>
}
