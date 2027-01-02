import {fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {beforeEach, expect, it, vi} from 'vitest'
import MemeReviewCenter from './MemeReviewCenter'
import {api} from '../utils/api'

vi.mock('../utils/api', () => ({api: {vocabulary: vi.fn(), memeReview: vi.fn(), getMemeSeedWords: vi.fn(), saveMemeSeedWords: vi.fn()}}))
beforeEach(() => {
  vi.clearAllMocks()
  api.getMemeSeedWords.mockResolvedValue({success:true,data:{words:['哈基米'],version:4,links:{}}})
  api.memeReview.mockImplementation(async path => ({success:true,data:path==='overview'?{
    mode:'shadow', dictionary:[{id:'a',name:'哈基米',aliases:[]}], adjustments:[],
    preview:{
      boards:{hot_memes:[{meme_id:'a',keyword:'哈基米',heat:100}],meme_materials:[]},
      base_boards:{hot_memes:[{meme_id:'a',keyword:'哈基米',heat:100}],meme_materials:[]},
      candidates:{
        hot_memes:[{meme_id:'b',keyword:'华强买瓜',heat:200},{meme_id:'c',keyword:'二仙桥',heat:20}],
        meme_materials:[{meme_id:'b',name:'华强买瓜',heat:40}],
      },
    },
    last_run:'one', needs_review:true, draft:null,
  }:path==='preview'?{token:'preview-one',boards:{hot_memes:[],meme_materials:[]}}:{}}))
})

it('previews a board hide before publishing and preserves it on conflict', async () => {
  const user=userEvent.setup()
  render(<MemeReviewCenter />)
  await user.click(await screen.findByRole('button',{name:'移回备选 哈基米'}))
  await user.click(screen.getByRole('button',{name:'预览调整'}))
  await screen.findByRole('button',{name:'发布榜单调整'})
  api.memeReview.mockResolvedValueOnce({success:false,conflict:true,message:'preview expired'})
  await user.click(screen.getByRole('button',{name:'发布榜单调整'}))
  expect(api.memeReview).toHaveBeenLastCalledWith('publish','POST',expect.objectContaining({
    token:'preview-one',proposal:{dictionary:[],adjustments:[{board:'hot_memes',meme_id:'a',action:'hide'}]},
  }))
  await screen.findByRole('alert')
  expect(screen.getByText(/待发布 1 项/)).toBeInTheDocument()
})

it('drops a candidate into heat order, then saves manual order for each board independently', async () => {
  const user=userEvent.setup()
  render(<MemeReviewCenter />)
  const selected=()=>screen.getByRole('region',{name:'选择区'})
  const candidates=()=>within(screen.getByRole('region',{name:'备选区'}))
  await screen.findByRole('region',{name:'选择区'})
  const transfer={setData:vi.fn(),effectAllowed:'move'}
  fireEvent.dragStart(candidates().getByLabelText('拖动 华强买瓜'),{dataTransfer:transfer})
  fireEvent.drop(selected(),{dataTransfer:transfer})
  const selectedNames=()=>within(selected()).queryAllByRole('heading',{level:4}).map(item=>item.textContent)
  expect(selectedNames()).toEqual(['华强买瓜','哈基米'])
  await user.click(within(selected()).getByRole('button',{name:'上移 哈基米'}))
  await user.click(candidates().getByRole('button',{name:'加入选择区 二仙桥'}))
  expect(selectedNames()).toEqual(['哈基米','华强买瓜','二仙桥'])

  await user.click(screen.getByRole('button',{name:'梗素材库'}))
  expect(selectedNames()).toEqual([])
  await user.click(candidates().getByRole('button',{name:'加入选择区 华强买瓜'}))
  await user.click(screen.getByRole('button',{name:'热梗库'}))
  expect(selectedNames()).toEqual(['哈基米','华强买瓜','二仙桥'])

  api.memeReview.mockResolvedValueOnce({success:true,data:{revision:1}})
  await user.click(screen.getByRole('button',{name:'保存草稿'}))
  const draft=api.memeReview.mock.lastCall[2].proposal.adjustments
  expect(draft).toEqual(expect.arrayContaining([
    {board:'hot_memes',meme_id:'a',action:'position',position:1},
    expect.objectContaining({board:'hot_memes',meme_id:'b',action:'add'}),
    expect.objectContaining({board:'meme_materials',meme_id:'b',action:'add'}),
  ]))
})

it('restores a saved hide and retains its published BV links when adding the term back', async () => {
  const load=api.memeReview.getMockImplementation()
  const overview=(await load('overview')).data
  const linked={board:'hot_memes',meme_id:'b',action:'add',bvids:['BV1234567890']}
  overview.adjustments=[{...linked,expires_at:Date.now()/1000+100}]
  overview.preview.boards.hot_memes=[
    {...overview.preview.candidates.hot_memes[0],manual:true},
    ...overview.preview.base_boards.hot_memes,
  ]
  overview.draft={revision:7,payload:{proposal:{dictionary:[],adjustments:[
    {board:'hot_memes',meme_id:'b',action:'hide'},
    {board:'hot_memes',meme_id:'a',action:'position',position:1},
  ]}}}
  api.memeReview.mockResolvedValueOnce({success:true,data:overview})
  const user=userEvent.setup()
  render(<MemeReviewCenter />)
  await user.click(await screen.findByRole('button',{name:'加入选择区 华强买瓜'}))
  const selected=screen.getByRole('region',{name:'选择区'})
  expect(within(selected).getAllByRole('heading',{level:4}).map(item=>item.textContent))
    .toEqual(['华强买瓜','哈基米'])
  api.memeReview.mockResolvedValueOnce({success:true,data:{revision:8}})
  await user.click(screen.getByRole('button',{name:'保存草稿'}))
  expect(api.memeReview).toHaveBeenLastCalledWith('draft','PUT',{
    revision:7,proposal:{dictionary:[],adjustments:[]},
  })
})

it('releases a stale position when a selected term takes that rank', async () => {
  const load=api.memeReview.getMockImplementation()
  const overview=(await load('overview')).data
  const rows=[...overview.preview.boards.hot_memes,overview.preview.candidates.hot_memes[1]]
  overview.preview.boards.hot_memes=rows
  overview.preview.base_boards.hot_memes=rows
  overview.adjustments=[
    {board:'hot_memes',meme_id:'off-board',action:'position',position:1,expires_at:Date.now()/1000+100},
  ]
  api.memeReview.mockResolvedValueOnce({success:true,data:overview})
  const user=userEvent.setup()
  render(<MemeReviewCenter />)
  await user.click(await screen.findByRole('button',{name:'上移 二仙桥'}))
  await user.click(screen.getByRole('button',{name:'预览调整'}))
  expect(api.memeReview.mock.lastCall[2].proposal.adjustments).toEqual(expect.arrayContaining([
    {board:'hot_memes',meme_id:'c',action:'position',position:1},
    {board:'hot_memes',meme_id:'off-board',action:'revoke'},
  ]))
})

it('keeps a compatible published position on a short board when adding a term', async () => {
  const load=api.memeReview.getMockImplementation()
  const overview=(await load('overview')).data
  overview.adjustments=[
    {board:'hot_memes',meme_id:'a',action:'position',position:10,expires_at:Date.now()/1000+100},
  ]
  api.memeReview.mockResolvedValueOnce({success:true,data:overview})
  const user=userEvent.setup()
  render(<MemeReviewCenter />)
  await user.click(await screen.findByRole('button',{name:'加入选择区 华强买瓜'}))
  await user.click(screen.getByRole('button',{name:'预览调整'}))
  expect(api.memeReview.mock.lastCall[2].proposal.adjustments).toEqual([
    {board:'hot_memes',meme_id:'b',action:'add'},
  ])
})

it('saves seed settings separately with the original version and explicit empty list', async () => {
  const user=userEvent.setup()
  api.saveMemeSeedWords.mockResolvedValue({success:true,data:{words:[],version:5,links:{}}})
  render(<MemeReviewCenter initialTab="seeds" />)
  const input=await screen.findByLabelText('采集搜索词')
  await waitFor(()=>expect(input).toHaveValue('哈基米'))
  await user.clear(input)
  await user.click(screen.getByRole('button',{name:'保存采集设置'}))
  expect(api.saveMemeSeedWords).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button',{name:'确认清空搜索词'}))
  expect(api.saveMemeSeedWords).toHaveBeenCalledWith([],4,{})
  expect(api.memeReview.mock.calls.some(([path])=>path==='publish')).toBe(false)
})

it('moves between review tabs with the keyboard and keeps the assistant optional', async () => {
  const user = userEvent.setup()
  render(<MemeReviewCenter />)
  const assistant = await screen.findByText('审核助手')
  expect(assistant.closest('details')).not.toHaveAttribute('open')
  await user.click(assistant)
  expect(screen.getByLabelText('审核指令')).toBeVisible()
  const today = screen.getByRole('tab', {name:'榜单审核'})
  today.focus()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('tab', {name:'生效中', selected:true})).toHaveFocus()
  await user.keyboard('{End}')
  expect(screen.getByRole('tabpanel', {name:'发布记录'})).toBeVisible()
  await user.keyboard('{Home}')
  expect(today).toHaveFocus()
})

it('preserves manually linked evidence and position when extending an adjustment', async()=>{
  const overview=(await api.memeReview('overview')).data
  const edit={board:'hot_memes',meme_id:'a',action:'add',position:1,bvids:['BV1234567890']}
  overview.adjustments=[{...edit,expires_at:Date.now()/1000+3600}]
  api.memeReview.mockResolvedValueOnce({success:true,data:overview})
  const user=userEvent.setup()
  render(<MemeReviewCenter initialTab="adjustments" />)
  await user.click(await screen.findByRole('button',{name:'续期 24 小时'}))
  await user.click(screen.getByRole('button',{name:'预览调整'}))
  expect(api.memeReview.mock.lastCall[2].proposal.adjustments).toEqual([edit])
})

it('reports the scope of a pending hide even on the other board and allows returning from preview', async()=>{
  const user=userEvent.setup()
  render(<MemeReviewCenter />)
  await user.click(await screen.findByRole('button',{name:'移回备选 哈基米'}))
  await user.click(screen.getByRole('button',{name:'梗素材库'}))
  expect(screen.getByText(/热梗库 1 项/)).toBeVisible()
  await user.click(screen.getByRole('button',{name:'预览调整'}))
  await user.click(await screen.findByRole('button',{name:'继续编辑'}))
  expect(screen.getByText(/热梗库 1 项/)).toBeVisible()
})

it('reviews AI categories before saving a versioned stopword list and preserves edits on conflict', async () => {
  const user = userEvent.setup()
  const view = (await api.memeReview('overview')).data
  view.revision = 9
  view.dictionary = [{id:'a',name:'放映厅',aliases:['放映小厅']},{id:'b',name:'AI影视',aliases:[]}]
  view.preview.boards.hot_memes = [{meme_id:'a',keyword:'放映厅'},{meme_id:'b',keyword:'AI影视'}]
  api.memeReview.mockImplementation(async path => ({success:true,data:path==='overview'?view:{
    revision:9,suggestions:[{meme_id:'a',category:'栏目',reason:'栏目名'},{meme_id:'b',category:'泛标签',reason:'分类名'}],
  }}))
  api.vocabulary.mockResolvedValueOnce({success:true,data:{
    versions:{meme_stopwords:4},rules:{meme_stopwords:{categories:{栏目:['旧词'],泛标签:['通用']}}},
  }}).mockResolvedValueOnce({success:false,message:'规则版本冲突'}).mockResolvedValueOnce({success:true})
  render(<MemeReviewCenter models={{deepseek:{configured:true,revision:'v1',models:[{enabled:true,id:'flash',name:'快速'}]}}}/>)
  await user.click(await screen.findByText('分类过滤'))
  await user.selectOptions(await screen.findByLabelText('分类模型'),'deepseek:flash:v1')
  await user.click(screen.getByText('AI 自动分类'))
  expect(api.memeReview).toHaveBeenLastCalledWith('assistant','POST',expect.objectContaining({
    mode:'classify_filters',board:'hot_memes',ids:['a','b'],model:'flash',revision:'v1',
  }))
  await screen.findByText('确认停用 2 个词')
  expect(api.vocabulary).toHaveBeenCalledTimes(1)
  await user.selectOptions(screen.getByLabelText('AI影视的过滤分类'),'')
  await user.selectOptions(screen.getByLabelText('放映厅的过滤分类'),'泛标签')
  expect(screen.getByText('· 放映厅')).toBeInTheDocument()
  await user.click(screen.getByText('确认停用 1 个词'))
  await screen.findByText('规则版本冲突')
  expect(api.vocabulary).toHaveBeenLastCalledWith('PUT',{name:'meme_stopwords',version:4,
    value:{categories:{栏目:['旧词'],泛标签:['通用','放映厅']}}})
  expect(screen.getByLabelText('放映厅的过滤分类')).toHaveValue('泛标签')
  await user.click(screen.getByText('确认停用 1 个词'))
  await screen.findByText('已将 1 个词加入双库停用名单。')
})
