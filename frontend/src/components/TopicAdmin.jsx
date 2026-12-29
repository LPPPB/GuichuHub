import { useEffect, useState } from 'react'
import { api } from '../utils/api'
import { TopicArt } from './TopicRanking'

const blank = {name:'',keywords:[],blocked_words:[],include:[],exclude:[],color:'#375579',subtitle:'',cover:'',focus:50}
const split = text => text.split(/[,，\n]/).map(s => s.trim()).filter(Boolean)
const fieldStyle = 'block w-full rounded-lg border p-2 mt-1'

async function coverData(file) {
  const bitmap = await createImageBitmap(file)
  try {
    const ratio = Math.min(1,1200/bitmap.width,800/bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1,Math.round(bitmap.width*ratio))
    canvas.height = Math.max(1,Math.round(bitmap.height*ratio))
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height)
    const encoded = canvas.toDataURL('image/jpeg',.72).split(',')[1]
    if (encoded.length > 350000) throw Error('请选用较小的封面图片')
    return encoded
  } finally { bitmap.close() }
}

export default function TopicAdmin() {
  const [list,setList] = useState([])
  const [form,setForm] = useState(blank)
  const [notice,setNotice] = useState('')
  const [busy,setBusy] = useState(false)
  const [dirty,setDirty] = useState(false)
  const select = topic => { setForm(topic || blank); setDirty(false) }
  const update = (key,value) => { setForm(prev => ({...prev,[key]:value})); setDirty(true) }
  async function load(id) {
    const reply = await api.adminTopics()
    if (!reply.success) throw Error(reply.message)
    setList(reply.data)
    if (id) select(reply.data.find(t=>t.id===id))
  }
  useEffect(() => { load().catch(err => setNotice(err.message)) }, [])
  async function run(action) {
    setBusy(true)
    try {
      if (action === 'reload') { await load(form.id); setNotice('已刷新预览'); return }
      const save = action === 'save'
      const reply = await api.adminTopics(form.id, save && form.id ? 'PUT' : 'POST',
        save ? {name:form.name,revision:form.revision,cover:form.cover,color:form.color,focus:form.focus,subtitle:form.subtitle,
          blocked_words:split([form.blocked_words || ''].flat().join(',')),keywords:split([form.keywords].flat().join(',')),
          include:split([form.include].flat().join(',')).map(s=>s.match(/BV[0-9A-Za-z]{10}/)?.[0] || s),
          exclude:split([form.exclude].flat().join(','))} : {action,revision:form.revision})
      if (!reply.success) throw Error(reply.message)
      await load(reply.data)
      setNotice(save ? '草稿已保存，采集已排队。稍后刷新预览。' : '操作成功')
    } catch (err) { setNotice(err.message) }
    finally { setBusy(false) }
  }
  const field = (key,label) => <label className="block">{label}<input className={fieldStyle}
    value={Array.isArray(form[key]) ? form[key].join(', ') : form[key]}
    onChange={e=>update(key,e.target.value)} /></label>
  const state = form.paused ? '已暂停' : form.lease ? '采集中' : form.due === 0 ? '等待采集' : form.error || '已采集'
  const candidate = Object.fromEntries((form.works || []).map(row => [row.bvid,row]))
  const ranked = new Set(form.ranking || [])
  return <section className="rounded-xl bg-white p-5 space-y-4">
    <h2 className="font-bold">专题榜管理</h2>
    <label>选择专题<select className={fieldStyle} value={form.id || ''} onChange={e=>select(list.find(t=>t.id===e.target.value))}>
      <option value="">新建专题</option>{list.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
    </select></label>
    <div className="grid gap-3 md:grid-cols-2">
      {field('name','专题名 / 梗名')}{field('keywords','搜索关键词（逗号分隔，留空使用梗名）')}
      {field('subtitle','卡片副标题')}{field('include','人工收录（BV 号或视频长链接）')}
      {field('exclude','排除的 BV 号')}{field('blocked_words','标题排除词（逗号分隔）')}
      <label>主题色<input className="block" type="color" value={form.color} onChange={e=>update('color',e.target.value)} /></label>
      <label>上传封面<input className="block" type="file" accept="image/*" onChange={async e=>{
        const file=e.target.files[0]
        if (!file) return
        try { update('cover',await coverData(file)) } catch(err) { setNotice(err.message) }
      }} /></label>
      <label>封面垂直焦点<input type="range" className="block w-full" value={form.focus} onChange={e=>update('focus',Number(e.target.value))} /></label>
    </div>
    <TopicArt topic={{...form,name:form.name || '专题封面预览',cover:form.cover ? 'data:image/jpeg;base64,'+form.cover : ''}} />
    <div className="flex flex-wrap gap-2">
      <button className="rounded-sm bg-sky-700 text-white px-4 py-2" disabled={busy || !form.name.trim()} onClick={()=>run('save')}>保存并采集</button>
      {form.id && [['reload','刷新预览'],['publish','发布当前排名'],['refresh','重新采集'],
        [form.paused?'resume':'pause',form.paused?'恢复更新':'暂停更新'],['archive','归档下架']].map(([op,label])=>
        <button className="rounded-sm border px-3" disabled={busy || dirty} key={op} onClick={()=>run(op)}>{label}</button>)}
    </div>
    <p role="status">{notice}</p>
    {form.id && <><p>{form.published?'已公开':'未公开'} · {state}</p>
      <h3 className="font-bold">排名预览</h3>
      <ol>{(form.ranking || []).map((bv,i)=><li key={bv}>{i+1}. {candidate[bv].title} · {candidate[bv].views.toLocaleString()} 播放 · {bv}</li>)}</ol>
      <details><summary>其他候选（可复制 BV 号加入人工收录）</summary>{Object.values(candidate).filter(row=>!ranked.has(row.bvid)).map(row=>
        <p key={row.bvid}>{row.title} · {row.reason} · {row.bvid}</p>)}</details></>}
  </section>
}
