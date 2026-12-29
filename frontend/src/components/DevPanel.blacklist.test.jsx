import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { VocabularyWorkspace } from './VocabularyWorkspace'
import { api } from '../utils/api'

vi.mock('../utils/api', () => ({ api: { vocabulary: vi.fn() } }))
it.each([true, false])('only a successful blacklist save notifies the dashboard: %s', async (success) => {
  const listener = vi.fn(),
    afterSave = vi.fn()
  window.addEventListener('kichu:word-rules-changed', listener)
  try {
    api.vocabulary
      .mockReset()
      .mockImplementation(async (method, body) =>
        method === 'PUT'
          ? { success, message: '保存失败', data: { version: 4, value: body.value } }
          : {
              success: true,
              data: {
                rules: { meme_stopwords: { categories: { 人工屏蔽: ['样本'] } } },
                versions: { meme_stopwords: 3 },
                history: {},
              },
            },
      )
    const user = userEvent.setup()
    render(
      <VocabularyWorkspace
        view="meme_stopwords"
        active
        seeds={[]}
        dictionary={[]}
        pending={[]}
        dirtyChanged={() => {}}
        afterSave={afterSave}
      />,
    )
    await user.type(await screen.findByLabelText('添加规则词'), '哈基米')
    await user.click(screen.getByRole('button', { name: '添加到当前组' }))
    await user.click(screen.getByRole('button', { name: /保存双库停用/ }))
    expect(api.vocabulary).not.toHaveBeenCalledWith('PUT', expect.anything())
    await user.click(screen.getByRole('button', { name: '确认保存本场景' }))
    await waitFor(() =>
      expect(api.vocabulary).toHaveBeenCalledWith('PUT', {
        name: 'meme_stopwords',
        version: 3,
        value: { categories: { 人工屏蔽: ['样本', '哈基米'] } },
      }),
    )
    await screen.findByText(success ? /双库停用已保存/ : /保存失败/)
    expect(listener).toHaveBeenCalledTimes(success ? 1 : 0)
    expect(afterSave).toHaveBeenCalledTimes(success ? 1 : 0)
  } finally {
    window.removeEventListener('kichu:word-rules-changed', listener)
  }
})

it('locates a blocked alias and keeps edits made during a pending refresh', async () => {
  const snapshot = {
    success: true,
    data: {
      rules: { meme_stopwords: { categories: { 常规: [], 人工屏蔽: ['别名'] } } },
      versions: { meme_stopwords: 3 },
      history: {},
    },
  }
  let resolve
  api.vocabulary.mockReset().mockResolvedValueOnce(snapshot).mockReturnValueOnce(new Promise((r) => { resolve = r }))
  const page = (active) => (
    <VocabularyWorkspace
      view="meme_stopwords"
      active={active}
      linked="主词"
      seeds={[]}
      dictionary={[{ id: 'a', name: '主词', aliases: ['别名'] }]}
      pending={[]}
      dirtyChanged={() => {}}
    />
  )
  const { rerender } = render(page(true))
  expect((await screen.findByLabelText('搜索所有分类')).value).toBe('别名')
  expect(screen.getByLabelText('添加规则词').value).toBe('')
  rerender(page(false))
  rerender(page(true))
  await userEvent.click(screen.getByTitle('删除 别名'))
  resolve(snapshot)
  await waitFor(() => expect(screen.getByRole('button', { name: /保存双库停用/ }).disabled).toBe(false))
  expect(screen.queryByTitle('删除 别名')).toBeNull()
})
