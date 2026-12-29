import {beforeEach, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, within} from '@testing-library/react'
import DevConsole from './DevConsole'
import {api} from '../utils/api'

vi.mock('../utils/api',()=>({api:{getAuthMe:vi.fn(),memeReview:vi.fn()}}))

beforeEach(()=>{
  HTMLDialogElement.prototype.showModal ??= function(){this.open=true}
  HTMLDialogElement.prototype.close ??= function(){this.open=false}
  history.replaceState({},'', '/admin/meme-trial')
  api.getAuthMe.mockResolvedValue({success:true,data:{admin:true}})
  api.memeReview.mockReset()
})

const modelData=(configured=false,models=[])=>({success:true,data:{
  deepseek:{model:'deepseek-flash',configured,editable:true,manageable:true,revision:'v1',
    catalog:{'deepseek-flash':'DeepSeek Flash'},models},
  mimo:{model:'mimo-v2.6-flash',configured:false,editable:true,manageable:true,revision:'v2',
    catalog:{'mimo-v2.6-flash':'MiMo Flash'},models:[]},
}})
const flash={id:'deepseek-flash',name:'DeepSeek Flash',enabled:true}
const click=async name=>fireEvent.click(await screen.findByRole('button',{name}))
async function openSettings(){
  history.replaceState({},'', '/admin/ai')
  render(<DevConsole/>)
  await click('添加模型')
  expect(screen.getByRole('link',{name:'AI 模型设置'})).toHaveAttribute('aria-current','page')
}

it('tests a draft only after confirmation, then saves a model without exposing the key',async()=>{
  api.memeReview.mockResolvedValueOnce(modelData()).mockResolvedValueOnce(modelData())
    .mockResolvedValueOnce(modelData(true,[flash])).mockResolvedValueOnce(modelData(false,[flash]))
  await openSettings()
  const input=screen.getByLabelText('API Key')
  expect(input).toHaveAttribute('type','password')
  fireEvent.change(input,{target:{value:'sk-demo-never-returned'}})
  await click('测试连接')
  expect(api.memeReview).toHaveBeenCalledTimes(1)
  await click('发送测试')
  expect(await screen.findByText('模型已回复')).toBeVisible()
  await click('保存')
  expect(await screen.findByText('已添加模型')).toBeVisible()
  expect(input).toHaveValue('')
  expect(document.body.innerHTML).not.toContain('sk-demo-never-returned')
  await click('API 密钥')
  await click('移除密钥')
  expect(api.memeReview).toHaveBeenCalledTimes(3)
  await click('移除密钥')
  expect(await screen.findByText('已移除密钥')).toBeVisible()
  const draft={provider:'deepseek',model:flash.id,key:'sk-demo-never-returned'}
  expect(api.memeReview.mock.calls).toEqual([['model-keys'],
    ['model-keys','POST',{action:'probe',...draft}],
    ['model-keys','POST',{action:'add',revision:'v1',...draft}],
    ['model-keys','POST',{action:'removeKey',revision:'v1',provider:'deepseek'}]])
})

it('discards keys when switching providers or leaving the settings page',async()=>{
  api.memeReview.mockResolvedValue(modelData())
  await openSettings()
  const field=screen.getByLabelText('API Key')
  fireEvent.change(field,{target:{value:'sk-unsaved-secret'}})
  fireEvent.click(screen.getByRole('combobox',{name:'服务商'}))
  fireEvent.click(screen.getByRole('option',{name:'Xiaomi MiMo'}))
  expect(field).toHaveValue('')
  const next=screen.getByLabelText('API Key')
  expect(next).toHaveValue('')
  fireEvent.change(next,{target:{value:'sk-unsaved-secret'}})
  fireEvent.click(screen.getByRole('link',{name:'新版热梗试排'}))
  expect(next).not.toBeInTheDocument()
  expect(next).toHaveValue('')
  expect(api.memeReview).toHaveBeenCalledTimes(1)
})

it('removes a binding through the menu and can reuse a server-managed key',async()=>{
  const external=models=>{
    const res=modelData(true,models)
    Object.assign(res.data.deepseek,{external:true,editable:false})
    return res
  }
  api.memeReview.mockResolvedValueOnce(external([flash])).mockResolvedValueOnce(external([]))
    .mockResolvedValueOnce(external([flash]))
  history.replaceState({},'', '/admin/ai')
  render(<DevConsole/>)
  await click('API 密钥')
  expect(screen.getByText(/密钥由服务器提供/)).toBeVisible()
  await click('知道了')
  await click('DeepSeek Flash 的更多操作')
  fireEvent.click(screen.getByRole('menuitem',{name:'移除模型'}))
  await click('移除模型')
  expect(await screen.findByText(/还没有模型/)).toBeVisible()
  await click('添加模型')
  fireEvent.click(screen.getByRole('combobox',{name:'服务商'}))
  fireEvent.click(screen.getByRole('option',{name:'DeepSeek'}))
  expect(screen.getByLabelText('API Key')).toHaveAttribute('readonly')
  await click('保存')
  expect(await screen.findByText('已添加模型')).toBeVisible()
  expect(api.memeReview).toHaveBeenLastCalledWith('model-keys','POST',
    {provider:'deepseek',model:flash.id,revision:'v1',action:'add'})
})

it('keeps the trial behind the administrator gate even via its direct link',async()=>{
  api.getAuthMe.mockResolvedValue({success:true,data:{admin:false}})
  render(<DevConsole/>)
  expect(await screen.findByRole('button',{name:'验证管理员身份'})).toBeVisible()
  expect(api.memeReview).not.toHaveBeenCalled()
})

it('shows the trial directly in 功能测试 and refreshes read-only snapshots',async()=>{
  const shadow_tags={active:[{meme_id:'test',keyword:'测试梗'}],rising:[],meta:{windows:[],data_as_of:123}}
  api.memeReview.mockResolvedValueOnce({success:true,data:{preview:{}}})
    .mockResolvedValue({success:true,data:{preview:{shadow_tags},current:{boards:{meme_materials:[{name:'素材样本'}]}}}})
  render(<DevConsole/>)
  const group=await screen.findByRole('heading',{name:'功能测试'})
  const link=within(group.closest('section')).getByRole('link',{name:'新版热梗试排'})
  expect(link).toHaveAttribute('href','/admin/meme-trial')
  expect(link).toHaveAttribute('aria-current','page')
  expect(await screen.findByText(/暂无试排快照/)).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'刷新试排'}))
  expect(await screen.findByText('测试梗')).toBeVisible()
  expect(screen.getByText('素材样本')).toBeVisible()
  expect(screen.queryByText('梗库审核助手')).toBeNull()
  fireEvent.click(screen.getByText('升温榜'))
  expect(screen.getByText(/样本不足/)).toBeVisible()
  expect(api.memeReview.mock.calls).toEqual([['overview'],['overview']])
})

it('keeps navigation accessible when collapsed', async () => {
  api.memeReview.mockResolvedValue({success:true,data:{preview:{}}})
  render(<DevConsole />)
  fireEvent.click(await screen.findByRole('button', {name:'收起侧栏'}))
  expect(screen.getByRole('button', {name:'展开侧栏'})).toHaveAttribute('aria-expanded','false')
  const current = screen.getByRole('link', {name:'新版热梗试排'})
  fireEvent.keyDown(current, {key:'ArrowUp'})
  expect(screen.getByRole('link', {name:'数据体检'})).toHaveFocus()
  expect(current).toHaveAttribute('aria-current','page')
})
