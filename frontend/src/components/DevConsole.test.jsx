import {beforeEach, expect, it, vi} from 'vitest'
import {fireEvent, render, screen, within} from '@testing-library/react'
import DevConsole from './DevConsole'
import {api} from '../utils/api'

vi.mock('../utils/api',()=>({api:{getAuthMe:vi.fn(),memeReview:vi.fn()}}))

beforeEach(()=>{
  history.replaceState({},'', '/admin/meme-trial')
  api.getAuthMe.mockResolvedValue({success:true,data:{admin:true}})
  api.memeReview.mockReset()
})

it('lets an admin configure a masked key, probe it and confirm removal',async()=>{
  history.replaceState({},'', '/admin/ai')
  const data=configured=>({success:true,data:{
    deepseek:{model:'deepseek-flash',configured,editable:true},
    mimo:{model:'mimo-v2.6-flash',configured:false,editable:true},
  }})
  api.memeReview.mockResolvedValueOnce(data(false)).mockResolvedValueOnce(data(true))
    .mockResolvedValueOnce(data(true)).mockResolvedValueOnce(data(false))
  render(<DevConsole/>)
  const input=await screen.findByLabelText('DeepSeek API Key')
  expect(screen.getByRole('link',{name:'AI 模型设置'})).toHaveAttribute('aria-current','page')
  expect(input).toHaveAttribute('type','password')
  expect(screen.getByLabelText('MiMo API Key')).toHaveValue('')
  fireEvent.change(input,{target:{value:'sk-demo-never-returned'}})
  fireEvent.click(screen.getAllByRole('button',{name:'保存密钥'})[0])
  expect(await screen.findByText('更新密钥')).toBeVisible()
  expect(input).toHaveValue('')
  expect(document.body.innerHTML).not.toContain('sk-demo-never-returned')
  fireEvent.click(screen.getAllByRole('button',{name:'测试连接'})[0])
  expect(await screen.findByText(/连接成功/)).toBeVisible()
  fireEvent.click(screen.getByText('移除密钥'))
  expect(api.memeReview).toHaveBeenCalledTimes(3)
  fireEvent.click(screen.getByText('确认移除'))
  expect(await screen.findByText(/密钥已移除/)).toBeVisible()
  expect(api.memeReview.mock.calls).toEqual([['model-keys'],['model-keys','PUT',{provider:'deepseek',key:'sk-demo-never-returned'}],
    ['model-keys','POST',{provider:'deepseek'}],['model-keys','DELETE',{provider:'deepseek'}]])
})

it('unmounts sensitive inputs on leaving the settings page',async()=>{
  history.replaceState({},'', '/admin/ai')
  api.memeReview.mockResolvedValue({success:true,data:{deepseek:{configured:false,editable:true},mimo:{configured:false,editable:true}}})
  render(<DevConsole/>)
  const field=await screen.findByLabelText('MiMo API Key')
  fireEvent.change(field,{target:{value:'sk-unsaved-secret'}})
  fireEvent.click(screen.getByRole('link',{name:'新版热梗试排'}))
  expect(field).not.toBeInTheDocument()
  expect(field).toHaveValue('')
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
