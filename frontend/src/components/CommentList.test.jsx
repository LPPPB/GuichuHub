import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import CommentList from './CommentList'

const row = {
  content: '第一句[笑]', emotes: { '[笑]': '/smile.png' }, author: '小明', likes: 0,
  source_video: '视频标题', source_bvid: 'BV1example', source_cover: '/cover.jpg',
  rpid: '123456789012345678', up_liked: true, is_hot: true, location: 'IP属地：山东', replies: 42,
}

it('shows a quiet summary with cover and a direct reply link only on the homepage', () => {
  const { rerender } = render(<CommentList compact comments={[row]} formatNumber={String}/>)
  const link = screen.getByRole('link')
  expect(link).toHaveAttribute('href', 'https://www.bilibili.com/video/BV1example/#reply123456789012345678')
  expect(within(link).getByAltText('')).toHaveAttribute('src', '/cover.jpg')
  expect(within(link).getByAltText('[笑]')).toBeVisible()
  expect(link).toHaveTextContent('小明')
  expect(link).toHaveTextContent('点赞 0')
  expect(screen.queryByText(/山东|官方热门|UP主觉得很赞|42 回复/)).toBeNull()
  rerender(<CommentList comments={[row]} formatNumber={String}/>)
  expect(screen.getByText('山东')).toBeVisible()
  expect(screen.getByText('官方热门')).toBeVisible()
  expect(screen.getByText('UP主觉得很赞')).toBeVisible()
})

it('expands and collapses without losing comments lacking source links', async () => {
  const user = userEvent.setup()
  const comments = Array.from({length: 10}, (_, i) => ({ content: '正文' + i }))
  render(<CommentList compact comments={comments} formatNumber={String}/>)
  expect(screen.getAllByRole('listitem')).toHaveLength(5)
  expect(screen.queryByRole('link')).toBeNull()
  const toggle = screen.getByRole('button', {name:'展开更多评论'})
  await user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getAllByRole('listitem')).toHaveLength(10)
  await user.click(toggle)
  expect(screen.getAllByRole('listitem')).toHaveLength(5)
})
