import { mkdir } from 'node:fs/promises'
import { preview } from 'vite'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/admin/memes'
const output = process.env.REVIEW_SCREENSHOTS
if (output) await mkdir(output, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.LAYOUT_BROWSER_PATH })
async function fixtures(p) {
  const rows = [
    { meme_id: 'a', keyword: '大肥鱼', heat: 335000, video_count: 42 },
    { meme_id: 'b', keyword: '华强买瓜', heat: 175000, video_count: 26 },
  ]
  const candidates = Array.from({ length: 32 }, (_, i) => ({
    meme_id: 'c' + i,
    keyword:
      [
        '二仙桥',
        '复仇者联盟',
        '凌企鹅',
        '哈基米',
        '魔法石',
        '霍格沃茨',
        '开心麻花',
        '哆啦A梦',
        'MJ 宇宙',
        '回答我',
        '大力出奇迹',
        '电子榨菜',
      ][i] || '样本词 ' + i,
    heat: 400000 - i * 12000,
    video_count: 48 - i,
  }))
  const boards = { hot_memes: rows, meme_materials: [] }
  const dictionary = [...rows, ...candidates].map((r) => ({
    id: r.meme_id,
    name: r.keyword,
    aliases: r.meme_id === 'b' ? ['买瓜'] : [],
  }))
  const overview = {
    last_run: '5934',
    reviewed_run: '5933',
    needs_review: true,
    dictionary,
    adjustments: [],
    baseline: { hot_memes: [], meme_materials: [] },
    preview: {
      boards,
      base_boards: boards,
      candidates: { hot_memes: candidates },
      sources: { hot_memes: '5934' },
      source_times: { hot_memes: 1798441437 },
    },
    suspected_aliases: [{ source: 'a', target: 'b', shared: 3 }],
  }
  await p.route('**/api/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    const data = path.endsWith('/me')
      ? { admin: true }
      : path.endsWith('/overview')
        ? overview
        : path.endsWith('/preview')
          ? { token: 'qa', boards: { hot_memes: [rows[0], candidates[0]], meme_materials: [] } }
          : path.endsWith('/evidence')
            ? {
                total: 1,
                items: [
                  { bvid: 'BV1234567890', raw_term: '大肥鱼', source: 'tag', video: { title: '合成验收视频' } },
                ],
              }
            : path.endsWith('/vocabulary')
              ? {
                  versions: { meme_stopwords: 1 },
                  history: {},
                  rules: { meme_stopwords: { categories: { 人工屏蔽: ['示例词'] } } },
                }
              : path.endsWith('/meme-seed-words')
                ? {
                    words: req.method() === 'PUT' ? req.postDataJSON().words : ['大肥鱼', '华强买瓜'],
                    version: 2,
                    links: {},
                  }
                : {}
    await route.fulfill({ json: { success: true, data } })
  })
}
try {
  const errors = []
  for (const width of [1440, 375, 768, 2547]) {
    const page = await browser.newPage({
      viewport: { width, height: 950 },
      colorScheme: width === 375 ? 'dark' : 'light',
      reducedMotion: width === 768 ? 'reduce' : 'no-preference',
    })
    page.on('pageerror', (e) => {
      console.error(e)
      errors.push(e.message)
    })
    page.setDefaultTimeout(5000)
    await fixtures(page)
    await page.goto(base)
    const click = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).click()
    async function snap(name) {
      await page.waitForTimeout(500)
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        name + ' overflow ' + width,
      )
      if (output) await page.screenshot({ path: output + '/' + name + '-' + width + '.png' })
    }
    const chosen = page.getByRole('region', { name: '选择区' })
    const available = page.getByRole('region', { name: '备选区' })
    const chosenNames = () => chosen.getByRole('heading', { level: 4 }).allTextContents()
    await chosen.getByRole('heading', { name: '大肥鱼' }).waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow')
    await snap('review')
    if (width >= 1440) await available.getByLabel('拖动 二仙桥').dragTo(chosen.getByRole('heading', { level: 3 }))
    else {
      await click(/备选 3/)
      await available.getByRole('button', { name: '加入选择区 二仙桥' }).click()
      await click(/展示 3/)
    }
    assert.deepEqual(await chosenNames(), ['二仙桥', '大肥鱼', '华强买瓜'])
    if (width >= 1440) {
      const first = chosen.getByLabel('拖动 大肥鱼')
      const target = chosen.getByRole('listitem').first()
      await first.dragTo(target, { targetPosition: { x: 12, y: 3 } })
    } else {
      await chosen.getByRole('button', { name: '上移 大肥鱼' }).click()
    }
    assert.deepEqual(await chosenNames(), ['大肥鱼', '二仙桥', '华强买瓜'])
    if (width >= 1440) {
      const list = chosen.getByRole('list')
      const [listBox, firstBox, secondBox] = await Promise.all([
        list.boundingBox(),
        chosen.getByRole('listitem').nth(0).boundingBox(),
        chosen.getByRole('listitem').nth(1).boundingBox(),
      ])
      const gap = (firstBox.y + firstBox.height + secondBox.y) / 2 - listBox.y
      await chosen.getByLabel('拖动 华强买瓜').dragTo(list, { targetPosition: { x: 20, y: gap } })
      assert.deepEqual(await chosenNames(), ['大肥鱼', '华强买瓜', '二仙桥'])
    }
    await chosen.getByRole('button', { name: '移回备选 华强买瓜' }).click()
    if (width < 981) await click(/备选 3/)
    await available.getByRole('heading', { name: '华强买瓜' }).waitFor()
    await page.getByRole('button', { name: '预览调整' }).click()
    await page.getByRole('button', { name: '发布榜单调整' }).waitFor()
    await snap('preview')
    await click('发布榜单调整')
    await page.getByRole('status').waitFor()

    await click('查词与诊断')
    await page.locator('.u273-rw').first().waitFor()
    await snap('lookup')
    await page.locator('.u273-rw').first().click()
    await page.getByText('BV 证据', { exact: true }).waitFor()
    await snap('detail')
    await page.keyboard.press('j')
    await page.getByRole('heading', { name: '华强买瓜' }).waitFor()
    await page.keyboard.press('k')
    await click('合并同义词')
    await page.getByLabel('保留主名').fill('买瓜')
    await page.getByRole('dialog').getByRole('button', { name: '华强买瓜' }).click()
    await click('加入审核发布单')
    await click('待发布 1 项')
    await page.getByText('大肥鱼 并入 华强买瓜').waitFor()
    await click('继续编辑')
    await click('主动搜索词')
    await page.getByLabel('采集搜索词', { exact: true }).fill('大肥鱼\n朋友的酒')
    await click('保存采集设置')
    await page.getByText(/搜索词已保存/).waitFor()
    await snap('seeds')
    await click('双库停用')
    await page.getByLabel('添加规则词').waitFor()
    await snap('rules')
    await page.goBack()
    await page.getByLabel('采集搜索词', { exact: true }).waitFor()
    await click('梗词典')
    await click('主动搜索词')
    await page.getByLabel('采集搜索词', { exact: true }).waitFor()
    await page.close()
  }
  const tablet = await browser.newPage({ viewport: { width: 1180, height: 900 }, hasTouch: true })
  tablet.on('pageerror', (e) => errors.push(e.message))
  await fixtures(tablet)
  await tablet.goto(base)
  const tabletChosen = tablet.getByRole('region', { name: '选择区' })
  const handle = tablet.getByRole('region', { name: '备选区' }).getByLabel('拖动 二仙桥')
  await handle.waitFor()
  const [start, end] = await Promise.all([
    handle.boundingBox(),
    tabletChosen.getByRole('heading', { level: 3 }).boundingBox(),
  ])
  const touch = await tablet.context().newCDPSession(tablet)
  const from = { x: start.x + start.width / 2, y: start.y + start.height / 2 }
  const to = { x: end.x + end.width / 2, y: end.y + end.height / 2 }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to] })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await tabletChosen.getByRole('heading', { name: '二仙桥' }).waitFor()
  assert.equal(await tabletChosen.getByRole('heading', { level: 4 }).first().textContent(), '二仙桥')
  await tablet.close()
  assert.deepEqual(errors, [])
  console.log(
    'Desktop/mobile/tablet: drag or tap to select, manual reorder, remove, preview/publish, dictionary and seeds passed without page errors or overflow.',
  )
} finally {
  await browser.close()
  await new Promise((resolve) => server.httpServer.close(resolve))
}
