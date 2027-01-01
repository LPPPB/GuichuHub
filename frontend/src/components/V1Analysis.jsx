import { trendLine } from './trendLine'
/* <!-- Lucian UX/UI Prompt #155 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#155 --> */
import { useState } from 'react'
import EChart from './EChart'
import './V1Analysis.css'

const pct = n => n == null ? '—' : (100 * n).toFixed(1) + '%'
const rho = n => n == null ? '—' : n.toFixed(3)
const label = { growth: '增速', delta: '增量' }
const value = (n, metric) => metric === 'growth' ? pct(n) : n.toLocaleString('zh-CN')
const time = ts => new Date(ts*1000+28800000).toISOString().slice(5,13).replace('T',' ')+'时'

function Scatter({ items, metric, k }) {
  const [filter, setFilter] = useState(false)
  const [selected, select] = useState(null)
  const max = Math.max(0, ...items.map(i => i.result[metric]))
  const [compress, setCompress] = useState(true)
  const project = n => compress ? Math.log1p(n) : n
  const inverse = n => compress ? Math.expm1(n) : n
  const tick = ratio => {
    const n = inverse(project(max)*ratio)
    return metric === 'growth' ? pct(n) : Math.round(n).toLocaleString('zh-CN')
  }
  const visible = filter ? items.filter(i => i.rank <= k) : items
  const cutoff = visible.at(-1)?.score
  const describe = i => '#' + i.rank + ' · ' + i.score + ' 分 · ' + value(i.result[metric], metric) + ' · ' + (i.title || i.bvid)
  return <div className="ux u155">
    <div className="inline"><h4>V1 分数与{label[metric]}</h4>
      <div className="v1-tools">
      <button className="filter" aria-pressed={compress} title="对纵轴使用 log(1 + 数值)，只改变显示比例" onClick={() => setCompress(!compress)}>对数轴</button>
      <button className="filter" aria-pressed={filter} onClick={() => { setFilter(!filter); select(null) }}>突出原榜前 {k}</button></div>
    </div>
    <div className="plot" role="group" aria-label={'V1 分数与' + label[metric] + '散点图'}>
      <div className="region" style={{ opacity: filter && cutoff != null ? 1 : 0, left: (cutoff ?? 100) + '%' }}/>
      {max > 0 && [0,.25,.5,.75,1].map(t => <small key={t} className="tick" style={{bottom:100*t+'%'}}>{tick(t)}</small>)}
      {items.map(i => {
        const muted = filter && i.rank > k
        return <button key={i.bvid} className="point" disabled={muted} aria-label={describe(i)}
          title={describe(i)} aria-pressed={selected === i}
          style={{ left: i.score+'%', bottom: 100*project(i.result[metric])/(project(max) || 1)+'%', opacity: muted ? .18 : 1 }}
          onClick={() => select(selected === i ? null : i)}/>
      })}
    </div>
    <div className="axis">{[0,25,50,75,100].map(n=><small key={n}>{n}</small>)}</div>
    <div className="status" aria-live="polite">{selected ? describe(selected) : visible.length+' 个有效终点 · 横轴为 V1 分数 · 选点查看视频'}</div>
  </div>
}

function Groups({ groups, metric }) {
  const avg = g => g['avg_'+metric]
  const max = Math.max(1e-9, ...groups.map(avg))
  return <div className="v1-groups">
    <h4>按 V1 分数分组 · 平均{label[metric]}</h4>
    {groups.length ? groups.map(g => <div key={g.name}>
      <div><span>{g.name} · {g.n} 条</span><b>{value(avg(g), metric)}</b></div>
      <div className="v1-bar"><span style={{width: (100*avg(g)/max)+'%'}}/></div>
    </div>) : <p>每组至少 5 条，同分不拆组。当前无法形成两组。</p>}
  </div>
}

function Trend({ week, data, metric, choose }) {
  const rows = week.slots.filter(s => s.batch_id).reverse().map(s => {
    const current = s.batch_id === data.batch.batch_id
    const sample = current ? data.exploration : s.trend?.[data.horizon]
    return { id:s.batch_id, name:time(s.slot), current, sample,
      score: current ? sample?.[metric].rho : sample?.[metric] }
  })
  if (!rows.length) return null
  const axis = { color:'#8092a7', fontSize:11 }
  const option = {
    animation:false, grid:{ left:36, right:20, top:14, bottom:36 },
    xAxis:{type:'category', data:rows.map(r=>r.name), axisLabel:axis},
    yAxis:{type:'value', min:-1, max:1, interval:.5, axisLabel:axis, splitLine:{lineStyle:{color:'#8497ac35'}}},
    tooltip:{trigger:'axis',renderMode:'richText', formatter:p=>{
      const r=rows[p[0]?.dataIndex]
      if (!r) return ''
      return r.name+' · ρ '+rho(r.score)+(r.sample ? ' · 有效 '+r.sample.valid+'/'+r.sample.total : '')
    }},
    series:[{...trendLine('#159abd'), symbol:'circle', data:rows.map(r=>({
      value:r.score ?? null, symbolSize:r.current?12:8, itemStyle:{color:r.current?'#df863a':'#159abd'}
    }))}]
  }
  return <section className="v1-trend">
    <h4>七天趋势 · {data.horizon}h {label[metric]}相关性</h4>
    <p>各批独立计算有效样本的 ρ，不跨批合并。仅当前批次核对重放，空缺不连线。</p>
    {rows.some(r=>r.score!=null) && <EChart option={option} height={152}
      onEvents={{ click: p => choose(rows[p.dataIndex].id) }}/>}
    <div className="v1-slots">{rows.map(r=><button key={r.id} aria-pressed={r.current} onClick={()=>choose(r.id)}>
      {r.name}<br/><strong>ρ {rho(r.score)}</strong> · {r.sample ? r.sample.valid+'/'+r.sample.total : '待核验'}
    </button>)}</div>
  </section>
}

export default function V1Analysis({ data, week, choose, metric, setMetric }) {
  const { exploration:d, coverage:{pool}, k, state } = data
  const range = d?.[metric].bounds
  const hit = range ? (range[0]===range[1] ? pct(range[0]) : range.map(pct).join(' – ')) : '—'
  const valid = data.items.filter(i=>i.status==='valid')
  const partial = pool.total !== pool.valid
  return <div className="v1-analysis">
    <header><div><h3>探索性回测</h3>
      <p>相关性仅反映有效样本。失访可能使结果偏高或偏低，不能据此决定算法晋级。</p></div>
      <div className="v1-switch">{Object.keys(label).map(t=><button key={t} aria-pressed={metric===t}
        onClick={()=>setMetric(t)}>播放{label[t]}</button>)}</div>
    </header>
    <div className="v1-stats">
      <div><span>有效终点 / 全池</span><strong>{pool.valid}/{pool.total}</strong>
        <small>{state==='closed' ? '覆盖 '+pct(pool.total ? pool.valid/pool.total : null) : '待结算 '+pool.pending} · 未知 {pool.unknown}</small></div>
      {['growth','delta'].map(t=><div key={t} className={metric===t?'v1-current':''}>
        <span>{label[t]}相关性 ρ</span><strong>{rho(d?.[t].rho)}</strong><small>Spearman · 有效子集</small>
      </div>)}
      <div><span>Top {k} {label[metric]}{partial?'命中范围':'命中率'}</span><strong>{hit}</strong>
        <small>{d?.random != null ? '全池随机基线 '+pct(d.random) : d ? 'K 须小于全池数量' : '暂无可比结果'}</small></div>
    </div>
    {!d ? <p className="v1-note">{['observing','waiting','settling'].includes(state)
      ? '窗口尚未全部结算，暂不计算相关性和命中率。'
      : '本批缺少可核验的正式结果。请查看留档质量和重放状态。'}</p> : <>
      {d.random != null && <p className="v1-note">原榜前 {k} 名中 {d.top_valid} 条有终点，不补位。
        {partial && '按失访视频排在已知结果之前或之后，给出最差与最佳可能命中率。'}边界并列席位按比例分摊。</p>}
      {d.valid<10 && <p>有效样本不足 10 条，结果波动较大。</p>}
      {(d.growth.rho==null || d.delta.rho==null) && <p>有效样本不足 5 条，或分数、结果无变化时，对应相关性不可计算。</p>}
      {valid.length>0 && <div className="v1-plots">
        <Scatter key={metric} items={valid} k={k} metric={metric}/>
        <Groups groups={d.groups} metric={metric}/>
      </div>}
    </>}
    <Trend week={week} data={data} metric={metric} choose={choose}/>
  </div>
}
