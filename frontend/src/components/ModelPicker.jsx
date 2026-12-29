import {useEffect, useId, useRef, useState} from 'react'
import {Check, ChevronDown} from 'lucide-react'
import deepseek from '../assets/providers/deepseek.svg'
import mimo from '../assets/providers/mimo.png'

export const providers = {
  deepseek: {name:'DeepSeek', icon:deepseek, host:'api.deepseek.com', docs:'https://api-docs.deepseek.com/zh-cn/'},
  mimo: {name:'Xiaomi MiMo', icon:mimo, host:'api.xiaomimimo.com', docs:'https://mimo.mi.com/platform/'},
}

export function Brand({id}) {
  return <img alt="" className="ms-brand" src={providers[id].icon}/>
}

export function ModelPicker({label, value, options, onChange, disabled, placeholder='没有可添加的模型'}) {
  const id=useId()
  const ref=useRef(null)
  const [active,setActive]=useState(null)
  const [above,setAbove]=useState(false)
  const current=options.find(o=>o.id===value)
  const choices=options.filter(o=>!o.disabled)
  const open=active!==null && !disabled
  useEffect(()=>{
    if(!open)return
    function outside(e){if(!ref.current.contains(e.target))setActive(null)}
    document.addEventListener('pointerdown',outside)
    return ()=>document.removeEventListener('pointerdown',outside)
  },[open])
  function expand(){
    const rect=ref.current.getBoundingClientRect()
    const frame=ref.current.closest('dialog').getBoundingClientRect()
    setAbove(frame.bottom-rect.bottom<Math.min(240,options.length*48+16)+76 && rect.top-frame.top>frame.bottom-rect.bottom)
    setActive(value || choices[0]?.id || null)
  }
  function choose(next){
    setActive(null)
    if(next!==value)onChange(next)
  }
  function keydown(e){
    if(e.key==='Tab'){setActive(null);return}
    if(open && e.key==='Escape'){e.preventDefault();e.stopPropagation();setActive(null);return}
    if(!['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(e.key))return
    e.preventDefault()
    if(!open)return expand()
    if(['Enter',' '].includes(e.key))return choose(active)
    const n=choices.length, i=choices.findIndex(o=>o.id===active)
    const next=choices[e.key==='Home'?0:e.key==='End'?n-1:(i+(e.key==='ArrowUp'?-1:1)+n)%n]
    setActive(next.id)
    document.getElementById(id+next.id)?.scrollIntoView?.({block:'nearest'})
  }
  const content=o=><>{o.brand && <Brand id={o.id}/>}<span>{o.name}</span></>
  return <div className="ms-picker" ref={ref}>
    <button type="button" role="combobox" aria-label={label} aria-expanded={open} aria-controls={open?id:undefined}
      aria-activedescendant={open?id+active:undefined} disabled={disabled||!choices.length}
      onBlur={()=>setActive(null)} onKeyDown={keydown} onClick={()=>open?setActive(null):expand()}>
      {current?content(current):placeholder}<ChevronDown size={18}/>
    </button>
    {open && <div className={'ms-options'+(above?' above':'')} role="listbox" id={id} aria-label={label}>
      {options.map(o=><button key={o.id} type="button" role="option" id={id+o.id} tabIndex={-1}
        onMouseDown={e=>e.preventDefault()} onMouseMove={()=>!o.disabled&&setActive(o.id)}
        disabled={o.disabled} aria-selected={o.id===value} className={o.id===active?'hot':''}
        onClick={()=>choose(o.id)}>{content(o)}{value===o.id&&<Check size={17}/>}</button>)}
    </div>}
  </div>
}
