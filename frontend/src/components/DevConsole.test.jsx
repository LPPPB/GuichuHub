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
