import { useEffect, useRef, useState } from 'react'
import { ChevronDown, History, RefreshCw, Sparkles, Search, ClipboardList } from 'lucide-react'
import { api } from '../utils/api'
import { nameOf, reviewSelection, selectionAdjustments } from '../utils/memeReviewSelection'
import MemeReviewSelection from './MemeReviewSelection'
import ReviewFilters from './ReviewFilters'
import MemeAssistant from './MemeAssistant'
import { Tabs, Sheet, labels, actions, date, keyOf, wordsOf, check } from './ReviewControls'
import { HistoryView, Confirmation, Summary } from './ReviewPublish'
import { VocabularyWorkspace, DictionaryForm, WordDetail, Seeds, vocabTabs } from './VocabularyWorkspace'
import '../review.css'

const tabs = [
  ['today', '榜单审核'],
  ['adjustments', '生效中'],
  ['history', '发布记录'],
]
const empty = () => ({ dictionary: [], adjustments: [] })
const isVocab = (k) => vocabTabs.some(([v]) => v === k)
const blankSeeds = { words: [], links: {}, version: null }

export default function MemeReviewCenter({ route, navigate, initialTab = 'today', models, onSettings, onModels }) {
  const [local, setLocal] = useState(initialTab)
  const active = route !== null
  const url = new URL(route || '/admin/memes', location.origin)
  const vocab = route ? url.pathname.startsWith('/admin/rules') : isVocab(local)
  const requested = route ? url.searchParams.get('view') : local
  const tab = vocab
    ? isVocab(requested)
      ? requested
      : 'lookup'
    : tabs.some(([k]) => k === requested)
      ? requested
      : 'today'
  const [localBoard, setLocalBoard] = useState('hot_memes')
  const board = route
    ? url.searchParams.get('board') === 'meme_materials'
      ? 'meme_materials'
      : 'hot_memes'
    : localBoard
  const [data, setData] = useState(null),
    [proposal, setProposal] = useState(empty)
  const [preview, setPreview] = useState(null),
    [undo, setUndo] = useState(null)
  const [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false)
  const [draftRevision, setDraftRevision] = useState(0),
    [saved, setSaved] = useState(empty)
  const [filters, setFilters] = useState(null)
  const [detail, setDetail] = useState(null),
    [form, setForm] = useState(null),
    [linked, setLinked] = useState('')
  const [seedText, setSeedText] = useState(''),
    [links, setLinks] = useState({}),
    [seedBase, setSeedBase] = useState(blankSeeds)
  const [blockedNames, setBlocked] = useState([]),
    [rulesDirty, setRulesDirty] = useState(false)
  const [draftConflict, setDraftConflict] = useState(null)
  const [latest, setLatest] = useState(null),
    [queue, setQueue] = useState(false)
  const [seenRules, setSeenRules] = useState(vocab)
  const initialized = useRef(false),
    requestId = useRef(null),
    sequence = useRef(0),
    seedSequence = useRef(0)
  const seeds = wordsOf(seedText),
    version = seedBase.version
  const seedDirty =
    version !== null &&
    (JSON.stringify(seeds) !== JSON.stringify(seedBase.words) ||
      JSON.stringify(links) !== JSON.stringify(seedBase.links))
  const unsaved = seedDirty || rulesDirty || JSON.stringify(proposal) !== JSON.stringify(saved)
  const count = proposal.dictionary.length + proposal.adjustments.length
  const dictionary = data?.dictionary || []
  const byId = new Map(dictionary.map((r) => [r.id, r]))
  const name = (id) => byId.get(id)?.name || id
  const blockedSet = new Set(blockedNames.map(keyOf))
  const blocked = (w) => blockedSet.has(keyOf(w))
  const current = useRef()
  current.current = { preview, undo, count, busy, data, seedDirty, proposal, route }

  function closeSheets() {
    setFilters(null)
    setDetail(null)
    setForm(null)
    setPreview(null)
    setUndo(null)
    setQueue(false)
  }
  function go(view, word = '', target = board) {
    closeSheets()
    setLinked(word)
    setError('')
    setMessage('')
    if (navigate) {
      const params = new URLSearchParams({ view, board: target })
      navigate(isVocab(view) ? 'rules' : 'memes', '?' + params)
    } else {
      setLocal(view)
      setLocalBoard(target)
    }
  }
  useEffect(() => {
    closeSheets()
    if (vocab) setSeenRules(true)
  }, [route])
  useEffect(() => {
    if (!unsaved) return
    const warn = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])
  function accept(next) {
    setData(next)
    setLatest(null)
    if (next.assistant) onModels?.(next.assistant)
    if (!initialized.current) {
      initialized.current = true
      const proposal = { ...empty(), ...next.draft?.payload?.proposal }
      setProposal(proposal)
      setSaved(proposal)
      setDraftRevision(next.draft_revision ?? next.draft?.revision ?? 0)
      if (next.draft) setMessage('已恢复个人草稿，请核对当前期次再发布。')
    }
  }
  async function load(passive = false) {
    const id = ++sequence.current
    const next = check(await api.memeReview('overview'))
    if (id !== sequence.current) return
    const now = current.current
    if (passive && now.data && (now.preview || now.undo || now.count || now.busy)) {
      if (
        next.revision !== now.data.revision ||
        next.preview?.rules_hash !== now.data.preview?.rules_hash ||
        next.preview?.expires_at !== now.data.preview?.expires_at
      )
        setLatest(next)
    } else accept(next)
    return next
  }
  async function loadSeeds(passive = false) {
    const seq = ++seedSequence.current
    const seed = check(await api.getMemeSeedWords())
    if (seq !== seedSequence.current) return
    setBlocked(seed.blocked_names || [])
    if (passive && current.current.seedDirty) return
    setSeedBase({ ...seed, links: seed.links || {} })
    setSeedText(seed.words.join('\n'))
    setLinks(seed.links || {})
  }
  useEffect(() => {
    if (!active) return
    let live = true
    const refresh = () =>
      current.current.busy
        ? null
        : Promise.all([load(true), loadSeeds(true)]).catch((e) => {
            if (live) setError(e.message)
          })
    refresh()
    const timer = setInterval(refresh, 60000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [active])
  async function run(task) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await task()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  function change(next) {
    setProposal(next)
    setPreview(null)
    setUndo(null)
    requestId.current = null
    setMessage('')
    setError('')
  }
  const stage = (edit) =>
    change({
      ...proposal,
      adjustments: [
        ...proposal.adjustments.filter((a) => a.board !== edit.board || a.meme_id !== edit.meme_id),
        edit,
      ],
    })
  const addDictionary = (edits) => change({ ...proposal, dictionary: [...proposal.dictionary, ...edits] })
  const selection = reviewSelection(board, data, proposal)
  const selectRows = (next) =>
    change({
      ...proposal,
      adjustments: [
        ...proposal.adjustments.filter((a) => a.board !== board),
        ...selectionAdjustments(selection, next),
      ],
    })
  const saveDraft = () =>
    run(async () => {
      const response = await api.memeReview('draft', 'PUT', { proposal, revision: draftRevision })
      if (response.conflict) {
        setDraftConflict(check(await api.memeReview('overview')))
        return
      }
      const result = check(response)
      setSaved(proposal)
      setDraftRevision(result.revision)
      setMessage('个人草稿已保存，14 天内可恢复。')
    })
  const prepare = () =>
    run(async () => {
      const collision = proposal.dictionary.find(
        (d) => d.action === 'merge' && proposal.adjustments.some((a) => a.meme_id === d.source),
      )
      if (collision)
        throw Error('「' + name(collision.source) + '」即将并入其他词，请移除针对旧词的调整，再对保留词操作')
      const result = check(await api.memeReview('preview', 'POST', { proposal }))
      if (
        result.revision != null &&
        (result.revision !== data.revision || result.rules_hash !== data.preview.rules_hash)
      ) {
        await load()
        throw Error('期次已更新，请核对新榜单后重新预览')
      }
      if (current.current.proposal !== proposal || current.current.route !== route) return
      setPreview(result)
      requestId.current = null
    })
  const previewUndo = (operation, board) =>
    run(async () => {
      const result = check(await api.memeReview('undo-preview', 'POST', { operation, board }))
      setUndo({ ...result, operation, board })
      requestId.current = null
    })
  const publish = () =>
    run(async () => {
      requestId.current ||= crypto.randomUUID()
      const body = undo
        ? { operation: undo.operation, board: undo.board, token: undo.token }
        : { proposal, token: preview.token }
      check(await api.memeReview(undo ? 'undo' : 'publish', 'POST', { ...body, request_id: requestId.current }))
      if (!undo) {
        change(empty())
        setSaved(empty())
      }
      setUndo(null)
      setPreview(null)
      setMessage(
        undo
          ? '已回退所选范围。'
          : !count
            ? '已标记本人本期审核完成。'
            : '本人本期已审。榜单调整保留 24 小时，词典修改长期保留。',
      )
      window.dispatchEvent(new Event('kichu:word-rules-changed'))
      const next = await load()
      if (next && !undo) {
        setDraftRevision(next.draft_revision ?? 0)
        const remaining = next.draft?.payload?.proposal
        if (remaining?.adjustments?.length || remaining?.dictionary?.length) {
          setSaved({ ...empty(), ...remaining })
          setDraftConflict({ ...next, published: true })
        }
      }
      await loadSeeds(true)
    })
  const saveSeeds = () =>
    run(async () => {
      const chosen = Object.fromEntries(Object.entries(links).filter(([w, id]) => seeds.includes(w) && id))
      const result = check(await api.saveMemeSeedWords(seeds, version, chosen))
      ++seedSequence.current
      setSeedBase(result)
      setSeedText(result.words.join('\n'))
      setLinks(result.links)
      setMessage('搜索词已保存，下次全量采集生效。')
    })
  function seed(d) {
    go('seeds')
    const existing = seeds.find((w) => keyOf(w) === keyOf(d.name))
    if (existing) {
      setMessage('此搜索词已存在，可在下方修改关联。')
      return
    }
    setSeedText([...seeds, d.name].join('\n'))
    setLinks({ ...links, [d.name]: d.id })
    setMessage('已加入待保存搜索词，可修改实际搜索串。请单独保存采集设置。')
  }
  function inspect(entry) {
    const items = [...selection.selected, ...selection.candidates].map(
      (r) => byId.get(r.meme_id) || { id: r.meme_id, name: nameOf(r), aliases: [] },
    )
    setDetail({ items, index: items.findIndex((d) => d.id === entry.meme_id) })
  }
  function detailAction() {
    if (!detail || vocab) return null
    const id = detail.items[detail.index]?.id
    if (!selection.selected.some((r) => r.meme_id === id)) return null
    return {
      label: labels[board] + (selection.base.has(id) ? '隐藏 24 小时' : '取消补录'),
      action: () => {
        selectRows(selection.selected.filter((r) => r.meme_id !== id))
        setDetail(null)
      },
    }
  }
  function edit(next) {
    setDetail(null)
    setForm(next)
  }
  const baseline = data?.baseline?.[board]
  const live = data?.preview?.boards?.[board] || []
  const added = baseline ? live.filter((r) => !baseline.some((x) => x.meme_id === r.meme_id)) : []
  const removed = baseline?.filter((r) => !live.some((x) => x.meme_id === r.meme_id)) || []
  const near =
    data?.adjustments?.filter(
      (a) => a.expires_at * 1000 > Date.now() && a.expires_at * 1000 < Date.now() + 3600000,
    ) || []
  const pairs = data?.suspected_aliases || []
  const visiblePairs = pairs.filter((p) => !p.decision)
  const classify = (p, decision) =>
    run(async () => {
      check(
        await api.memeReview('alias-decision', 'POST', {
          source: p.source,
          target: p.target,
          decision,
          run_id: data.last_run,
        }),
      )
      await load()
    })
  const pending = proposal.adjustments
    .map((a) => a.meme_id)
    .concat(proposal.dictionary.flatMap((a) => [a.id, a.source, a.target]))
  if (!data)
    return (
      <div className="review-workspace">
        {error ? (
          <p role="alert">
            {error} <button onClick={() => run(() => load())}>重试</button>
          </p>
        ) : (
          <p>加载审核数据…</p>
        )}
      </div>
    )

  return (
    <section className="review-workspace rv-stack" aria-label={vocab ? '词汇工作区' : '梗库审核中心'}>
      {error && !preview && !undo && (
        <p role="alert">
          {error}。修改已保留。{' '}
          <button
            className="rv-link"
            onClick={() =>
              run(async () => {
                await load()
                await loadSeeds(true)
              })
            }
          >
            刷新数据
          </button>
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {latest && (
        <aside className="rv-note">
          新数据已到达，当前编辑内容已保留。
          <button
            className="rv-link"
            onClick={() => {
              closeSheets()
              accept(latest)
            }}
          >
            载入最新榜单并核对
          </button>
        </aside>
      )}
      <div hidden={vocab} className="rv-stack">
        <div className="rv-meta rv-line">
          <span className={'rv-chip ' + (data.needs_review ? 'permanent' : '')}>
            {data.needs_review ? '本人待审' : '本人已审'}
          </span>
          <span>
            最新采集 <b>{data.last_run || '—'}</b>
          </span>
          <span>
            上次审核 <b>{data.reviewed_run || '—'}</b>
          </span>
          {data.mode === 'shadow' && <strong>影子验证，暂不影响公开榜单</strong>}
          <button className="rv-link rv-end" onClick={() => go('lookup')}>
            <Search size={16} />
            查词与诊断
          </button>
        </div>
        <Tabs tabs={tabs} value={vocab ? 'today' : tab} onChange={(v) => go(v)}>
          <div hidden={tab !== 'today'} className="rv-stack">
            <div className="rv-line rv-board">
              {Object.entries(labels).map(([k, n]) => (
                <button key={k} className="rv-btn" aria-pressed={board === k} onClick={() => go('today', '', k)}>
                  {n}
                </button>
              ))}
              <small>
                采用第 {data.preview?.sources?.[board] || '—'} 期 · {date(data.preview?.source_times?.[board])}
              </small>
              <button
                className="rv-link rv-end"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await load()
                    await loadSeeds(true)
                  })
                }
              >
                <RefreshCw size={15} />
                刷新数据
              </button>
            </div>
            {data.source_status?.[board] && data.source_status[board] !== 'complete' && (
              <aside className="rv-note">来源不完整，本库沿用上一份有效结果。请核对数据时间。</aside>
            )}
            <div className="rv-tools">
              <details>
                <summary>
                  <ClipboardList size={16} />
                  {baseline ? '新上榜 ' + added.length + ' · 移出 ' + removed.length : '审核基线待建立'}
                  <ChevronDown size={14} />
                </summary>
                <p>
                  {baseline
                    ? '对比本人上次审核后的展示名单，不含待发布修改。'
                    : '首次完成审核后开始记录两库变化。'}
                </p>
                {added.map((r) => (
                  <button className="rv-link" key={r.meme_id} onClick={() => inspect(r)}>
                    ＋ {nameOf(r)}
                  </button>
                ))}
                {removed.map((r) => (
                  <span key={r.meme_id}>－ {r.name}　</span>
                ))}
                {!!near.length && (
                  <button className="rv-link" onClick={() => go('adjustments')}>
                    {near.length} 项调整将在一小时内到期
                  </button>
                )}
              </details>
              {!!pairs.length && (
                <details>
                  <summary>
                    疑似同义 {visiblePairs.length} 组<ChevronDown size={14} />
                  </summary>
                  <p>最多展示 20 组。共用视频不代表同义。暂缓只影响本期，判为不同仅对本人保留。</p>
                  {pairs.map((p, i) => (
                    <div className="rv-line" key={i}>
                      <b>
                        {name(p.source)} / {name(p.target)}
                      </b>
                      <small>共用 {p.shared} 个 BV</small>
                      <button
                        className="rv-link rv-end"
                        onClick={() => edit({ type: 'merge', id: p.source, target: p.target })}
                      >
                        对比
                      </button>
                      {p.decision ? (
                        <button className="rv-link" onClick={() => classify(p, 'reset')}>
                          {p.decision === 'later' ? '已暂缓' : '已判不同'} · 恢复
                        </button>
                      ) : (
                        <>
                          <button className="rv-link" onClick={() => classify(p, 'later')}>
                            暂缓
                          </button>
                          <button className="rv-link" onClick={() => classify(p, 'different')}>
                            判为不同
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </details>
              )}
              <details open={url.searchParams.has('assistant') || undefined}>
                <summary>
                  <Sparkles size={16} />
                  审核助手
                  <ChevronDown size={14} />
                </summary>
                <MemeAssistant
                  {...{ data, preview, proposal, busy, stage, models, onSettings }}
                  dictionaryEdit={(a) => addDictionary([a])}
                />
              </details>
              <details>
                <summary>
                  <History size={16} />
                  采集记录
                  <ChevronDown size={14} />
                </summary>
                {data.recent_runs?.map((r) => (
                  <p key={r.id}>
                    {r.id} · {date(r.finished_at)} ·{' '}
                    {Object.entries(r.boards)
                      .map(
                        ([k, s]) =>
                          labels[k] +
                          (s.complete ? ' 已更新' : ' 沿用上期') +
                          (s.evidence_complete ? '' : ' · 证据不全'),
                      )
                      .join(' / ')}
                  </p>
                ))}
              </details>
            </div>
            <MemeReviewSelection
              key={board}
              selection={selection}
              onChange={selectRows}
              disabled={busy || !!preview}
              newIds={new Set(added.map((r) => r.meme_id))}
              focused={detail?.items[detail.index]?.id}
              onFilter={(rows) => setFilters({ rows, revision: data.revision })}
              onInspect={inspect}
              onManage={(entry) => edit({ type: 'edit', id: entry.meme_id })}
              onSeed={(r) => seed({ id: r.meme_id, name: nameOf(r) })}
            />
          </div>
          {tab === 'adjustments' && (
            <section className="rv-card rv-stack">
              <h3>人工调整 · 生效与到期</h3>
              <p>解除和续期会加入审核发布单。续期保留关联 BV 和名次，从发布时重新计时。</p>
              {!(data.adjustments || []).length && <p>暂无人工调整，榜单随采集更新。</p>}
              {[...(data.adjustments || [])]
                .sort((a, b) => b.expires_at - a.expires_at)
                .map((a, i) => (
                  <div key={i} className="rv-line">
                    <span className="rv-chip">
                      {labels[a.board]} · {actions[a.action]} {a.position || ''}
                    </span>
                    <b>{name(a.meme_id)}</b>
                    <small>
                      {a.expires_at * 1000 <= Date.now() ? '已到期' : '到期'} {date(a.expires_at)}{' '}
                      {a.bvids?.join('、')}
                    </small>
                    <button
                      className="rv-link rv-end"
                      disabled={busy || a.expires_at * 1000 <= Date.now()}
                      onClick={() => stage({ board: a.board, meme_id: a.meme_id, action: 'revoke' })}
                    >
                      解除调整
                    </button>
                    <button
                      className="rv-btn"
                      disabled={busy}
                      onClick={() =>
                        stage({
                          board: a.board,
                          meme_id: a.meme_id,
                          action: a.action,
                          position: a.position,
                          bvids: a.bvids,
                        })
                      }
                    >
                      续期 24 小时
                    </button>
                  </div>
                ))}
            </section>
          )}
          {tab === 'history' && <HistoryView {...{ data, name, run, previewUndo, busy }} />}
        </Tabs>
      </div>
      {filters && (
        <ReviewFilters
          {...{ board, pending, rulesDirty, data, models, filters }}
          close={() => setFilters(null)}
          afterSave={(n) => {
            setFilters(null)
            window.dispatchEvent(new Event('kichu:word-rules-changed'))
            run(async () => {
              setMessage('已将 ' + n + ' 个词加入双库停用名单。')
              await Promise.all([load(), loadSeeds(true)])
            })
          }}
        />
      )}
      {(seenRules || vocab) && (
        <div hidden={!vocab}>
          <VocabularyWorkspace
            view={vocab ? tab : 'lookup'}
            {...{ go, dictionary, edit, linked, pending, blocked, seeds }}
            active={active && vocab}
            open={(items, index) => setDetail({ items, index })}
            dirtyChanged={setRulesDirty}
            afterSave={() =>
              run(async () => {
                await load()
                await loadSeeds(true)
              })
            }
            seedPanel={
              <Seeds
                {...{ seedText, setSeedText, links, setLinks, seeds, version, blocked, dictionary, busy }}
                redirects={data.redirects}
                dirty={seedDirty}
                save={saveSeeds}
                reload={() => run(() => loadSeeds())}
              />
            }
          />
        </div>
      )}
      {(!vocab || count > 0 || (draftRevision > 0 && saved.adjustments.length + saved.dictionary.length > 0)) && (
        <footer className="review-publish">
          <div>
            <button className="rv-link" onClick={() => setQueue(true)}>
              <ClipboardList size={16} />
              待发布 {count} 项
            </button>
            <small>
              {Object.entries(labels)
                .map(([k, n]) => n + ' ' + proposal.adjustments.filter((a) => a.board === k).length + ' 项')
                .join(' · ')}{' '}
              · 长期词典 {proposal.dictionary.length} 项
            </small>
          </div>
          <div className="rv-line">
            <button className="rv-btn" disabled={busy} onClick={saveDraft}>
              保存草稿
            </button>
            <button className="rv-btn solid" disabled={busy || !!latest} onClick={prepare}>
              {count ? '预览调整' : '核对并标记已审'}
            </button>
          </div>
        </footer>
      )}
      {active && draftConflict && (
        <Sheet title={draftConflict.published ? '发布成功，另有未发布的服务器草稿' : '草稿已在其他窗口更新'} close={() => setDraftConflict(null)}>
          <p>当前修改仍保留在本页。以下为服务器草稿。</p>
          <Summary proposal={draftConflict.draft?.payload?.proposal || empty()} name={name} />
          <button
            className="rv-btn"
            onClick={() => {
              const next = { ...empty(), ...draftConflict.draft?.payload?.proposal }
              change(next)
              setSaved(next)
              setDraftRevision(draftConflict.draft_revision)
              setDraftConflict(null)
            }}
          >
            放弃本页修改，载入服务器草稿
          </button>
          <button
            className="rv-btn"
            onClick={() => {
              setDraftRevision(draftConflict.draft_revision)
              setDraftConflict(null)
              setMessage('已保留本页修改，再次保存将覆盖服务器草稿。')
            }}
          >
            保留本页修改，准备覆盖服务器草稿
          </button>
        </Sheet>
      )}
      {active && queue && (
        <Sheet title="审核发布单" close={() => setQueue(false)}>
          <p>两库调整保留 24 小时，词典长期生效。移除只影响待发布修改。</p>
          {!count && <p>没有待发布的修改。</p>}
          <Summary
            proposal={proposal}
            name={name}
            remove={(key, i) => change({ ...proposal, [key]: proposal[key].filter((_, j) => j !== i) })}
          />
          <button className="rv-btn" onClick={() => setQueue(false)}>
            继续编辑
          </button>
        </Sheet>
      )}
      {active && (preview || undo) && (
        <Confirmation
          {...{ data, proposal, name, preview, undo, error, busy }}
          close={() => {
            if (!busy) {
              closeSheets()
              setError('')
            }
          }}
          submit={publish}
        />
      )}
      {active && detail && (
        <WordDetail
          changeBoard={detailAction()}
          {...detail}
          {...{ board, data, edit, go, seed, blocked, seeds }}
          close={() => setDetail(null)}
          move={(index) => setDetail({ ...detail, index })}
        />
      )}
      {active && form && (
        <DictionaryForm
          {...{ form, dictionary, stage, addDictionary, board, data, blocked }}
          close={() => setForm(null)}
        />
      )}
    </section>
  )
}
