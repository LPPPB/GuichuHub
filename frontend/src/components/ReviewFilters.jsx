import { useEffect, useState } from 'react'
import { api } from '../utils/api'
import { check, keyOf, Sheet } from './ReviewControls'
import { reviewModels } from './MemeAssistant'
import { providers } from './ModelPicker'

export default function ReviewFilters({ filters, board, pending, rulesDirty, data, models, close, afterSave }) {
  const [snapshot, setSnapshot] = useState(null)
  const [selected, setSelected] = useState('')
  const [choices, setChoices] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [analyzed, setAnalyzed] = useState(false)
  useEffect(() => {
    let live = true
    api.vocabulary().then(check).then(value => {
      if (live) setSnapshot(value)
    }).catch(e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [])

  const options = reviewModels(models ?? data.assistant)
  const model = options.find(o => o.value === selected)
  const categories = snapshot?.rules.meme_stopwords.categories || {}
  const existing = new Set(Object.values(categories).flat().map(keyOf))
  const dictionary = new Map(data.dictionary.map(d => [d.id, d]))
  const rows = filters.rows.map(row => dictionary.get(row.meme_id)).filter(Boolean)
  const eligible = rows.filter(d => !pending.includes(d.id) &&
    ![d.name, ...d.aliases].some(w => existing.has(keyOf(w))))
  const additions = eligible.filter(d => choices[d.id]?.category)
  const groups = Object.keys(categories).map(category => ({
    category, words: additions.filter(d => choices[d.id].category === category).map(d => d.name),
  })).filter(group => group.words.length)
  const stale = filters.revision !== data.revision

  async function analyze() {
    setBusy('analyze')
    setError('')
    try {
      const result = check(await api.memeReview('assistant', 'POST', {
        mode: 'classify_filters', provider: model.provider, model: model.id, revision: model.revision,
        board, ids: eligible.map(d => d.id),
      }))
      if (result.revision !== filters.revision || result.suggestions.some(s => !Object.hasOwn(categories, s.category)))
        throw Error('榜单或分类已变化，请重新打开。')
      setChoices(Object.fromEntries(result.suggestions.map(s => [s.meme_id, s])))
      setAnalyzed(true)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }

  async function save() {
    setBusy('save')
    setError('')
    try {
      const next = { ...categories }
      for (const { category, words } of groups) next[category] = [...next[category], ...words]
      check(await api.vocabulary('PUT', {
        name: 'meme_stopwords', version: snapshot.versions.meme_stopwords, value: { categories: next },
      }))
      afterSave(additions.length)
    } catch (e) {
      setError(e.message)
      setBusy('')
    }
  }

  return (
    <Sheet title="分类过滤 · 双库停用" close={() => busy !== 'save' && close()}>
      {error && <p role="alert">{error}</p>}
      {rulesDirty ? <p>词汇管理中有未保存的规则，请先处理后再分类。</p>
        : stale ? <p>榜单已变化，请重新打开。</p>
        : !snapshot ? !error && <p>加载过滤名单…</p>
        : <>
          <p>保存后立即从热梗库和素材库长期过滤主名及别名。可在「词汇管理 → 双库停用」移除。主动搜索不受影响。</p>
          {eligible.length < filters.rows.length && <p>已跳过 {filters.rows.length - eligible.length} 个已停用、待发布或不在词典中的词。</p>}
          {!!eligible.length && <>
            {!analyzed && options.length > 0 && (
              <section className="rv-card rv-stack">
                <div className="rv-line">
                  <select aria-label="分类模型" value={model ? selected : ''} disabled={!!busy} onChange={e => setSelected(e.target.value)}>
                    <option value="">选择 AI 模型</option>
                    {options.map(o => <option key={o.value} value={o.value}>{providers[o.provider].name} · {o.name} · {o.id}</option>)}
                  </select>
                  <button className="rv-btn" disabled={!model || !!busy || !!additions.length} onClick={analyze}>
                    {busy === 'analyze' ? '分类中…' : 'AI 自动分类'}
                  </button>
                </div>
                <small>{additions.length ? '清空手动选择后可使用 AI。' :
                  '将发送 ' + eligible.length + ' 个词的名称、视频数、样例标题和分类名给所选模型，按量计费。'}</small>
              </section>
            )}
            {!options.length && <small>可手动分类。启用审核模型后可使用 AI 自动分类。</small>}
            {analyzed && <p role="status">AI 已完成分类，可修改分类或选择「保留」。</p>}
            <div className="rv-stack max-h-[45vh] overflow-y-auto">
              {eligible.map(d => (
                <div key={d.id} className="border-b pb-2">
                  <div className="rv-line">
                    <strong className="break-all">{d.name}</strong>
                    <select className="rv-end" aria-label={d.name + '的过滤分类'} disabled={!!busy}
                      value={choices[d.id]?.category || ''}
                      onChange={e => setChoices({ ...choices, [d.id]: { category: e.target.value } })}>
                      <option value="">保留</option>
                      {Object.keys(categories).map(k => <option key={k} value={k}>{k}</option>)}
                    </select>
                  </div>
                  {!!d.aliases.length && <p>关联别名 · {d.aliases.join('、')}</p>}
                  {choices[d.id]?.reason && <p>{choices[d.id].reason}</p>}
                </div>
              ))}
            </div>
            {groups.length > 0 && (
              <section className="rv-note">
                {groups.map(({ category, words }) => (
                  <p key={category}><strong>{category}</strong> · {words.join('、')}</p>
                ))}
              </section>
            )}
            <div className="rv-line">
              <button className="rv-btn" onClick={close} disabled={busy === 'save'}>取消</button>
              <button className="rv-btn solid rv-end" disabled={!!busy || !additions.length} onClick={save}>
                确认停用 {additions.length} 个词
              </button>
            </div>
          </>}
        </>}
    </Sheet>
  )
}
