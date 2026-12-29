import {it, expect, vi} from 'vitest'
import {render,screen,fireEvent} from '@testing-library/react'
import MemeBoard from './MemeBoard'
import MemeAssistant from './MemeAssistant'
import {api} from '../utils/api'
vi.mock('../utils/api',()=>({api:{memeReview:vi.fn()}}))
const row={meme_id:'a',keyword:'甲热梗',creator_count:4,video_count:5,aliases:['甲别名'],
  related_tags:[{keyword:'关联热点',shared:5}],daily_series:[0,1,2,0,1,1,0],
  related_videos:[{bvid:'BV1111111111',title:'甲作品'}]}
const board={meta:{data_as_of:100,observed:6,tagged:5,windows:[],trend_available:true},
  rising:[{...row,keyword:'新话题',joined_creators:3,previous_creators:0,recent_creators:3}]}

it('searches folded words and opens the correct work and rising tab',()=>{
  render(<MemeBoard rows={[row]} board={board}/>)
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'关联热点'}})
  fireEvent.click(screen.getByText('甲热梗'))
  expect(screen.getByText('甲作品').href).toContain('BV1111111111')
  fireEvent.click(screen.getByText('升温榜'))
  expect(screen.getByText('新话题')).toBeTruthy()
})
it('does not claim a decline when coverage is missing',()=>{
  render(<MemeBoard rows={[]} board={{...board,meta:{...board.meta,trend_available:false}}}/>)
  fireEvent.click(screen.getByText('升温榜'))
  expect(screen.getByText(/样本不足/)).toBeTruthy()
  expect(screen.queryByText('新话题')).toBeNull()
})
it('joins materials once without changing seven day counts and supports keyboard inspection',()=>{
  const hot={...row,creators:[{mid:42,name:'作者甲',video_count:2}],daily_creators:[0,1,1,0,1,1,0],
    total_views:1200,measured_count:3,latest_videos:row.related_videos}
  const material={meme_id:'a',name:'素材别名',total_views:9999,
    related_videos:[...row.related_videos,{bvid:'BV2222222222',title:'旧作品'}],
    related_songs:[{bvid:'BV3333333333',name:'配乐'}]}
  render(<MemeBoard rows={[hot]} materials={[material,{name:'未上榜素材'}]} board={board}/>)
  expect(screen.getByText('未上榜素材')).toBeVisible()
  expect(screen.getByText(/1200\*/)).toBeVisible()
  expect(screen.getByText(/仅合计已实测/)).toBeVisible()
  expect(screen.queryByText(/9999/)).toBeNull()
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'素材别名'}})
  fireEvent.click(screen.getByText('甲热梗'))
  expect(screen.getAllByText('甲作品')).toHaveLength(1)
  expect(screen.getByText('旧作品')).toBeVisible()
  expect(screen.getByText('配乐')).toBeVisible()
  expect(screen.getByRole('link',{name:/作者甲/})).toHaveAttribute('href','https://space.bilibili.com/42')
  const slider=screen.getByRole('slider')
  fireEvent.keyDown(slider,{key:'ArrowLeft'})
  expect(slider).toHaveAttribute('aria-valuenow','5')
  fireEvent.click(screen.getByText('UP 主数'))
  expect(slider).toHaveAttribute('aria-label','七日参与 UP 主趋势')
  fireEvent.click(screen.getByText('甲热梗'))
  expect(screen.queryByRole('slider')).toBeNull()
})

it('keeps old snapshots usable with no invented timeline',()=>{
  render(<MemeBoard rows={[{keyword:'旧梗',related_videos:row.related_videos}]} materials={[{name:'旧梗'}]}/>)
  fireEvent.click(screen.getByText('旧梗'))
  expect(screen.getByText('甲作品')).toBeVisible()
  expect(screen.queryByRole('slider')).toBeNull()
})

it('shows public posting and creator trends independently of private ranking data',()=>{
  const start=Date.parse('2026-12-21T00:00:00+08:00')/1000
  const submission_trend={window_start:start,data_as_of:start+6*86400+120,
    daily_series:[0,1,0,1,0,0,0],daily_creators:[0,1,0,1,0,0,0],
    creators:[{mid:35,name:'公开作者',video_count:2}],creator_count:1,measured_count:1,median_views:5000}
  render(<MemeBoard rows={[{keyword:'哈利·波特',heat:900,trend_label:'爆发期',total_views:8100,
    video_count:2,related_videos:row.related_videos,submission_trend}]}/>)
  expect(screen.getByRole('img',{name:/0、1、0、1、0、0、0/})).toBeVisible()
  expect(screen.queryByText('升温榜')).toBeNull()
  expect(screen.getByText('1 位 UP 主')).toBeVisible()
  fireEvent.click(screen.getByText('哈利·波特'))
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext','12/27 0 部')
  fireEvent.click(screen.getByText('UP 主数'))
  fireEvent.keyDown(screen.getByRole('slider'),{key:'ArrowLeft'})
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext','12/26 0 位')
  expect(screen.getByRole('link',{name:/公开作者/})).toHaveAttribute('href','https://space.bilibili.com/35')
  expect(screen.getByText(/（含估算） · 1 部实测/)).toBeVisible()
})

it('keeps the tapped date on touch release and resets it when the mouse leaves',()=>{
  render(<MemeBoard rows={[row]} board={board}/>)
  fireEvent.click(screen.getByText('甲热梗'))
  const chart=screen.getByRole('slider')
  chart.getBoundingClientRect=()=>({left:20,width:300})
  fireEvent.pointerDown(chart,{pointerType:'touch',clientX:120})
  expect(chart).toHaveAttribute('aria-valuenow','2')
  fireEvent.pointerUp(chart,{pointerType:'touch',clientX:120})
  fireEvent.pointerOut(chart,{pointerType:'touch'})
  expect(chart).toHaveAttribute('aria-valuenow','2')
  fireEvent.pointerMove(chart,{pointerType:'mouse',clientX:170})
  expect(chart).toHaveAttribute('aria-valuenow','3')
  fireEvent.pointerOut(chart,{pointerType:'mouse'})
  expect(chart).toHaveAttribute('aria-valuenow','6')
})

it('does not draw an unobserved day as zero after midnight',()=>{
  render(<MemeBoard rows={[row]} board={{...board,meta:{...board.meta,window_start:0}}}/>)
  fireEvent.click(screen.getByText('甲热梗'))
  expect(screen.queryByRole('slider')).toBeNull()
  expect(screen.getByText('等待更新七日趋势')).toBeVisible()
})

it('retains the six observed days across midnight and leaves today unplotted',()=>{
  const start=Date.parse('2026-12-21T00:00:00+08:00') / 1000
  const meta={...board.meta,window_start:start,data_as_of:start+6*86400-3600}
  const hot={...row,daily_creators:[0,1,1,0,1,1,0]}
  const {rerender}=render(<MemeBoard rows={[hot]} board={{...board,meta}}/>)
  expect(screen.getByRole('img',{name:/0、1、2、0、1、1$/})).toBeVisible()
  expect(screen.queryByText(/今日 0 部/)).toBeNull()
  fireEvent.click(screen.getByText('甲热梗'))
  const slider=screen.getByRole('slider')
  expect(slider).toHaveAttribute('aria-valuemax','5')
  expect(slider).toHaveAttribute('aria-valuetext','12/26 1 部')
  expect(screen.getByText(/12\/27.*待采集/)).toBeVisible()
  fireEvent.click(screen.getByText('UP 主数'))
  fireEvent.keyDown(slider,{key:'ArrowRight'})
  expect(slider).toHaveAttribute('aria-valuetext','12/26 1 位')
  rerender(<MemeBoard rows={[hot]} board={{...board,meta:{...meta,data_as_of:start+6*86400+60}}}/>)
  fireEvent.keyDown(slider,{key:'End'})
  expect(slider).toHaveAttribute('aria-valuetext','12/27 0 位')
  expect(screen.queryByText(/12\/27.*待采集/)).toBeNull()
})

it('requires explicit staging of an assistant suggestion',async()=>{
  const dictionaryEdit=vi.fn()
  const edit={action:'merge',source:'a',target:'b'}
  api.memeReview.mockResolvedValue({success:true,data:{revision:2,suggestions:[{edit,title:'甲 → 乙',reason:'按指令'}]}})
  render(<MemeAssistant data={{revision:2}} proposal={{dictionary:[],adjustments:[]}} dictionaryEdit={dictionaryEdit}/>)
  fireEvent.change(screen.getByLabelText('审核指令'),{target:{value:'甲合并到乙'}})
  fireEvent.click(screen.getByText('解析指令'))
  const button=await screen.findByText('加入待发布')
  expect(dictionaryEdit).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(dictionaryEdit).toHaveBeenCalledWith(edit)
  expect(api.memeReview).toHaveBeenCalledTimes(1)
})

it('retains both charts when the materials projection follows the hot list',async()=>{
  const {initialProps}=await import('../publicPages/contract')
  const sections={
    memes:{status:'ready',data:{meme_publication:{id:'p',tag_board:board}}},
    'meme-materials':{status:'ready',data:{meme_publication:{id:'p'}}},
  }
  expect(initialProps({sections}).initialData.meme_publication.tag_board).toEqual(board)
})


it('routes cloud requests to an explicit model and blocks a stale selection without losing text',async()=>{
  const props={data:{revision:2},proposal:{dictionary:[],adjustments:[]}}
  const models={mimo:{configured:true,revision:'r1',models:[{id:'mimo-v2.6-flash',name:'初筛',enabled:true}]}}
  const {rerender}=render(<MemeAssistant {...props} models={models}/>)
  const select=screen.getByLabelText('审核模型')
  expect(select).toHaveValue('local')
  fireEvent.change(select,{target:{value:screen.getByText(/初筛/).value}})
  fireEvent.change(screen.getByLabelText('审核指令'),{target:{value:'检查标签'}})
  api.memeReview.mockResolvedValue({success:true,data:{revision:2,suggestions:[]}})
  fireEvent.click(screen.getByText('发送并分析'))
  await screen.findByText('没有可执行的建议。')
  expect(api.memeReview).toHaveBeenCalledWith('assistant','POST',
    {provider:'mimo',model:'mimo-v2.6-flash',revision:'r1',instruction:'检查标签'})
  rerender(<MemeAssistant {...props} models={{mimo:{...models.mimo,models:[]}}}/>)
  expect(screen.getByText('发送并分析')).toBeDisabled()
  expect(screen.getByLabelText('审核指令')).toHaveValue('检查标签')
  expect(screen.queryByText('没有可执行的建议。')).toBeNull()
})
