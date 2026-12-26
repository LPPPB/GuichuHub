import {useEffect, useState} from 'react'
import {RefreshCw} from 'lucide-react'
import {api} from '../utils/api'
import MemeBoard from './MemeBoard'

function formatNumber(n) {
  if (n >= 1e8) return (n / 1e8).toFixed(1) + '亿'
  if (n >= 1e4) return (n / 1e4).toFixed(1) + '万'
  return n.toLocaleString('zh-CN')
}

export default function MemeTrial() {
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [snapshot, setSnapshot] = useState(null)
  useEffect(() => {
    let current = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const res = await api.memeReview('overview')
        if (!res.success) throw new Error(res.message || '无法获取试排数据')
        if (current) setSnapshot({
          board: res.data.preview?.shadow_tags,
          materials: res.data.current?.boards?.meme_materials,
          run: res.data.last_run,
        })
      } catch (e) {
        if (current) {
          setError(e.message || '无法获取试排数据')
          setSnapshot(null)
        }
      } finally {
        if (current) setLoading(false)
      }
    }
    load()
    return () => { current = false }
  }, [revision])

  const board = snapshot?.board
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-haze-300">
      <p>仅管理员可见 · 试排不影响公开榜单{board && snapshot.run && ' · 第 ' + snapshot.run + ' 期'}</p>
      <button type="button" disabled={loading} onClick={() => setRevision(n => n + 1)}
        className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-void-800 disabled:opacity-60">
        <RefreshCw size={15}/>{loading ? '读取中…' : '刷新试排'}
      </button>
    </div>
    {error && <p role="alert">{error}</p>}
    {!loading && !error && !board && <p role="status">暂无试排快照，请在下一期采集完成后刷新。</p>}
    {board && <MemeBoard board={board} rows={board.active} materials={snapshot.materials} formatNumber={formatNumber}/>}
  </section>
}
