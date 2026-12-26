import {useState} from 'react'
import {api} from '../utils/api'
import MemeBoard from './MemeBoard'

const btn='border border-slate-300 rounded-lg px-3 py-2 text-sm disabled:opacity-50'
export default function MemeAssistant({data,preview,proposal,busy,stage,dictionaryEdit}){
  const [provider,setProvider]=useState('local'), [text,setText]=useState('')
  const [pending,setPending]=useState(false), [result,setResult]=useState(null), [error,setError]=useState('')
  const shadow=data.preview?.shadow_tags
  const ask=async()=>{
    setPending(true);setResult(null);setError('')
    try{
      const res=await api.memeReview('assistant','POST',{provider,instruction:text})
      if(!res.success)throw Error(res.message||'分析失败')
      setResult(res.data)
    }catch(e){setError(e.message)}finally{setPending(false)}
  }
  return <>
    {shadow&&<details className="rounded-xl border p-3"><summary className="cursor-pointer">新版热梗试排 · 未公开 · {shadow.active.length} 个热点</summary>
      <MemeBoard board={shadow} rows={shadow.active} materials={data.current?.boards?.meme_materials}
        formatNumber={n=>n>=10000?(n/10000).toFixed(1)+'万':n.toLocaleString()} />
    </details>}
    <section className="rounded-xl border border-sky-200 bg-sky-50 p-4 space-y-3 text-slate-800">
      <div className="flex flex-wrap gap-3 items-center justify-between"><h3 className="font-bold">梗库审核助手</h3>
        <select className={btn} aria-label="审核模型" disabled={pending} value={provider} onChange={e=>{setProvider(e.target.value);setResult(null)}}>
          <option value="local">本地指令 · 不联网</option>
          {[['deepseek','DeepSeek V4.1 Flash'],['mimo','MiMo V2.6 Flash']].map(([key,name])=>
            <option key={key} value={key} disabled={!data.assistant?.[key]?.configured}>{name}{data.assistant?.[key]?.configured?'':' · 未配置'}</option>)}
        </select>
      </div>
      <p className="text-xs">{provider==='local'?'“甲和乙是一个梗”保留甲。“把甲合并到乙”保留乙。合并会重算热梗和素材库。':
        '发送指令与当前正式候选前 60 项的词名、数量和样例标题给所选模型，指令中点名的词优先。按量计费，建议需逐条审核。'}</p>
      <textarea className="w-full p-3 border rounded-lg text-sm bg-white" disabled={pending} aria-label="审核指令" maxLength={600} rows={2} placeholder={provider==='local'?'把甲合并到乙':'筛出泛分类和活动标签，建议暂时隐藏并说明原因'} value={text} onChange={e=>{setText(e.target.value);setResult(null)}}/>
      <button className={btn+' bg-white'} disabled={busy||pending||!text.trim()} onClick={ask}>{pending?'正在分析…':provider==='local'?'解析指令':'发送并分析'}</button>
      {error&&<p role="alert">{error}</p>}
      {result && (result.revision!==data.revision?<p>榜单版本已变化，请刷新后重新分析。</p>:result.suggestions.length?
        result.suggestions.map(({title,reason,edit},i)=><div key={i} className="text-sm bg-white p-3 rounded-lg">
          <strong>{title}</strong><p className="my-2">{reason}</p>
          <button className={btn} disabled={busy||!!preview||[...proposal.dictionary,...proposal.adjustments].some(a=>
            edit.source?a.source===edit.source:a.meme_id===edit.meme_id&&a.board===edit.board)} onClick={()=>edit.action==='merge'?dictionaryEdit(edit):stage(edit)}>加入待发布</button>
        </div>):<p>没有可执行的建议。</p>)}
      {proposal.dictionary.filter(e=>e.action==='merge').map(edit=>{
        const find=(s,id)=>s?.candidates?.hot_memes?.find(r=>r.meme_id===id)
        const left=find(data.preview,edit.source), right=find(data.preview,edit.target)
        const id=preview?.redirects?.[edit.target]||edit.target
        const after=find(preview,id)
        return <p key={edit.source} className="text-sm">热梗证据 · {left?.keyword||edit.source}（{left?.video_count??0} 部） → {right?.keyword||edit.target}（{right?.video_count??0} 部）
          {preview?' · 合并去重后 '+(after?.video_count??0)+' 部，'+(after?.creator_count??'—')+' 位作者'+(preview.boards.hot_memes.some(m=>m.meme_id===id)?'，已入榜':'，未入榜'):' · 请先预览调整'}</p>
      })}
    </section>
  </>
}
