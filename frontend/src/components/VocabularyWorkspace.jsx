import { useEffect, useRef, useState } from 'react'
import { BookOpen, Search, ScanSearch, Ban, Tags, MessagesSquare, Library, BookPlus } from 'lucide-react'
import DevPanel, { CommonWords, Diagnostics, ruleNames } from './DevPanel'
import { Sheet, Pager, check, keyOf, wordsOf, labels } from './ReviewControls'
import { api } from '../utils/api'

export const vocabTabs = [
  ['lookup', '查词与诊断', Search],
  ['dictionary', '梗词典', BookOpen],
  ['seeds', '主动搜索词', ScanSearch],
  ['meme_stopwords', '双库停用', Ban],
  ['tag_filters', '标签过滤', Tags],
  ['danmaku_filters', '弹幕过滤', MessagesSquare],
  ['common', '公共词', Library],
]
const matches = (d, q) => [d.name, ...d.aliases].some((w) => keyOf(w).includes(keyOf(q)))
function Lookup({ dictionary, select, value, label }) {
  const [q, setQ] = useState('')
  const chosen = dictionary.find((r) => r.id === value)
  return (
    <div>
      <b>
        {label} · {chosen?.name || '未选择'}
      </b>
      <input aria-label={label} value={q} placeholder="按主名或别名检索" onChange={(e) => setQ(e.target.value)} />
      {q && (
        <div className="rv-options">
          {dictionary
            .filter((d) => matches(d, q))
            .slice(0, 30)
            .map((d) => (
              <button
                key={d.id}
                className="rv-btn"
                onClick={() => {
                  select(d.id)
                  setQ('')
                }}
              >
                {d.name}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}

export function DictionaryForm({ form, close, dictionary, stage, addDictionary, board, data, blocked }) {
  const row = dictionary.find((r) => r.id === form.id)
  const [name, setName] = useState(row?.name || ''),
    [aliases, setAliases] = useState(row?.aliases.join('，') || '')
  const [target, setTarget] = useState(form.target || ''),
    [source, setSource] = useState(form.id || '')
  const [bvs, setBvs] = useState(''),
    [dest, setDest] = useState(''),
    [position, setPosition] = useState('')
  const [error, setError] = useState(''),
    [proof, setProof] = useState(null)
  const merge = form.type === 'merge',
    supplement = form.type === 'add',
    split = form.type === 'split'
  const find = (id) => dictionary.find((d) => d.id === id)
  useEffect(() => {
    if (!merge || !source || !target || source === target) return
    let alive = true
    setProof(null)
    async function load(id) {
      const evidence = check(
        await api.memeReview('evidence?board=' + board + '&meme_id=' + encodeURIComponent(id)),
      )
      return evidence
    }
    Promise.all([load(source), load(target)])
      .then(([a, b]) => {
        const left = new Set(a.items.map((r) => r.bvid)),
          right = new Set(b.items.map((r) => r.bvid))
        if (alive)
          setProof({
            left: [...left].filter((v) => !right.has(v)),
            right: [...right].filter((v) => !left.has(v)),
            shared: [...left].filter((v) => right.has(v)),
            partial: a.next_offset != null || b.next_offset != null,
          })
      })
      .catch((e) => {
        if (alive) setError(e.message)
      })
    return () => {
      alive = false
    }
  }, [source, target, merge, board])
  function submit() {
    if (supplement) {
      const bvids = wordsOf(bvs)
      if (bvids.length > 20 || bvids.some((v) => !/^BV[A-Za-z0-9]{10}$/.test(v)))
        return setError('请检查 BV 号格式，最多关联 20 个视频')
      if (!dest || blocked(row.name)) return setError('请选择目标库，并先解除双库停用')
      stage({
        action: 'add',
        meme_id: row.id,
        board: dest,
        ...(position ? { position: +position } : {}),
        ...(bvids.length ? { bvids } : {}),
      })
    } else if (merge) {
      if (!find(source) || !find(target) || target === source) return setError('请选择两个不同的词条')
      addDictionary([{ action: 'merge', source, target }])
    } else if (split) {
      if (!target) return setError('请选择要拆出的别名')
      addDictionary([
        { action: 'edit', id: row.id, name: row.name, aliases: row.aliases.filter((w) => w !== target) },
        { action: 'register', name: target, aliases: [] },
      ])
    } else {
      if (!name.trim()) return setError('请填写主名')
      addDictionary([
        {
          ...(row ? { action: 'edit', id: row.id } : { action: 'register' }),
          name: name.trim(),
          aliases: wordsOf(aliases),
        },
      ])
    }
    close()
  }
  return (
    <Sheet
      title={
        merge
          ? '合并同义词'
          : supplement
            ? '补录 · ' + name
            : split
              ? '拆分别名'
              : row
                ? '编辑主名与别名'
                : '登记新梗'
      }
      close={close}
    >
      {merge ? (
        <>
          <Lookup dictionary={dictionary} value={source} select={setSource} label="并入词" />
          <button
            className="rv-link"
            onClick={() => {
              setSource(target)
              setTarget(source)
            }}
          >
            ⇅ 调换方向
          </button>
          <Lookup dictionary={dictionary} value={target} select={setTarget} label="保留主名" />
          <aside className="rv-note">
            将「{find(source)?.name || '未选'}」并入「{find(target)?.name || '未选'}」，旧名归为别名。两库按 BV
            去重重算，原搜索词不变。
          </aside>
          {proof && (
            <div>
              <h3>
                {labels[board]} · {proof.partial ? '各取前 100 条样本' : '本期证据'}
              </h3>
              {['left', 'shared', 'right'].map((k, i) => (
                <details key={k}>
                  <summary>
                    {['并入词独有', '共同视频', '保留词独有'][i]} · {proof[k].length} 个 BV
                  </summary>
                  {proof[k].map((bv) => (
                    <a
                      className="rv-link"
                      key={bv}
                      href={'https://www.bilibili.com/video/' + encodeURIComponent(bv)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {bv}{' '}
                    </a>
                  ))}
                </details>
              ))}
            </div>
          )}
          {data.adjustments?.some((a) => [source, target].includes(a.meme_id)) && (
            <p>涉及已有调整，请在预览中核对位置和关联视频。</p>
          )}
        </>
      ) : supplement ? (
        <>
          <p>补录生效 24 小时。未采集的 BV 无法关联，超期视频不会显示。</p>
          <select
            aria-label="目标库"
            value={dest}
            onChange={(e) => {
              setDest(e.target.value)
              setPosition('')
            }}
          >
            <option value="">请选择目标库</option>
            {Object.entries(labels).map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
          <select
            aria-label="补录位置"
            disabled={!dest}
            value={position}
            onChange={(e) => setPosition(e.target.value)}
          >
            <option value="">默认位置</option>
            {Array.from({ length: dest === 'hot_memes' ? 30 : 10 }, (_, i) => (
              <option key={i} value={i + 1}>
                第 {i + 1} 位
              </option>
            ))}
          </select>
          <textarea
            aria-label="关联已采集 BV"
            placeholder="可选，多个 BV 用逗号或换行分隔"
            value={bvs}
            onChange={(e) => setBvs(e.target.value)}
          />
        </>
      ) : split ? (
        <>
          <p>从「{name}」移除别名，并登记为独立词条。需一并发布两项修改。</p>
          <select aria-label="拆出别名" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">选择别名</option>
            {row.aliases.map((w) => (
              <option key={w}>{w}</option>
            ))}
          </select>
        </>
      ) : (
        <>
          <label>
            主名
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            别名
            <textarea
              value={aliases}
              onChange={(e) => setAliases(e.target.value)}
              placeholder="多个叫法以逗号或换行分隔"
            />
          </label>
          <p>改名时旧主名保留为别名。词典发布后长期生效。</p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="rv-btn solid" onClick={submit}>
        加入审核发布单
      </button>
    </Sheet>
  )
}

export function VocabularyWorkspace({
  view,
  go,
  dictionary,
  open,
  edit,
  linked,
  seedPanel,
  dirtyChanged,
  afterSave,
  pending,
  active,
  blocked,
  seeds,
}) {
  const [snapshot, setSnapshot] = useState(null),
    [drafts, setDrafts] = useState({})
  const [query, setQuery] = useState(''),
    [page, setPage] = useState(0),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(''),
    [confirm, setConfirm] = useState(false)
  const scope = Object.hasOwn(ruleNames, view) ? view : null
  const filtered = dictionary.filter((d) => matches(d, query))
  const size = view === 'lookup' ? 8 : 16
  const current = Math.max(0, Math.min(page, Math.ceil(filtered.length / size) - 1))
  const searchSet = new Set(seeds.map(keyOf))
  const dirty = Object.keys(drafts).length > 0
  useEffect(() => {
    const selected = document.querySelector('.rv-menu [aria-current]')
    if (selected?.parentElement.scrollWidth > selected?.parentElement.clientWidth) {
      selected.parentElement.scrollLeft = selected.offsetLeft - selected.parentElement.offsetLeft - 8
    }
  }, [view])
  useEffect(() => dirtyChanged(dirty), [dirty, dirtyChanged])
  const request = useRef(0)
  async function load() {
    const id = ++request.current
    setError('')
    try {
      const fresh = check(await api.vocabulary())
      if (id !== request.current) return
      setSnapshot(fresh)
      setDrafts({})
    } catch (e) {
      if (id === request.current) setError(e.message)
    }
  }
  useEffect(() => {
    if (active && !dirty && !busy) load()
  }, [active])
  useEffect(() => {
    setNotice('')
    setPage(0)
  }, [view])
  async function save() {
    setBusy(true)
    try {
      const next = check(
        await api.vocabulary('PUT', { name: scope, version: snapshot.versions[scope], value: drafts[scope] }),
      )
      setSnapshot((s) => ({
        ...s,
        versions: { ...s.versions, [scope]: next.version },
        rules: { ...s.rules, [scope]: next.value },
      }))
      setDrafts((prev) => {
        const copy = { ...prev }
        delete copy[scope]
        return copy
      })
      setNotice(ruleNames[scope] + '已保存 · v' + next.version)
      window.dispatchEvent(new Event('kichu:word-rules-changed'))
      afterSave()
      try {
        const fresh = check(await api.vocabulary())
        setSnapshot((s) => ({ ...s, history: fresh.history }))
      } catch {
        setNotice('规则已保存，历史记录暂时未刷新。')
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="rv-vocab">
      <div className="rv-card rv-menu" role="navigation" aria-label="词汇管理场景">
        {vocabTabs.map(([key, title, Icon]) => (
          <button
            key={key}
            disabled={busy}
            aria-current={view === key ? 'page' : undefined}
            onClick={() => go(key)}
          >
            <Icon size={17} />
            {title}
            {drafts[key] && <small>未保存</small>}
          </button>
        ))}
      </div>
      <div className="rv-stack">
        {notice && <p role="status">{notice}</p>}
        {error && (
          <p role="alert">
            {error} <button onClick={() => (dirty ? setConfirm(true) : load())}>重试</button>
          </p>
        )}
        {view === 'seeds' && seedPanel}
        {view === 'common' && <CommonWords />}
        {scope && snapshot && (
          <DevPanel
            key={scope + linked}
            scope={scope}
            linked={scope === 'meme_stopwords' ? linked : ''}
            value={drafts[scope] || snapshot.rules[scope]}
            base={snapshot.rules[scope]}
            history={snapshot.history[scope]}
            dictionary={dictionary}
            pending={pending}
            busy={busy}
            reload={() => (dirty ? setConfirm(true) : load())}
            save={save}
            update={(v) => {
              ++request.current
              setDrafts((d) => {
                const next = { ...d, [scope]: v }
                if (JSON.stringify(v) === JSON.stringify(snapshot.rules[scope])) delete next[scope]
                return next
              })
            }}
          />
        )}
        {confirm && (
          <Sheet title="重新加载所有规则" close={() => setConfirm(false)}>
            <p>将放弃所有场景的未保存规则，审核发布单和搜索词不受影响。</p>
            <button
              className="rv-btn solid"
              onClick={() => {
                setConfirm(false)
                load()
              }}
            >
              放弃修改并重新加载
            </button>
          </Sheet>
        )}
        {['lookup', 'dictionary'].includes(view) && (
          <div className={'rv-lookup ' + view}>
            <section className="rv-card rv-stack">
              <div className="rv-line">
                <h3>
                  {view === 'lookup' ? '词条检索' : '梗词典'} · {filtered.length}
                </h3>
                <button className="rv-link rv-end" onClick={() => edit({ type: 'new' })}>
                  <BookPlus size={16} />
                  登记新梗
                </button>
              </div>
              <input
                aria-label="搜索梗词典"
                placeholder="查找主名、别名"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setPage(0)
                }}
              />
              <div className="rv-results">
                {filtered.slice(current * size, current * size + size).map((d, i) => (
                  <button key={d.id} className="u273-rw" onClick={() => open(filtered, current * size + i)}>
                    <div>
                      <b>{d.name}</b>
                      <small>{d.aliases.join(' / ') || '暂无别名'}</small>
                    </div>
                    {blocked(d.name) && <em>双库停用</em>}
                    {[d.name, ...d.aliases].some((t) => searchSet.has(keyOf(t))) && <em>主动搜索</em>} ›
                  </button>
                ))}
                {!filtered.length && <p>未找到词条，可登记新梗或仅添加主动搜索词。</p>}
              </div>
              <Pager page={current} total={Math.ceil(filtered.length / size)} onChange={setPage} />
            </section>
            {view === 'lookup' && (
              <section className="rv-card rv-quick">
                <Diagnostics draft={drafts} snapshot={snapshot} initial={query} />
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function Seeds({
  seedText,
  setSeedText,
  links,
  setLinks,
  seeds,
  version,
  blocked,
  dictionary,
  save,
  reload,
  busy,
  dirty,
  redirects,
}) {
  const [q, setQ] = useState(''),
    [page, setPage] = useState(0),
    [selected, setSelected] = useState('')
  const [confirm, setConfirm] = useState('')
  const filtered = seeds.filter((w) => keyOf(w).includes(keyOf(q)))
  const conflict = seeds.filter(blocked)
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / 12) - 1))
  const duplicate = new Set(seeds.map(keyOf)).size !== seeds.length
  return (
    <section className="rv-card rv-stack">
      <div className="rv-line">
        <h3>主动搜索词 · {seeds.length} / 200</h3>
        <span className="rv-chip">{dirty ? '未保存' : '已读取 v' + (version ?? '—')}</span>
      </div>
      <p>下次全量采集按搜索字符串执行。停止主动搜索不妨碍标题和标签自然命中，关联词典不会改写搜索串。</p>
      <textarea
        rows={5}
        aria-label="采集搜索词"
        placeholder="每行一个实际搜索词"
        value={seedText}
        disabled={busy}
        onChange={(e) => setSeedText(e.target.value)}
      />
      {duplicate && <p role="alert">存在规范化后重复的搜索词，请合并后再保存。</p>}
      {!!conflict.length && <aside className="rv-note">仍会主动搜索，但双库停用：{conflict.join('、')}</aside>}
      <div className="rv-line">
        <button
          className="rv-btn solid"
          disabled={busy || version === null || !dirty || duplicate || seeds.length > 200}
          onClick={() => (seeds.length ? save() : setConfirm('empty'))}
        >
          保存采集设置
        </button>
        <button className="rv-link" disabled={busy} onClick={() => (dirty ? setConfirm('reload') : reload())}>
          重新读取采集设置
        </button>
      </div>
      {confirm && (
        <Sheet
          title={confirm === 'empty' ? '停止所有主动搜索？' : '放弃未保存的搜索修改？'}
          close={() => setConfirm('')}
        >
          <button
            className="rv-btn solid"
            onClick={() => {
              setConfirm('')
              confirm === 'empty' ? save() : reload()
            }}
          >
            确认{confirm === 'empty' ? '清空搜索词' : '重新读取'}
          </button>
        </Sheet>
      )}
      <input
        aria-label="查找搜索词"
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setPage(0)
        }}
        placeholder="查找搜索词及关联"
      />
      {filtered.slice(current * 12, current * 12 + 12).map((w) => (
        <div key={w} className="rv-line">
          <b>{w}</b>
          <small>
            {redirects?.[links[w]] ? '已重定向 · ' : ''}
            {dictionary.find((r) => r.id === (redirects?.[links[w]] || links[w]))?.name || '未关联'}
          </small>
          <button className="rv-link rv-end" onClick={() => setSelected(w)}>
            修改关联
          </button>
          <button className="rv-link" onClick={() => setSeedText(seeds.filter((x) => x !== w).join('\n'))}>
            移除
          </button>
        </div>
      ))}
      <Pager page={current} total={Math.ceil(filtered.length / 12)} onChange={setPage} />
      {selected && (
        <Sheet title={'关联搜索词 · ' + selected} close={() => setSelected('')}>
          <Lookup
            label="关联梗"
            dictionary={dictionary}
            value={links[selected]}
            select={(v) => {
              setLinks({ ...links, [selected]: v })
              setSelected('')
            }}
          />
          <button
            className="rv-link"
            onClick={() => {
              setLinks({ ...links, [selected]: '' })
              setSelected('')
            }}
          >
            取消关联
          </button>
        </Sheet>
      )}
    </section>
  )
}

export function WordDetail({
  items,
  index,
  move,
  close,
  board,
  data,
  edit,
  go,
  seed,
  blocked,
  seeds,
  changeBoard,
}) {
  const d = items[index]
  const [library, setLibrary] = useState(board),
    [evidence, setEvidence] = useState(null)
  const [error, setError] = useState('')
  const active = (data.adjustments || []).filter((a) => a.meme_id === d.id && a.expires_at * 1000 > Date.now())
  const search = seeds.filter((w) => [d.name, ...d.aliases].some((n) => keyOf(n) === keyOf(w)))
  useEffect(() => {
    let alive = true
    setEvidence(null)
    setError('')
    api
      .memeReview('evidence?board=' + library + '&meme_id=' + encodeURIComponent(d.id))
      .then(check)
      .then((v) => {
        if (alive) setEvidence(v)
      })
      .catch((e) => {
        if (alive) setError(e.message)
      })
    return () => {
      alive = false
    }
  }, [d.id, library])
  async function more() {
    try {
      const next = check(
        await api.memeReview(
          'evidence?board=' + library + '&meme_id=' + encodeURIComponent(d.id) + '&offset=' + evidence.next_offset,
        ),
      )
      setEvidence((prev) => (prev === evidence ? { ...next, items: [...prev.items, ...next.items] } : prev))
    } catch (e) {
      setError(e.message)
    }
  }
  return (
    <Sheet title="词条详情" side close={close} index={index} total={items.length} move={move}>
      <h2>{d.name}</h2>
      <p>别名　{d.aliases.join('、') || '暂无'}</p>
      <div className="u273-kv">
        {Object.entries(labels).map(([k, label]) => {
          const pos = data.preview.boards[k]?.findIndex((r) => r.meme_id === d.id) ?? -1
          const candidate = data.preview.candidates?.[k]?.some((r) => r.meme_id === d.id)
          return (
            <div key={k}>
              <small>{label} · 已发布</small>
              <b>
                {blocked(d.name)
                  ? '双库停用'
                  : pos >= 0
                    ? '第 ' + (pos + 1) + ' 位'
                    : candidate
                      ? '备选，未入榜'
                      : '未入榜，原因待查'}
              </b>
            </div>
          )
        })}
      </div>
      {active.map((a) => (
        <p key={a.board}>
          {labels[a.board]} · {a.action === 'hide' ? '人工隐藏' : a.action === 'add' ? '人工补录' : '指定名次'} ·{' '}
          {new Date(a.expires_at * 1000).toLocaleString()} 到期 {a.bvids?.join('、')}
        </p>
      ))}
      <p>主动搜索　{search.join('、') || '未匹配搜索串'}</p>
      <div className="rv-line">
        {changeBoard && (
          <button className="rv-btn" onClick={changeBoard.action}>
            {changeBoard.label}
          </button>
        )}
        <button className="rv-btn solid" onClick={() => edit({ type: 'add', id: d.id })}>
          补录到指定库
        </button>
        <button className="rv-btn" onClick={() => edit({ type: 'edit', id: d.id })}>
          编辑词条
        </button>
        <button className="rv-btn" onClick={() => edit({ type: 'merge', id: d.id })}>
          合并同义词
        </button>
        {!!d.aliases.length && (
          <button className="rv-btn" onClick={() => edit({ type: 'split', id: d.id })}>
            拆分别名
          </button>
        )}
        <button className="rv-btn" onClick={() => seed(d)}>
          管理主动搜索
        </button>
        <button className="rv-btn" onClick={() => go('meme_stopwords', d.name)}>
          双库停用规则
        </button>
      </div>
      <div className="rv-line">
        <h3>BV 证据</h3>
        {Object.entries(labels).map(([k, n]) => (
          <button key={k} className="rv-btn" aria-pressed={k === library} onClick={() => setLibrary(k)}>
            {n}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {evidence && (
        <>
          <p>
            {evidence.total} 次命中 · {evidence.distinct ?? '—'} 个独立 BV · 时间窗内 {evidence.eligible ?? '—'} 个
          </p>
          <details open={evidence.total > 0}>
            <summary>原始命中明细</summary>
            {evidence.items?.map((hit, i) => (
              <p key={i}>
                <a
                  className="rv-link"
                  target="_blank"
                  rel="noreferrer"
                  href={'https://www.bilibili.com/video/' + encodeURIComponent(hit.bvid)}
                >
                  {hit.bvid}
                </a>{' '}
                · {hit.source === 'tag' ? '标签' : '标题'} · {hit.raw_term}{' '}
                {hit.in_window === false ? '· 超窗或日期无效' : ''} {hit.video?.title}
              </p>
            ))}
            {evidence.next_offset != null && (
              <button className="rv-link" onClick={more}>
                加载更多证据
              </button>
            )}
          </details>
        </>
      )}
      <Diagnostics key={d.id} compact initial={d.name} />
    </Sheet>
  )
}
