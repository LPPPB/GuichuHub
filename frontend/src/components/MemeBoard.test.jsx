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
