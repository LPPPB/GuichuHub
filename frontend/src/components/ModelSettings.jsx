import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {ArrowRight, CheckCircle2, KeyRound, Plug, Trash2} from 'lucide-react'
import {api} from '../utils/api'
import './ModelSettings.css'

const providers = [['deepseek','DeepSeek','V4.1 Flash'],['mimo','MiMo','V2.6 Flash']]

function Provider({id,name,version,info,busy,run}) {
  const field=useRef(null)
  useLayoutEffect(()=>{
    const input=field.current
    return ()=>{if(input)input.value=''}
  },[info.editable])
  const [confirm,setConfirm]=useState(false)
  const [dirty,setDirty]=useState(false)
  const [notice,setNotice]=useState(null)
  const {configured,editable,external,model}=info
  const label=name+' API Key'
  async function submit(method) {
    setNotice(null)
    setConfirm(false)
    const body={provider:id}
    if (method==='PUT') {
      body.key=field.current.value.trim()
      field.current.value=''
      setDirty(false)
    }
    const error=await run(method,body)
    const success=method==='POST'?'连接成功，模型已响应。':method==='DELETE'?'密钥已移除。':'密钥已保存，可测试连接或前往梗库审核。'
    setNotice({error:!!error,text:error||success})
  }
  return <section className="model-panel" aria-label={name}>
    <header>
      <div><h2>{name} <span>{version}</span></h2><code>{model}</code></div>
      <span className={'model-state'+(configured?' ready':'')}>
        {configured && <CheckCircle2 size={15} aria-hidden="true"/>}
        {configured?'已配置':'未配置'}
      </span>
    </header>
    {editable ? <>
      <label htmlFor={'model-key-'+id}>{label}</label>
      <div className="model-edit">
        <input ref={field} id={'model-key-'+id} type="password" autoComplete="new-password"
          spellCheck={false} autoCapitalize="none" maxLength={1024} disabled={busy}
          placeholder={configured?'输入新密钥可替换已保存的密钥':'粘贴 '+label}
          onChange={e=>{setDirty(!!e.target.value.trim());setNotice(null);setConfirm(false)}}/>
        <button className="admin-primary" disabled={busy||!dirty} onClick={()=>submit('PUT')}>
          <KeyRound size={16} aria-hidden="true"/>{configured?'更新密钥':'保存密钥'}
        </button>
      </div>
    </> : <p>{external?'密钥由服务器配置，请在服务器上更新。':'服务器尚未启用密钥写入，请检查存储配置。'}</p>}
    <div className="model-actions">
      <button disabled={!configured||dirty||busy} onClick={()=>submit('POST')}>
        <Plug size={16} aria-hidden="true"/>测试连接
      </button>
      {editable && configured && !confirm && <button className="model-remove" disabled={busy||dirty} onClick={()=>setConfirm(true)}>
        <Trash2 size={15} aria-hidden="true"/>移除密钥
      </button>}
    </div>
    {confirm && <div className="model-confirm">
      <p>移除后将无法调用 {name}，已发布的榜单不受影响。</p>
      <button disabled={busy} onClick={()=>setConfirm(false)}>取消</button>
      <button disabled={busy} className="model-remove" onClick={()=>submit('DELETE')}>确认移除</button>
    </div>}
    {notice && <p role={notice.error?'alert':'status'}>{notice.text}</p>}
  </section>
}

export default function ModelSettings({onModels,onAssistant}) {
  const [data,setData]=useState(null)
  const [failure,setFailure]=useState(false)
  const [pending,setPending]=useState(null)
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    let active=true
    setFailure(false)
    api.memeReview('model-keys').then(res=>{
      if(!active)return
      if(res.success && res.data?.deepseek && res.data?.mimo) {
        setData(res.data)
        onModels(res.data)
      } else setFailure(true)
    }).catch(()=>{if(active)setFailure(true)})
    return ()=>{active=false}
  },[attempt,onModels])
  async function run(method,body) {
    setPending({method,provider:body.provider})
    try {
      const res=await api.memeReview('model-keys',method,body)
      if(!res.success) return res.message || '操作失败，请重试。'
      setData(res.data)
      onModels(res.data)
    } catch {
      return '连接失败，请刷新后核对配置状态。'
    } finally {
      setPending(null)
    }
  }
  return <div className="model-settings">
    <div className="model-intro">
      <p>配置任一模型即可在梗库审核助手中使用。密钥仅保存在服务器，保存后不会回显。</p>
      <button onClick={onAssistant}>前往梗库审核 <ArrowRight size={16} aria-hidden="true"/></button>
    </div>
    {failure ? <p role="alert">无法读取配置。<button onClick={()=>retry(n=>n+1)}>重新加载</button></p> :
      !data ? <p role="status">读取配置中…</p> :
      <div className="model-grid">
        {providers.map(([id,name,version])=><Provider key={id} {...{id,name,version,run}} info={data[id]} busy={!!pending}/>)}
      </div>}
    {pending && <p role="status">{pending.method==='POST'?'正在测试连接…':'正在更新配置…'}</p>}
    <p className="model-note">保存密钥不会调用模型。测试连接会发送一条简短的测试消息，可能产生少量费用。审核时仅在点击「发送并分析」后发送指令和候选样本。</p>
  </div>
}
