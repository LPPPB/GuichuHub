// Lucian UX/UI Prompt #038 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#038
import {useEffect, useRef, useState} from 'react'
import {MoreHorizontal, Pencil, Plug, Pause, Play, Trash2} from 'lucide-react'

export default function ModelMenu({row, info, disabled, act, issue}) {
  const [pos,setPos]=useState(null)
  const trigger=useRef(null), menu=useRef(null)
  const items=[
    ...(info.configured?[['probe',issue?'重新测试':'测试连接',Plug]]:[]),
    ['rename','修改显示名称',Pencil],
    ['enable',row.enabled?'停用模型':'启用模型',row.enabled?Pause:Play],
    ['remove','移除模型',Trash2],
  ]
  function close(focus){
    setPos(null)
    if(focus)trigger.current?.focus({preventScroll:true})
  }
  function open(x,y,top){
    if(disabled)return
    const height=items.length*38+23
    const up=y+height>window.innerHeight-8
    setPos({left:Math.max(8,Math.min(x,window.innerWidth-8)-200),
      top:Math.max(8,up?top-height:y),transformOrigin:up?'right bottom':'right top'})
  }
  useEffect(()=>{
    if(!pos)return
    menu.current.querySelector('button:enabled')?.focus({preventScroll:true})
    function outside(e){
      if(!menu.current?.contains(e.target)&&!trigger.current?.contains(e.target))setPos(null)
    }
    const dismiss=()=>setPos(null)
    document.addEventListener('pointerdown',outside)
    window.addEventListener('resize',dismiss)
    window.addEventListener('scroll',dismiss,true)
    return ()=>{
      document.removeEventListener('pointerdown',outside)
      window.removeEventListener('resize',dismiss)
      window.removeEventListener('scroll',dismiss,true)
    }
  },[pos])
  function keydown(e){
    if(e.key==='Escape'||e.key==='Tab'){close(true);return}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
    e.preventDefault()
    const a=[...menu.current.querySelectorAll('button:enabled')]
    const i=a.indexOf(document.activeElement),n=a.length
    a[e.key==='Home'?0:e.key==='End'?n-1:(i+(e.key==='ArrowDown'?1:-1)+n)%n]?.focus()
  }
  return <div className="ms-row" onContextMenu={e=>{e.preventDefault();open(e.clientX,e.clientY,e.clientY)}}>
    <div className="ms-name"><strong>{row.name}</strong>{!row.enabled&&<small>已停用</small>}<code>{row.id}</code></div>
    {(!info.configured||issue) && <span className="ms-warning">{info.configured?'连接失败':'缺少密钥'}</span>}
    <button className="ms-more" ref={trigger} aria-label={row.name+' 的更多操作'} disabled={disabled||(!info.configured&&!info.manageable)}
      aria-haspopup="menu" aria-expanded={!!pos} onClick={()=>{
        const r=trigger.current.getBoundingClientRect()
        if(pos)close(true);else open(r.right,r.bottom+4,r.top-4)
      }}><MoreHorizontal size={21}/></button>
    {pos && <div className="ms-menu" ref={menu} role="menu" aria-label={row.name+' 的操作'} style={pos} onKeyDown={keydown}>
      {items.map(([action,label,Icon])=><button key={action} role="menuitem" tabIndex={-1}
        disabled={action!=='probe'&&!info.manageable} className={action==='remove'?'ms-remove':''}
        onClick={()=>{close(true);act(action)}}><Icon size={17}/>{label}</button>)}
    </div>}
  </div>
}
