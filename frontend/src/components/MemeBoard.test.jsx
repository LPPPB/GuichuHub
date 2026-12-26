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

it('does not draw an unobserved day as zero after midnight',()=>{
  render(<MemeBoard rows={[row]} board={{...board,meta:{...board.meta,window_start:0}}}/>)
  fireEvent.click(screen.getByText('甲热梗'))
  expect(screen.queryByRole('slider')).toBeNull()
  expect(screen.getByText('等待更新七日趋势')).toBeVisible()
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
