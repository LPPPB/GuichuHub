import { useEffect, useState } from 'react'
import { api } from '../utils/api'
import { check, keyOf, wordsOf, date, Sheet, Pager } from './ReviewControls'

export const ruleNames = { meme_stopwords: '双库停用', tag_filters: '标签过滤', danmaku_filters: '弹幕过滤' }
const effects = {
  meme_stopwords: '保存后立即影响热梗库和素材库，同一梗的别名也受影响。主动搜索不会自动停止。',
  tag_filters: '标签热度立即重算，派生素材在下次全量采集时更新。二字放行优先于普通停用。',
  danmaku_filters: '立即影响弹幕词云与升温榜。白名单优先，不改变两库展示。',
}
const fields = {
  ad_keywords: '品牌 · 子串',
  activity_keywords: '活动 · 子串',
  allowed_two_char: '二字放行',
  allowed_exact: '优先放行',
  bad_exact: '精确屏蔽',
  bad_substr: '子串屏蔽',
}
function groups(v) {
  return [
    ...Object.entries(v.categories || {}).map(([key, words]) => ({ key, words, category: true })),
    ...Object.entries(v)
      .filter(([k]) => k !== 'categories')
      .map(([key, words]) => ({ key, words })),
  ]
}
function differences(v, base) {
  const before = new Map(groups(base).map((g) => [JSON.stringify([g.category, g.key]), new Set(g.words)]))
  return groups(v).flatMap((g) => {
    const old = before.get(JSON.stringify([g.category, g.key])) || new Set()
    const current = new Set(g.words),
      title = g.category ? g.key : fields[g.key]
    return [
      ...g.words.filter((w) => !old.has(w)).map((w) => ({ title, w, add: true })),
      ...[...old].filter((w) => !current.has(w)).map((w) => ({ title, w, add: false })),
    ]
  })
}

export function Diagnostics({ draft = {}, initial = '', snapshot, compact = false }) {
  const [text, setText] = useState(initial),
    [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const stamp = JSON.stringify([draft, snapshot?.versions])
  useEffect(() => {
    setText(initial)
    setResult(null)
  }, [initial])
  async function test() {
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const data = check(await api.vocabulary('POST', { words: wordsOf(text), draft }))
      setResult({ ...data, stamp, text })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  function decision(scope) {
    return (
      (scope.accepted ? '放行' : '过滤') +
      ' · ' +
      scope.category +
      (scope.matched ? '「' + scope.matched + '」' : '')
    )
  }
  return (
    <div className="rv-stack">
      <h3>规则诊断</h3>
      <p>
        {Object.keys(draft).length ? '对比线上与本页未保存规则，试算不会写入。' : '仅测试已保存规则。'}{' '}
        放行不保证上榜。每行一个词，保留词内空格，最多 50 个。
      </p>
      <textarea
        rows={compact ? 1 : 3}
        aria-label="测试词语"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="输入要排查的词"
      />
      <button className="rv-btn" disabled={busy || !text.trim()} onClick={test}>
        {Object.keys(draft).length ? '试算未保存规则' : '测试线上规则'}
      </button>
      {error && <p role="alert">{error}</p>}
      {result &&
        result.stamp === stamp &&
        result.text === text &&
        result.current.map((item, i) => (
          <div className="rv-note" key={i}>
            <b>{item.word}</b>
            {Object.entries({ meme: '热梗候选', tag: '标签', danmaku: '弹幕' }).map(([k, label]) => (
              <p key={k}>
                {label}　{decision(item.scopes[k])}
                {result.draft && <strong> → 草稿 {decision(result.draft[i].scopes[k])}</strong>}
              </p>
            ))}
          </div>
        ))}
    </div>
  )
}

export function CommonWords() {
  const [data, setData] = useState(null),
    [query, setQuery] = useState(''),
    [page, setPage] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    api
      .getWordRulesOverview()
      .then(check)
      .then(setData)
      .catch((e) => setError(e.message))
  }, [])
  const items = (data?.common_stopwords || []).filter((w) => keyOf(w).includes(keyOf(query)))
  return (
    <div className="rv-card rv-stack">
      <h3>公共词 · 只读</h3>
      <p>公共词由系统维护。例外请在标签或弹幕场景中放行。</p>
      {error && <p role="alert">{error}</p>}
      <input
        placeholder="查找公共词"
        aria-label="查找公共词"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setPage(0)
        }}
      />
      <p>
        {items.length} 个匹配 · 数字例外 {data?.numeric_allowlist?.join('、')}
      </p>
      <div className="rv-line">
        {items.slice(page * 80, page * 80 + 80).map((w) => (
          <span className="rv-chip" key={w}>
            {w}
          </span>
        ))}
      </div>
      <Pager page={page} total={Math.ceil(items.length / 80)} onChange={setPage} />
    </div>
  )
}

export default function DevPanel({
  scope,
  value,
  base,
  history,
  update,
  save,
  reload,
  linked = '',
  dictionary = [],
  pending = [],
  busy,
}) {
  const [existing] = useState(() => {
    if (!linked) return ''
    const entry = dictionary.find((d) => [d.name, ...d.aliases].some((w) => keyOf(w) === keyOf(linked)))
    const names = new Set([linked, entry?.name, ...(entry?.aliases || [])].filter(Boolean).map(keyOf))
    return groups(value).flatMap((g) => g.words).find((w) => names.has(keyOf(w))) || ''
  })
  const [group, setGroup] = useState(0),
    [query, setQuery] = useState(existing),
    [page, setPage] = useState(0)
  const [input, setInput] = useState(existing ? '' : linked),
    [category, setCategory] = useState('')
  const [confirm, setConfirm] = useState(false),
    [error, setError] = useState('')
  const options = groups(value),
    selected = options[group] || options[0]
  const diff = differences(value, base)
  const matches = options.flatMap((g, i) =>
    query || g === selected
      ? g.words.filter((w) => keyOf(w).includes(keyOf(query))).map((w) => ({ w, g, i }))
      : [],
  )
  const current = Math.max(0, Math.min(page, Math.ceil(matches.length / 48) - 1))
  function change(g, words) {
    update(
      g.category
        ? { ...value, categories: { ...value.categories, [g.key]: words } }
        : { ...value, [g.key]: words },
    )
  }
  function add() {
    const words = wordsOf(input)
    if (!words.length) return
    if (selected.key === 'allowed_two_char' && words.some((w) => [...w].length !== 2))
      return setError('二字放行只接受两个字符的词')
    if (words.every((w) => selected.words.includes(w))) return setError('该组已包含这些词')
    change(selected, [...new Set([...selected.words, ...words])])
    setInput('')
    setQuery('')
    setPage(0)
    setError('')
  }
  function create() {
    const k = category.trim()
    if (!k || Object.hasOwn(value.categories, k)) return
    update({ ...value, categories: { ...value.categories, [k]: [] } })
    setGroup(Object.keys(value.categories).length)
    setCategory('')
    setQuery('')
  }
  const affected =
    scope === 'meme_stopwords'
      ? dictionary.filter((d) =>
          [d.name, ...d.aliases].some((w) => diff.some((x) => x.add && keyOf(x.w) === keyOf(w))),
        )
      : []
  const conflict = affected.some((d) => pending.includes(d.id))
  const saving = async () => {
    try {
      await save()
      setConfirm(false)
      setError('')
    } catch (e) {
      setError(e.message)
      setConfirm(false)
    }
  }
  return (
    <div className="rv-stack">
      <section className="rv-card rv-stack">
        <div className="rv-line">
          <h3>{ruleNames[scope]}</h3>
          <span className="rv-chip">{diff.length} 项未保存</span>
          <button className="rv-link rv-end" onClick={reload}>
            重新加载
          </button>
        </div>
        <p>{effects[scope]}</p>
        <input
          aria-label="搜索所有分类"
          placeholder="在本场景全部分类中搜索"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setPage(0)
          }}
        />
        <div className="rv-line">
          <select
            aria-label="编辑分组"
            value={options.indexOf(selected)}
            onChange={(e) => {
              setGroup(+e.target.value)
              setQuery('')
              setPage(0)
            }}
          >
            {options.map((g, i) => (
              <option key={i} value={i}>
                {g.category ? g.key + ' · 整词' : fields[g.key]} ({g.words.length})
              </option>
            ))}
          </select>
          {value.categories && (
            <details>
              <summary>添加分类</summary>
              <input aria-label="新分类" value={category} onChange={(e) => setCategory(e.target.value)} />
              <button className="rv-link" onClick={create}>
                创建分类
              </button>
            </details>
          )}
        </div>
        <div className="rv-line">
          {matches.slice(current * 48, current * 48 + 48).map(({ w, g, i }) => (
            <button
              key={i + '-' + w}
              className="rv-chip"
              title={'删除 ' + w}
              onClick={() =>
                change(
                  g,
                  g.words.filter((v) => v !== w),
                )
              }
            >
              {query ? (g.category ? g.key : fields[g.key]) + ' · ' : ''}
              {w} ×
            </button>
          ))}
        </div>
        <Pager page={current} total={Math.ceil(matches.length / 48)} onChange={setPage} />
        <p>{matches.length} 个匹配 · 点 × 加入待删除列表，保存前不会生效。</p>
        <div className="rv-line">
          <input
            className="rv-grow"
            aria-label="添加规则词"
            placeholder="输入词，多个用逗号分隔"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) add()
            }}
          />
          <button className="rv-btn" disabled={!selected || !input.trim()} onClick={add}>
            添加到当前组
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {input.trim() && <p>输入中的词尚未添加，按回车确认。</p>}
        <div className="rv-line">
          <button
            className="bg-primary-500 text-white rounded-lg px-4 py-2 font-semibold hover:bg-primary-700"
            disabled={busy || !!input.trim() || !diff.length}
            onClick={() => setConfirm(true)}
          >
            保存{ruleNames[scope]} · {scope === 'tag_filters' ? '分阶段生效' : '立即生效'}
          </button>
          <button className="rv-link" disabled={busy || !diff.length} onClick={() => update(base)}>
            放弃本场景修改
          </button>
        </div>
      </section>
      <section className="rv-card rv-stack">
        <Diagnostics draft={diff.length ? { [scope]: value } : {}} initial={linked || diff[0]?.w || ''} />
      </section>
      <details className="rv-card">
        <summary>规则修改记录 · 最近 20 次</summary>
        {history?.length ? (
          history.map((r) => (
            <p key={r.version}>
              {date(r.at)} · v{r.version}　
              {['added', 'removed']
                .map((k) =>
                  r.changes[k]
                    .map(([g, w]) => (k === 'added' ? '＋' : '－') + (fields[g] || g) + ' / ' + w)
                    .join('、'),
                )
                .join(' ')}
            </p>
          ))
        ) : (
          <p>暂无记录</p>
        )}
      </details>
      {confirm && (
        <Sheet title={'保存' + ruleNames[scope]} close={() => !busy && setConfirm(false)}>
          <aside className="rv-note">{effects[scope]}</aside>
          {diff.map(({ title, w, add }, i) => (
            <p key={i}>
              {add ? '新增' : '移除'} · {title} · {w}
            </p>
          ))}
          {affected.length > 0 && (
            <p>
              涉及已知梗 {affected.length} 个：
              {affected
                .slice(0, 20)
                .map((d) => d.name)
                .join('、')}
            </p>
          )}
          {conflict && <p role="alert">发布单已有相关修改，请先核对或移除。</p>}
          <button className="bg-primary-500 text-white rounded-lg px-4 py-2 font-semibold hover:bg-primary-700" disabled={conflict || busy} onClick={saving}>
            确认保存本场景
          </button>
        </Sheet>
      )}
    </div>
  )
}
