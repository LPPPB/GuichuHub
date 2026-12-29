import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {ArrowUpRight, Eye, EyeOff, Plus, X} from 'lucide-react'
import {api} from '../utils/api'
import {Brand, ModelPicker, providers} from './ModelPicker'
import ModelMenu from './ModelMenu'
import './ModelSettings.css'

const ids=Object.keys(providers)
const catalog=info=>Object.entries(info.catalog).map(([id,name])=>{
  const disabled=info.models.some(m=>m.id===id)
  return {id,name:name+(disabled?'（已添加）':''),disabled}
})
const first=info=>catalog(info).find(o=>!o.disabled)?.id || ''
const actions={
  add:['添加模型','保存','已添加模型'],
  rename:['修改显示名称','保存名称','已保存名称'],
  remove:['移除模型','移除模型','已移除模型'],
  probe:['测试连接','发送测试','模型已回复'],
  replaceKey:['更新 API 密钥','保存密钥','已保存密钥'],
  removeKey:['移除 API 密钥','移除密钥','已移除密钥'],
}

function KeyInput({field, readOnly, disabled, clear}) {
  const [visible,setVisible]=useState(false)
  useLayoutEffect(()=>{
    const el=field.current
    return ()=>{if(el)el.value=''}
  },[field])
  if(readOnly)return <input aria-label="API Key" readOnly value={readOnly}/>
  return <div className="ms-secret">
    <input ref={field} aria-label="API Key" disabled={disabled} type={visible?'text':'password'} placeholder="输入你的 API Key"
      autoComplete="new-password" autoCapitalize="none" spellCheck={false} maxLength={1024} onChange={clear}/>
    <button type="button" aria-label={visible?'隐藏密钥':'显示密钥'} onClick={()=>setVisible(!visible)}>
      {visible?<EyeOff size={16}/>:<Eye size={16}/>}
    </button>
  </div>
}

function ModelDialog({initial, data, close, run, busy, error, clearError}) {
  const dialog=useRef(null),field=useRef(null),alias=useRef(null)
  const [provider,setProvider]=useState(initial.provider)
  const [action,setAction]=useState(initial.action)
  const [model,setModel]=useState(initial.row?.id||first(data[provider]))
  const [test,setTest]=useState('')
  const info=data[provider], vendor=providers[provider],row=initial.row
  const adding=action==='add'
  const needsKey=(adding&&!info.configured)||action==='replaceKey'
  const blocked=adding&&(!model||!info.manageable||(needsKey&&!info.editable))
  const localError=adding&&!model?'这家服务商的模型都已添加。请选择其他服务商。':
    adding&&!info.manageable?'服务器未启用模型设置写入。':
    adding&&needsKey&&!info.editable?'无法读取服务器密钥，请在服务器上检查配置。':''
  const title=action==='keys'?vendor.name+' 的 API 密钥':
    action==='replaceKey'&&!info.configured?'填写 API 密钥':actions[action][0]
  useLayoutEffect(()=>{
    const el=dialog.current
    el.showModal()
    return ()=>el.close()
  },[])
  useEffect(()=>{
    if(test!=='ok')return
    const id=setTimeout(()=>setTest(''),2200)
    return ()=>clearTimeout(id)
  },[test])
  function reset(){setTest('');clearError()}
  function keyBody(){
    if(!needsKey)return {}
    const key=field.current.value.trim()
    if(!/^[!-~]{12,1024}$/.test(key)){
      field.current.setCustomValidity('请输入完整的 API Key，不能包含空格或换行')
      field.current.reportValidity()
      return null
    }
    return {key}
  }
  async function submit(kind){
    const credentials=keyBody()
    if(!credentials)return
    const payload={action:kind,provider,...credentials}
    if(kind!=='probe')payload.revision=info.revision
    if(!['removeKey','replaceKey'].includes(kind))payload.model=model
    if(kind==='rename')payload.alias=alias.current.value.trim()
    const inline=kind==='probe'&&adding
    if(field.current&&!inline)field.current.value=''
    setTest('')
    const ok=await run(payload,inline?null:actions[kind][2])
    if(inline&&ok)setTest('ok')
  }
  function changeAction(next){reset();setAction(next)}
  const keyInput=<KeyInput key={provider} field={field} disabled={!!busy}
    clear={()=>{field.current.setCustomValidity('');reset()}}
    readOnly={needsKey?'':info.external?'使用服务器密钥':'使用已保存的密钥'}/>
  const warning='将向 '+vendor.host+' 发送一条测试消息，可能产生少量费用。不会发送梗库内容。'
  return <dialog aria-label={title} className={'ms-dialog'+(adding?' ms-add':'')} ref={dialog}
    onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <header><h2>{title}</h2><button disabled={!!busy} aria-label="关闭" onClick={close}><X size={21}/></button></header>
    <div className="ms-body">
      {adding && <>
        <div className="ms-label"><span>服务商<span className="ms-protocol">（仅支持 OpenAI 兼容协议 API）</span></span>
          <a href={vendor.docs} target="_blank" rel="noopener noreferrer">查看文档 <ArrowUpRight size={17}/></a>
        </div>
        <ModelPicker label="服务商" value={provider} disabled={!!busy} options={ids.map(id=>({id,name:providers[id].name,brand:true}))}
          onChange={id=>{reset();setProvider(id);setModel(first(data[id]))}}/>
        <div className="ms-label">API Key</div>
        <div className="ms-keyline">{keyInput}<button disabled={!!busy||blocked} onClick={()=>{if(keyBody()){clearError();setTest('confirm')}}}>测试连接</button></div>
        <div className="ms-label">模型名称</div>
        <ModelPicker label="模型名称" value={model} options={catalog(info)} disabled={!!busy}
          onChange={id=>{reset();setModel(id)}}/>
        {test==='confirm'&&<div className="ms-confirm"><p>{warning}</p>
          <button onClick={()=>submit('probe')}>发送测试</button><button onClick={reset}>取消测试</button></div>}
        {test==='ok'&&<p role="status">模型已回复</p>}
      </>}
      {action==='keys'&&<>
        <p>{info.external?'密钥由服务器提供，如需更换，请在服务器上更新。':!info.editable?'服务器未启用密钥写入。':
          info.configured?'密钥保存在网站后台。更新后，下列模型都会使用新密钥。':'填写密钥后，下列模型将共用这把密钥。'}</p>
        {info.models.length?<ul>{info.models.map(m=><li key={m.id}>{m.name}</li>)}</ul>:<p>目前没有模型使用这把密钥。</p>}
      </>}
      {action==='replaceKey'&&<><p>{vendor.name} 下的 {info.models.length} 个模型将共用这把密钥。保存不会调用模型。</p>{keyInput}</>}
      {action==='removeKey'&&<p>移除后，{vendor.name} 下的 {info.models.length} 个模型将暂时无法使用。重新填写密钥后即可恢复。</p>}
      {action==='rename'&&<label>显示名称<input ref={alias} defaultValue={row.name} maxLength={64} disabled={!!busy}/><small>只改变显示名称，实际调用的模型仍是 {row.id}。</small></label>}
      {action==='remove'&&<p>移除「{row.name}」后，审核助手将不再显示这个模型。密钥和其他模型都会保留。</p>}
      {action==='probe'&&<p>测试「{row.name}」的连接。{warning}</p>}
      {(error||localError)&&<p role="alert">{error||localError}</p>}
      {busy&&<p role="status">{busy==='probe'?'正在测试连接…':'正在保存…'}</p>}
    </div>
    <footer>
      <button disabled={!!busy} onClick={close}>{action==='keys'&&!info.editable?'知道了':'取消'}</button>
      {action==='keys'?info.editable&&<>
        {info.configured&&<button className="ms-danger" onClick={()=>changeAction('removeKey')}>移除密钥</button>}
        <button className="ms-primary" onClick={()=>changeAction('replaceKey')}>{info.configured?'更新 API 密钥':'填写 API 密钥'}</button>
      </>:<button className="ms-primary" disabled={!!busy||blocked||test==='confirm'} onClick={()=>submit(action)}>{actions[action][1]}</button>}
    </footer>
  </dialog>
}

export default function ModelSettings({onModels,onAssistant}) {
  const [data,setData]=useState(null), [failed,setFailed]=useState(false)
  const [attempt,retry]=useState(0), [modal,setModal]=useState(null)
  const [pending,setPending]=useState(''), [error,setError]=useState('')
  const [issues,setIssues]=useState({})
  const [notice,notify]=useState(null)
  const mounted=useRef(false)
  useEffect(()=>{
    mounted.current=true
    let active=true
    setFailed(false)
    api.memeReview('model-keys').then(res=>{
      if(!active)return
      if(!res.success||!ids.every(id=>res.data?.[id]?.catalog))return setFailed(true)
      setData(res.data);onModels(res.data)
    }).catch(()=>{if(active)setFailed(true)})
    return ()=>{active=false;mounted.current=false}
  },[attempt,onModels])
  useEffect(()=>{
    if(!notice)return
    const id=setTimeout(()=>notify(null),2200)
    return ()=>clearTimeout(id)
  },[notice])
  function open(provider,action,row){setError('');notify(null);setModal({provider,action,row})}
  function close(){setModal(null);setError('')}
  async function run(body,message){
    if(pending)return false
    setPending(body.action);setError('')
    try{
      const tested=data[body.provider].revision
      const res=await api.memeReview('model-keys','POST',body)
      if(!mounted.current)return false
      if(body.action==='probe' && message){
        setIssues(current=>({...current,[body.provider+':'+body.model]:
          res.success?null:tested}))
      }
      if(!res.success){
        if(res.conflict){setModal(null);retry(n=>n+1)}
        setError(res.message||'操作失败，请重试')
        return false
      }
      if(message){
        setData(res.data);onModels(res.data);close();notify({message})
      }
      return true
    }catch{setError('请求失败，请刷新后核对配置。');return false}
    finally{setPending('')}
  }
  if(failed)return <p role="alert">无法读取模型配置。<button onClick={()=>retry(n=>n+1)}>重新加载</button></p>
  if(!data)return <p role="status">读取配置中…</p>
  const visible=ids.filter(id=>data[id].configured||data[id].models.length||data[id].external)
  const preferred=ids.find(id=>!data[id].configured&&data[id].editable&&first(data[id]))||ids.find(id=>first(data[id]))||ids[0]
  return <div className="model-settings">
    <div className="ms-heading"><h2>服务商</h2>
      <button disabled={!!pending} onClick={onAssistant}>前往梗库审核 <ArrowUpRight size={16}/></button>
      <button disabled={!!pending} className="ms-primary" onClick={()=>open(preferred,'add')}><Plus size={17}/>添加模型</button>
    </div>
    {!visible.length&&<p>还没有服务商。添加第一个模型后，服务商会出现在这里。</p>}
    {visible.map(id=>{
      const info=data[id]
      return <article key={id}>
        <header><Brand id={id}/><div className="ms-name"><strong>{providers[id].name}</strong>
          <small>{info.models.length} 个模型 · {info.external?'服务器提供密钥':info.configured?'后台保存密钥':'缺少密钥'}</small></div>
          <button disabled={!!pending} onClick={()=>open(id,'keys')}>API 密钥</button>
        </header>
        {!info.models.length&&<p className="ms-row">还没有模型。用上方的「添加模型」选择一个。</p>}
        {info.models.map(row=><ModelMenu key={row.id} row={row} info={info} issue={issues[id+':'+row.id]===info.revision} disabled={!!pending}
          act={action=>action==='enable'?run({provider:id,action,model:row.id,revision:info.revision,enabled:!row.enabled},row.enabled?'已停用模型':'已启用模型'):open(id,action,row)}/>)}
      </article>
    })}
    {notice&&<div className="ms-toast" role="status">{notice.message}</div>}
    {!modal&&error&&<p role="alert">{error}</p>}
    {modal&&<ModelDialog initial={modal} data={data} close={close} busy={pending} run={run} error={error} clearError={()=>setError('')}/>}
  </div>
}
