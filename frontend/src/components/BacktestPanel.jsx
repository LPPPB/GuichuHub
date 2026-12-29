import { useState, useEffect } from 'react'
import { api } from '../utils/api'
import EChart from './EChart'
import {
  LineChart, Loader2, Play, AlertTriangle,
  ChevronDown, ChevronUp, RefreshCw,
} from 'lucide-react'

// 回测面板（V1 记录分事后验证）：
// 选历史批次 T → 用当时的 potential_score 榜单 → 验证 [T, T+window] 内
// 播放增量/增速是否真的和当时分数正相关（Spearman / Top-N 命中率 / 分桶单调性）。
const WINDOWS = [12, 24, 48]
const TOPS = [5, 10, 20, 50]
const SORTS = [
  { id: 'rank_at_T', label: '当时排名' },
  { id: 'views_delta', label: '播放增量' },
  { id: 'growth_rate', label: '增速' },
]

const fmt = (n) => {
  if (n == null) return '-'
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(Math.round(n))
}

export default function BacktestPanel() {
  const [batches, setBatches] = useState([])
  const [ts, setTs] = useState('')
  const [windowH, setWindowH] = useState(48)
  const [topN, setTopN] = useState(20)
  const [sortBy, setSortBy] = useState('rank_at_T')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(true)   // 批次加载中
  const [running, setRunning] = useState(false)  // 回测计算中
  const [msg, setMsg] = useState(null)
  const [expanded, setExpanded] = useState(null) // 展开复盘的行（bvid）
  const [review, setReview] = useState(null)     // {bvid, points, loading}

  useEffect(() => { loadBatches() }, [])

  const loadBatches = async () => {
    setLoading(true)
    setResult(null)
    setTs('')
    setMsg(null)
    try {
      const res = await api.getDevBacktestBatches()
      if (res.success) {
        setBatches(res.data || [])
        if (res.data?.length) {
          const cutoff = Date.now() / 1000 - (windowH + (windowH === 12 ? 1 : 2)) * 3600 - 900
          setTs(String((res.data.find(b => b.ts <= cutoff) || res.data[0]).ts))
        }
        else setMsg({ type: 'info', text: '暂无带潜力分的历史批次（等待下次定时抓取）' })
      } else {
        setMsg({ type: 'error', text: res.message || '批次加载失败' })
      }
    } catch (e) {
      setMsg({ type: 'error', text: '批次加载失败' })
    }
    setLoading(false)
  }

  const run = async () => {
    if (!ts) return
    setRunning(true)
    setMsg(null)
    setResult(null)
    setExpanded(null)
    setReview(null)
    try {
      const res = await api.runDevBacktest(Number(ts), windowH, topN)
      if (res.success && res.data?.meta?.source === 'legacy_recorded') setResult(res.data)
      else if (res.success) setMsg({ type: 'info', text: '后端尚未更新回测口径，暂不展示旧成绩' })
      else setMsg({ type: 'error', text: res.message || '回测失败' })
    } catch (e) {
      setMsg({ type: 'error', text: '回测失败（后端未启动或接口异常）' })
    }
    setRunning(false)
  }

  const toggleReview = async (bvid) => {
    if (expanded === bvid) {
      setExpanded(null)
      setReview(null)
      return
    }
    setExpanded(bvid)
    setReview({ bvid, points: null, loading: true })
    // 与后端 /api/videos/<bvid>/obs-trend 的 hours 上限(168)保持一致，
    // 超限会被后端静默截断，前端不传超限值避免"请求 300h 实返 168h"的误读
    const hours = Math.min(168, Math.ceil(Date.now() / 1000 / 3600 - Number(ts) / 3600) + windowH + 2)
    try {
      const res = await api.getVideoObsTrend(bvid, hours)
      setReview({
        bvid,
        points: res.success ? (res.data?.points || []) : [],
        loading: false,
      })
    } catch (e) {
      setReview({ bvid, points: [], loading: false })
    }
  }

  const closed = result?.meta?.state === 'closed'
  const sorted = result
    ? [...result.table].sort((a, b) => {
        if (sortBy === 'rank_at_T') return a.rank_at_T - b.rank_at_T
        if (sortBy === 'views_delta') return b.views_delta - a.views_delta
        return b.growth_rate - a.growth_rate
      })
    : []

  // ── 图表 option ──
  const scatterOption = result && {
    grid: { left: 70, right: 24, top: 24, bottom: 44 },
    tooltip: {
      trigger: 'item',
      formatter: (p) => `分 ${p.value[0]} · 增速 ${(p.value[1] * 100).toFixed(1)}%`,
    },
    xAxis: { type: 'value', name: '当时潜力分', max: 100, axisLabel: { color: '#64748b' } },
    yAxis: { type: 'value', name: `${windowH}h增速`, axisLabel: { color: '#64748b', formatter: (v) => `${(v * 100).toFixed(0)}%` } },
    series: [{
      type: 'scatter',
      data: result.scatter.map((p) => [p.score, p.growth_rate]),
      symbolSize: 8,
      itemStyle: { color: 'rgba(249,115,22,0.75)' },
    }],
  }

  const bucketOption = result && {
    grid: { left: 70, right: 24, top: 24, bottom: 44 },
    tooltip: {
      trigger: 'axis',
      formatter: (ps) => {
        const b = result.buckets[ps[0].dataIndex]
        return `${b.name}<br/>n=${b.n} · 平均增量 ${fmt(b.avg_delta)} · 平均增速 ${(b.avg_growth * 100).toFixed(1)}%`
      },
    },
    xAxis: { type: 'category', data: result.buckets.map((b) => b.name), axisLabel: { color: '#64748b', fontSize: 10 } },
    yAxis: { type: 'value', name: '平均增速', axisLabel: { color: '#64748b', formatter: (v) => `${(v * 100).toFixed(0)}%` } },
    series: [{
      type: 'bar',
      data: result.buckets.map((b) => b.avg_growth),
      barGap: '-100%',
      itemStyle: { color: '#38bdf8' },
    }],
  }

  const reviewOption = review?.points?.length && {
    grid: { left: 64, right: 64, top: 36, bottom: 30 },
    legend: { data: ['潜力分', '播放量'], textStyle: { color: '#475569', fontSize: 11 }, top: 0 },
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: review.points.map((p) => {
      const d = new Date(p.ts * 1000)
      return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:00`
    }), axisLabel: { color: '#64748b', fontSize: 10 } },
    yAxis: [
      { type: 'value', name: '潜力分', max: 100, axisLabel: { color: '#64748b' } },
      { type: 'value', name: '播放量', axisLabel: { color: '#64748b', formatter: (v) => fmt(v) } },
    ],
    series: [
      { name: '潜力分', type: 'line', data: review.points.map((p) => p.potential_score), smooth: true, yAxisIndex: 0, lineStyle: { color: '#a855f7' }, itemStyle: { color: '#a855f7' } },
      { name: '播放量', type: 'line', data: review.points.map((p) => p.views), smooth: true, yAxisIndex: 1, lineStyle: { color: '#38bdf8' }, itemStyle: { color: '#38bdf8' } },
    ],
  }

  return (
    <div className="space-y-4">
      {/* 说明 + 参数区 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="flex items-start gap-2 text-xs text-slate-500 mb-3">
          <LineChart size={14} className="mt-0.5 text-primary-500 shrink-0" />
          <p>
            历史记录分诊断 · 旧候选池可能包含超限展示分，无法代表当时的公开潜力榜，不参与算法验收。
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          {/* 批次选择 */}
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-500">历史批次（记录分）</span>
            <select
              value={ts}
              onChange={(e) => { setResult(null); setTs(e.target.value) }}
              disabled={loading || running}
              className="bg-slate-50 border border-slate-300 rounded-sm px-2 py-1.5 text-xs text-slate-800 focus:outline-hidden disabled:opacity-50 min-w-[150px]"
            >
              {loading && <option value="">加载中...</option>}
              {!loading && batches.length === 0 && <option value="">（无可用批次）</option>}
              {batches.map((b) => (
                <option key={b.ts} value={b.ts}>
                  {b.time}（{b.count} 个视频）
                </option>
              ))}
            </select>
          </label>

          {/* 窗口 */}
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-500">预测窗口</span>
            <div className="flex gap-1">
              {WINDOWS.map((w) => (
                <button
                  key={w}
                  disabled={running || loading}
                  onClick={() => { setResult(null); setWindowH(w) }}
                  className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
                    windowH === w ? 'bg-primary-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {w}h
                </button>
              ))}
            </div>
          </label>

          {/* Top N */}
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-500">Top N</span>
            <div className="flex gap-1">
              {TOPS.map((n) => (
                <button
                  key={n}
                  disabled={running}
                  onClick={() => { setResult(null); setTopN(n) }}
                  className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
                    topN === n ? 'bg-primary-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </label>

          <button
            onClick={run}
            disabled={running || !ts}
            className="flex items-center gap-1.5 px-4 py-2 bg-green-600 hover:bg-green-500 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
          >
            {running ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
            {running ? '计算中...' : '运行回测'}
          </button>

          <button
            onClick={loadBatches}
            disabled={loading || running}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm transition-colors disabled:opacity-50"
            title="刷新批次列表"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            刷新批次
          </button>

          {msg && (
            <span className={`text-xs px-2 py-1.5 rounded flex items-center gap-1 ${
              msg.type === 'error' ? 'bg-red-50 text-red-600' : 'bg-slate-100 text-slate-600'
            }`}>
              {msg.type === 'error' && <AlertTriangle size={12} />}
              {msg.text}
            </span>
          )}
        </div>
      </div>

      {/* 回测结果 */}
      {result && <Summary result={result} />}
      {closed && (
        <>
          {/* 图表 */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-3">
              <p className="text-xs text-slate-600 font-semibold mb-2">
                散点：历史分 × {windowH}h 附近增速
                <span className="text-slate-500 font-normal ml-2">右上倾斜 = 高分视频增速更快</span>
              </p>
              {result.scatter.length >= 5 && result.metrics.spearman != null
                ? <EChart option={scatterOption} height={220} />
                : <p className="text-xs text-slate-500">有效样本或差异不足</p>}
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3">
              <p className="text-xs text-slate-600 font-semibold mb-2">
                按记录分分组
                <span className="text-slate-500 font-normal ml-2">每组至少 5 条，相同分数不拆分</span>
              </p>
              {result.buckets.length > 1 ? <EChart option={bucketOption} height={220} />
                : <p className="text-xs text-slate-500">无法形成两个有效分组</p>}
            </div>
          </div>

          {/* 对照表 */}
          <div className="bg-white rounded-xl border border-slate-200">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <p className="text-xs text-slate-600 font-semibold">
                对照表：记录分排名与有效子集的{sortBy === 'growth_rate' ? '增速' : '增量'}排名
                <span className="text-slate-500 font-normal ml-2">缺失时两列排名的样本范围不同</span>
              </p>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-500">排序</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="bg-slate-50 border border-slate-300 rounded-sm px-2 py-1 text-[11px] text-slate-700 focus:outline-hidden"
                >
                  {SORTS.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="max-h-[420px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-50">
                  <tr className="text-slate-500 border-b border-slate-200">
                    <th className="px-3 py-2 text-left w-8">#</th>
                    <th className="px-3 py-2 text-left">视频</th>
                    <th className="px-3 py-2 text-right">当时分</th>
                    <th className="px-3 py-2 text-right">当时排名</th>
                    <th className="px-3 py-2 text-right">{sortBy === 'growth_rate' ? '增速' : '增量'}排名</th>
                    <th className="px-3 py-2 text-center">跟踪时长</th>
                    <th className="px-3 py-2 text-right">播放增量</th>
                    <th className="px-3 py-2 text-right">增速</th>
                    <th className="px-3 py-2 w-6" />
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((row) => {
                    const laterRank = sortBy === 'growth_rate' ? row.growth_rank : row.later_rank
                    const isOpen = expanded === row.bvid
                    return (
                      <TableRow
                        key={row.bvid}
                        row={row}
                        isOpen={isOpen}
                        onToggle={() => toggleReview(row.bvid)}
                        laterRank={laterRank}
                      />
                    )
                  })}
                  {sorted.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-3 py-6 text-center text-slate-500">
                        无有效样本（窗口内没有后续观测）
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* 展开的复盘图 */}
            {expanded && review && (
              <div className="border-t border-slate-200 px-4 py-3">
                <p className="text-xs text-slate-500 mb-2">
                  单视频复盘：<span className="text-slate-700">{expanded}</span>
                  <span className="ml-2 text-slate-500">最近观测，最多 168 小时，可能不覆盖本批次。跨批潜力分不可直接比较</span>
                </p>
                {review.loading ? (
                  <div className="flex items-center gap-2 text-xs text-slate-500 py-6">
                    <Loader2 size={14} className="animate-spin" /> 加载观测时序...
                  </div>
                ) : review.points?.length ? (
                  <EChart option={reviewOption} height={200} />
                ) : (
                  <p className="text-xs text-slate-500 py-4 text-center">该视频无观测时序数据</p>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function TableRow({ row, isOpen, onToggle, laterRank }) {
  return (
    <>
      <tr
        onClick={onToggle}
        className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
      >
        <td className="px-3 py-2 text-slate-500">{row.rank_at_T}</td>
        <td className="px-3 py-2">
          <p className="text-slate-700 line-clamp-1 max-w-[260px]">{row.title || row.bvid}</p>
          <p className="text-[10px] text-slate-500">{row.author}</p>
        </td>
        <td className="px-3 py-2 text-right text-orange-500 font-medium">{row.score?.toFixed(1)}</td>
        <td className="px-3 py-2 text-right text-slate-600">#{row.rank_at_T}</td>
        <td className="px-3 py-2 text-right text-slate-600">#{laterRank}</td>
        <td className="px-3 py-2 text-center">
          {row.tracked_hours}h
        </td>
        <td className="px-3 py-2 text-right text-slate-700">+{fmt(row.views_delta)}</td>
        <td className="px-3 py-2 text-right text-slate-700">{(row.growth_rate * 100).toFixed(1)}%</td>
        <td className="px-3 py-2 text-center text-slate-500">
          {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </td>
      </tr>
    </>
  )
}

const percent = value => value == null ? '—' : `${(value * 100).toFixed(1)}%`
const issues = {
  TOO_FEW: '有效终点少于 5 条，无法评价排序',
  CONSTANT_SCORE: '分数全部相同，无法区分排序',
  CONSTANT_VIEWS_DELTA: '播放增量没有差异',
  CONSTANT_GROWTH_RATE: '增长率没有差异',
  K_NOT_SMALLER_THAN_POOL: 'Top N 覆盖全部有效样本，命中率无区分度',
  INCOMPLETE_POOL: '有缺失终点，保留原始名次，不补位或计算全池命中率',
}
const missingReasons = {
  NO_ENDPOINT: '无合格终点', COUNTER_RESET: '播放量回退', UNVERIFIED_SOURCE: '起点来源未验证',
}

function Summary({ result }) {
  const { meta, metrics: m } = result
  const closed = meta.state === 'closed'
  const title = closed ? '已到期' : meta.state === 'waiting' ? '等待终点' : '观察中'
  const closeTime = new Date(meta.closes_at * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })
  const cards = [
    ['增速相关性 ρ', m.spearman?.toFixed(3) ?? '—'],
    ['增量相关性 ρ', m.spearman_delta?.toFixed(3) ?? '—'],
    [`Top ${meta.top_n} 增速命中率`, percent(m.hit_rate_growth)],
    [`Top ${meta.top_n} 增量命中率`, percent(m.hit_rate_delta)],
    ['随机命中基线', percent(m.random_rate)],
  ]
  return (
    <section className="bg-white border border-slate-200 rounded-xl p-4 text-xs text-slate-600 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="rounded-sm bg-sky-50 text-sky-800 px-2 py-1">{title}</strong>
        <strong>{meta.time} · {meta.window_hours}h ± {meta.tolerance_hours}h</strong>
        <span>有后续观测 {meta.n_with_followup}/{meta.n_eligible}</span>
        <span>有效终点 {meta.n_in_target_window}/{meta.n_eligible}</span>
        <span>初始超过百万播放 {meta.over_cap} 条</span>
      </div>
      <p>窗口内最后观测距起点 {meta.min_hours == null ? '暂无记录' :
        `${meta.min_hours}～${meta.max_hours} 小时，中位数 ${meta.median_hours} 小时`}。
        起始播放低于 100 的 {meta.n_scored - meta.n_eligible} 条已排除。</p>
      {!closed ? (
        <p role="status">窗口或入库缓冲尚未结束，预计北京时间 {closeTime} 后可重新运行。当前仅显示进度。</p>
      ) : (
        <>
          <p>相关性仅诊断有效子集。起点和终点须为平台实测，按批次时间选取最接近目标的记录。并列取平均秩，命中率按边界并列比例计入。</p>
          {meta.n_verified >= 5 && meta.n_verified < 10 && <p>样本不足 10 条，仅供探索。</p>}
          {meta.reasons.map(reason => <p className="text-amber-800" key={reason}>{issues[reason]}</p>)}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {cards.map(([label, value]) => (
              <div key={label} className="bg-slate-50 rounded-lg p-3">
                <p>{label}</p><p className="text-xl font-bold text-slate-800">{value}</p>
              </div>
            ))}
          </div>
          <details>
            <summary className="cursor-pointer">旧口径复核与缺失明细（{result.missing.length} 条缺失）</summary>
            <p>旧口径增速 ρ {result.legacy.spearman?.toFixed(3) ?? '—'}，取窗口内最后一条观测，可能混有估算和短时数据。</p>
            {result.missing.map(row => <p key={row.bvid}>
              #{row.rank_at_T} · {row.title || row.bvid} · {missingReasons[row.reason]} ·
              {row.last_hours == null ? ' 无后续观测' : ` 跟踪 ${row.last_hours} 小时`}
            </p>)}
          </details>
        </>
      )}
    </section>
  )
}
