import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, X } from 'lucide-react'
import './PotentialReport.css'
import { api } from '../utils/api'

const pct = value => (value * 100).toFixed(1) + '%'
const when = slot => new Date((slot + 28800) * 1000).toISOString().slice(0, 16).replace('T', ' ')

function Metrics({ data }) {
  const { slot, total, valid, top_valid, growth_bounds: bounds, random } = data
  const partial = valid < total
  return <>
    <p>V1 · {when(slot)}（北京时间）定时榜单 · 已核对原榜</p>
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
      {[
        ['全池有效追踪', valid + ' / ' + total],
        ['前十有效追踪', top_valid + ' / ' + Math.min(10, total)],
        [partial ? '前十命中范围' : '前十命中率', !bounds ? '—' :
          bounds[0] === bounds[1] ? pct(bounds[0]) : bounds.map(pct).join(' ～ ')],
        ['随机选取期望', random == null ? '—' : pct(random)],
      ].map(([label, value]) => <div key={label}>
        <dt className="opacity-80">{label}</dt>
        <dd className="text-sm font-semibold">{value}</dd>
      </div>)}
    </dl>
    <p>原榜前十中，有多少在约 48 小时后进入同批播放增长率前十？增长率按新增播放除以起始播放计算，边界并列按比例分配名额。随机选十条的预期命中率为 10 ÷ 候选数。</p>
    {!bounds ? <p>有效追踪为空或候选不足 11 条，无法比较。</p> :
      partial && <p className="font-medium">有 {total - valid} 条缺少有效追踪。上下限分别按缺失结果最不利和最有利的情况计算，并非统计置信区间。</p>}
    <p>仅反映近七天内最新到期批次的表现。潜力分用于同批排序，不代表单条视频的爆火概率。</p>
  </>
}

const compact = n => Number((n * 100).toFixed(1)) + '%'

export default function PotentialReport() {
  const panel = useRef(null)
  const [attempt, retry] = useState(0)
  const [result, setResult] = useState(null)
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const response = await api.publicPotentialReport()
        if (active) setResult(response)
      } catch {
        if (active) setResult({ success: false })
      }
    }
    load()
    return () => { active = false }
  }, [attempt])

  if (!result) return <p className="py-2 text-xs" role="status">正在读取回测…</p>
  if (!result.success) return <p className="py-2 text-xs">回测加载失败。
    <button className="underline" onClick={() => { setResult(null); retry(attempt + 1) }}>重试</button>
  </p>
  if (!result.data?.total) return <p className="py-2 text-xs">近七天内暂无通过核对的回测报告。</p>

  const { slot, total, valid, top_valid, growth_bounds: bounds, random } = result.data
  const seats = Math.min(10, total)
  const hit = !bounds ? '—' : bounds[0] === bounds[1] ? compact(bounds[0]) : bounds.map(compact).join('–')
  return <section className="potential-summary" aria-label="评分回测摘要">
    <div className="potential-grid">
      <div className="potential-hit">
        <span>48 小时 · 前十命中{valid < total ? '范围' : '率'}</span>
        <strong>{hit}</strong>
        <button onClick={() => panel.current.showModal()} aria-haspopup="dialog">
          查看回测面板 <ArrowUpRight size={15} />
        </button>
      </div>
      <div className="potential-tracking">
        <div>前十有效追踪<strong>{top_valid} / {seats}</strong></div>
        <div className="potential-meter" aria-hidden="true">
          {Array.from({ length: seats }, (_, i) => <i key={i} data-filled={i < top_valid} />)}
        </div>
      </div>
      <div>全池覆盖<strong>{compact(valid / total)}</strong></div>
      <div>随机基准<strong>{random == null ? '—' : compact(random)}</strong></div>
    </div>
    <p>V1 · {when(slot)} 北京时间 · 有效追踪 {valid}/{total} 条</p>
    <dialog ref={panel} aria-label="公开回测面板" className="potential-panel">
      <header className="flex items-center justify-between">
        <h3 className="text-base font-semibold">评分回测 · 48 小时</h3>
        <button aria-label="关闭回测面板" className="p-2" onClick={() => panel.current.close()}><X size={18}/></button>
      </header>
      <Metrics data={result.data} />
    </dialog>
  </section>
}
