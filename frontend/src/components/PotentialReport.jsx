import { useEffect, useState } from 'react'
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

export default function PotentialReport() {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!open) return
    let active = true
    api.publicPotentialReport().then(response => {
      if (active) setResult(response)
    }).catch(() => {
      if (active) setResult({ success: false })
    })
    return () => { active = false }
  }, [open])

  return <details className="my-3 rounded-xl border border-current/10 text-xs leading-relaxed"
    onToggle={event => {
      setOpen(event.currentTarget.open)
      if (!event.currentTarget.open) setResult(null)
    }}>
    <summary className="cursor-pointer px-3 py-2 font-medium">评分回测报告 · 48 小时</summary>
    <div className="space-y-3 px-3 pb-3" aria-live="polite">
      {!result ? '正在读取回测…' : !result.success ? '报告加载失败，请收起后重试。' :
        result.data ? <Metrics data={result.data} /> : '近七天内暂无通过核对的回测报告。'}
    </div>
  </details>
}
