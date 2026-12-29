import { useEffect, useState } from 'react'
import { api } from '../utils/api'
import { nameOf } from '../utils/memeReviewSelection'
import { actions, labels, Sheet, date, check } from './ReviewControls'

function Diff({ before = [], after = [] }) {
  const all = new Set([...before, ...after].map((row) => row.meme_id))
  const changes = [...all]
    .map((id) => {
      const i = before.findIndex((r) => r.meme_id === id),
        j = after.findIndex((r) => r.meme_id === id)
      const a = before[i],
        b = after[j]
      if (i === j && nameOf(a) === nameOf(b) && a.video_count === b.video_count && a.heat === b.heat) return null
      return (
        <div key={id} className="rv-line">
          <b>{nameOf(b || a)}</b>
          {a && b && nameOf(a) !== nameOf(b) && <small>原名 {nameOf(a)}</small>}
          {a && b && a.video_count !== b.video_count && (
            <small>
              视频 {a.video_count ?? '—'} → {b.video_count ?? '—'}
            </small>
          )}
          <span className="rv-end">
            {a ? '第 ' + (i + 1) + ' 位' : '榜外'} → {b ? '第 ' + (j + 1) + ' 位' : '移出'}
          </span>
        </div>
      )
    })
    .filter(Boolean)
  return changes.length ? changes : <p>展示名单与顺序不变</p>
}

export function Summary({ proposal, name, remove }) {
  return (
    <>
      {proposal.dictionary?.map((a, i) => (
        <div className="rv-line" key={'d' + i}>
          <span className="rv-chip permanent">两库词典 · 长期</span>
          {a.action === 'merge' ? (
            <b>
              {name(a.source)} 并入 {name(a.target)}
            </b>
          ) : (
            <span>
              {a.action === 'edit' ? '编辑 ' + name(a.id) + ' → ' : '登记 '}
              {a.name} · 别名 {a.aliases?.join('、') || '无'}
            </span>
          )}
          {remove && (
            <button className="rv-link rv-end" onClick={() => remove('dictionary', i)}>
              移除
            </button>
          )}
        </div>
      ))}
      {proposal.adjustments?.map((a, i) => (
        <div className="rv-line" key={'a' + i}>
          <span className="rv-chip">
            {labels[a.board]} · {a.action === 'revoke' ? '立即解除' : '24 小时'}
          </span>
          {name(a.meme_id)} · {actions[a.action]} {a.position ? '第 ' + a.position + ' 位' : ''}{' '}
          {a.bvids?.join('、')}
          {remove && (
            <button className="rv-link rv-end" onClick={() => remove('adjustments', i)}>
              移除
            </button>
          )}
        </div>
      ))}
    </>
  )
}

export function Confirmation({ data, proposal, name, preview, undo, close, submit, error, busy }) {
  const result = undo || preview
  const permanent = proposal.dictionary.length > 0
  const changed = permanent || proposal.adjustments.length > 0
  const old = new Map((data.dictionary || []).map((d) => [d.id, d]))
  const afterIds = new Set(result.dictionary?.map((d) => d.id))
  const lost = (data.dictionary || []).filter((d) => !afterIds.has(d.id))
  const missing =
    !undo &&
    proposal.adjustments.filter(
      (a) => a.action === 'add' && !result.boards[a.board]?.some((r) => r.meme_id === a.meme_id),
    )
  return (
    <Sheet title={undo ? '核对回退范围' : '核对全部变更'} close={close}>
      <aside className="rv-note">
        {undo
          ? '回退' +
            (labels[undo.board] || (undo.board === 'dictionary' ? '词典' : '最近一次发布')) +
            '，不会延长原有调整期限。'
          : '同时标记本人已审第 ' +
            (data.last_run || '—') +
            ' 期。榜单调整保留 24 小时，词典长期保留。搜索词与规则单独保存。'}
        {data.mode === 'shadow' && ' 影子模式，不影响公开榜单。'}
      </aside>
      {!undo && data.suspected_aliases?.some((p) => !p.decision) && (
        <p>仍有待判断的疑似同义词。标记已审不会自动合并或忽略它们。</p>
      )}
      {!undo && <Summary proposal={proposal} name={name} />}
      {Object.entries(labels).map(([id, label]) => (
        <section key={id}>
          <h3>
            {label} · 采用第 {result.sources?.[id] || '—'} 期
          </h3>
          <Diff before={data.preview.boards[id]} after={result.boards[id]} />
        </section>
      ))}
      {result.dictionary && (
        <details open={permanent || !!undo}>
          <summary>词典与别名差异</summary>
          {result.dictionary
            .filter(
              (d) =>
                !old.has(d.id) ||
                old.get(d.id).name !== d.name ||
                JSON.stringify(old.get(d.id).aliases) !== JSON.stringify(d.aliases),
            )
            .map((d) => (
              <p key={d.id}>
                {old.get(d.id)?.name || '新增'} → {d.name} · 别名 {old.get(d.id)?.aliases.join('、') || '无'} →{' '}
                {d.aliases.join('、') || '无'}
              </p>
            ))}
          {lost.map((d) => (
            <p key={d.id}>不再独立保留 {d.name}</p>
          ))}
        </details>
      )}
      {missing?.length > 0 && (
        <p role="alert">补录未进入预览，请核查停用规则和容量：{missing.map((a) => name(a.meme_id)).join('、')}</p>
      )}
      {error && <p role="alert">{error}。修改已保留，请返回编辑并重新预览。</p>}
      <div className="rv-line rv-confirm">
        <button className="rv-btn" disabled={busy} onClick={close}>
          {undo ? '取消回退' : '继续编辑'}
        </button>
        <button className="rv-btn solid" disabled={busy || missing.length > 0} onClick={submit}>
          {undo ? '确认回退' : permanent ? '确认发布（含长期词典）' : changed ? '发布榜单调整' : '标记本期已审核'}
        </button>
      </div>
    </Sheet>
  )
}

export function HistoryView({ data, name, run, previewUndo, busy }) {
  const [rows, setRows] = useState(null),
    [error, setError] = useState(''),
    [cleanup, setCleanup] = useState(null)
  useEffect(() => {
    let alive = true
    api
      .memeReview('history')
      .then(check)
      .then((next) => {
        if (alive) setRows(next)
      })
      .catch((e) => {
        if (alive) setError(e.message)
      })
    return () => {
      alive = false
    }
  }, [data.revision])
  return (
    <div className="rv-card rv-stack">
      <h3>发布记录 · 最近 30 次</h3>
      <p>仅支持回退各范围的最近一次可撤销操作。后续变更可能使回退失效。</p>
      <div className="rv-line">
        {data.last_manual && (
          <button className="rv-btn" disabled={busy} onClick={() => previewUndo(data.last_manual)}>
            回退最近一次发布
          </button>
        )}
        {Object.entries(data.last_boards || {}).map(([b, op]) => (
          <button key={b} className="rv-btn" disabled={busy} onClick={() => previewUndo(op, b)}>
            回退{labels[b]}
          </button>
        ))}
        {data.last_dictionary && (
          <button
            className="rv-btn"
            disabled={busy}
            onClick={() => previewUndo(data.last_dictionary, 'dictionary')}
          >
            回退词典
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {Array.isArray(rows) &&
        rows.map((r, i) => (
          <details key={i}>
            <summary>
              {date(r.created_at)}　
              {r.undo
                ? '回退 ' + (labels[r.board] || r.board || '整次发布')
                : '榜单 ' +
                  (r.proposal?.adjustments?.length || 0) +
                  ' 项 · 长期词典 ' +
                  (r.proposal?.dictionary?.length || 0) +
                  ' 项'}
            </summary>
            {r.proposal && <Summary proposal={r.proposal} name={name} />}
          </details>
        ))}
      {rows?.length === 0 && <p>尚无发布记录</p>}
      <details>
        <summary>维护 · 过期数据</summary>
        <button
          className="rv-link"
          onClick={() => run(async () => setCleanup(check(await api.memeReview('cleanup-preview'))))}
        >
          查看清理预估
        </button>
        {cleanup && (
          <p>
            仅预估 · 草稿 {cleanup.eligible?.drafts} · 证据 {cleanup.eligible?.runs} · 历史{' '}
            {cleanup.eligible?.publications} · 操作 {cleanup.eligible?.operations} · 受保护期次{' '}
            {cleanup.protected_runs}
          </p>
        )}
      </details>
    </div>
  )
}
