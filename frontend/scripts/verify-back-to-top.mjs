import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { chromium, devices } from 'playwright-core'
import { resolvePublicPath } from '../src/routing/publicRoutes.js'

const root = resolve('dist')
const songs = Array.from({ length: 35 }, (_, index) => ({ bvid: `BVpreview${index}`, name: `测试 BGM ${index}`, author: '测试作者' }))
const topics = Array.from({ length: 18 }, (_, index) => ({ id: `topic-${index}`, name: `测试专题 ${index}`, color: '#2468a0' }))
const works = songs.map(song => ({ bvid: song.bvid, title: song.name, author: song.author, views: 1000 }))
const creators = songs.map((_, index) => ({ mid: index + 100, name: `测试 UP 主 ${index}`, follower_count: 1000 }))
const video = { bvid: 'BVsample', title: '测试作品', author: '测试作者', views: 1000, pub_date: 1700000000 }
const browser = await chromium.launch(process.env.LAYOUT_BROWSER_PATH
  ? { executablePath: process.env.LAYOUT_BROWSER_PATH }
  : { channel: process.env.LAYOUT_BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined) })

async function openPage(options, { short = false } = {}) {
  const page = await browser.newPage(options)
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.hostname === 'player.bilibili.com') return route.fulfill({ body: '<html lang="zh-CN"></html>', contentType: 'text/html' })
    if (url.hostname !== 'back-to-top.test') return route.abort()
    if (url.pathname.startsWith('/api/')) {
      let data = []
      if (url.pathname === '/api/dashboard') data = {
        kichu_rank: [video], hot_videos: [], hot_memes: [], hot_songs: short ? [] : songs,
        material_candidates: [], meme_materials: [], danmaku_words: [], comments_gold: [],
      }
      if (url.pathname === '/api/auth/me') data = null
      if (url.pathname === '/api/topics') data = topics
      if (url.pathname === '/api/topics/topic-0') data = { ...topics[0], works, count: works.length }
      if (url.pathname === '/api/up-trends/check') return route.fulfill({ json: { success: true, has_list: true } })
      if (url.pathname === '/api/up-trends/analysis') data = { up_trends: creators, summary: { total_ups: creators.length } }
      return route.fulfill({ json: { success: true, data } })
    }
    const path = resolve(root, resolvePublicPath(url.pathname).kind === 'page' ? 'index.html' : `.${url.pathname}`)
    assert.ok(path.startsWith(root + sep))
    const contentType = { js: 'application/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png' }[path.split('.').at(-1)] || 'text/html'
    try {
      await route.fulfill({ body: await readFile(path), contentType })
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      await route.fulfill({ status: 404, body: '' })
    }
  })
  return page
}

const backButton = page => page.getByRole('button', { name: '回到顶部', exact: true })
const go = (page, path) => page.goto(`https://back-to-top.test${path}`)
const scroll = (page, screens) => page.evaluate(screens => {
  window.scrollTo({ top: document.documentElement.clientHeight * screens, behavior: 'instant' })
  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
}, screens)
const isClearOfHeader = locator => locator.evaluate(el => {
  const header = document.querySelector('.site-header').getBoundingClientRect()
  return el.getBoundingClientRect().top >= header.bottom && el.getBoundingClientRect().bottom <= innerHeight
})
const watchScrollBehavior = page => page.evaluate(() => {
  const original = window.scrollTo
  window.scrollTo = function (options) {
    window.lastBackScrollBehavior = options?.behavior
    return original.call(this, options)
  }
})

try {
  const desktop = await openPage({ viewport: { width: 1440, height: 780 }, reducedMotion: 'no-preference' })
  await go(desktop, '/bgm')
  await desktop.getByRole('heading', { name: '测试 BGM 34', exact: true }).waitFor()
  assert.equal(await backButton(desktop).count(), 0)
  await scroll(desktop, 0.1)
  assert.equal(await backButton(desktop).count(), 0)
  await scroll(desktop, 1.25)
  await backButton(desktop).waitFor({ timeout: 4000 })

  const favorite = desktop.getByTitle('收藏BGM').nth(25)
  await favorite.evaluate(el => {
    const bounds = el.getBoundingClientRect()
    window.scrollTo({ top: scrollY + bounds.y + bounds.height / 2 - (innerHeight - 38), behavior: 'instant' })
  })
  await backButton(desktop).waitFor()
  await favorite.click({ trial: true, timeout: 2500 })
  assert.equal(await backButton(desktop).evaluate(el => Boolean(el.closest('.site-sidebar'))), false)

  // Start at the preceding stop and use the browser's real sequential focus order.
  await desktop.locator('.site-sidebar').locator('a[href], button:not(:disabled)').filter({ visible: true }).last()
    .evaluate(el => el.focus({ preventScroll: true }))
  await desktop.keyboard.press('Tab')
  assert.equal(await backButton(desktop).evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineWidth !== '0px'), true)
  const ring = desktop.locator('.u343-ring')
  const offset = () => ring.evaluate(el => parseFloat(el.style.strokeDashoffset))
  assert.ok(await offset() > 0 && await offset() < 151)
  await scroll(desktop, 100)
  assert.equal(await offset(), 0)
  for (const dark of [true, false]) {
    await desktop.evaluate(value => document.documentElement.classList.toggle('dark', value), dark)
    await desktop.waitForFunction(value => getComputedStyle(document.querySelector('.u343-up')).backgroundColor ===
      (value ? 'rgb(12, 8, 16)' : 'rgb(255, 255, 255)') &&
      getComputedStyle(document.querySelector('.u343-up')).color ===
      (value ? 'rgb(243, 238, 232)' : 'rgb(28, 25, 23)'), dark)
  }
  const before = await desktop.evaluate(() => scrollY)
  await desktop.keyboard.press('Enter')
  await desktop.locator('.u343.fly .u343-rk').waitFor()
  const rocketBody = desktop.locator('.u343.fly .u343-rk .b').first()
  assert.equal(await rocketBody.evaluate(el => getComputedStyle(el).fill), 'rgb(255, 255, 255)')
  await desktop.waitForFunction(y => scrollY > 0 && scrollY < y, before)
  await backButton(desktop).waitFor({ state: 'hidden' })
  assert.ok(await desktop.evaluate(() => scrollY < 120))
  assert.equal(await desktop.getByRole('heading', { name: '热门BGM库' }).evaluate(el => el === document.activeElement), true)
  await desktop.evaluate(() => document.documentElement.classList.add('dark'))
  await scroll(desktop, 1.25)
  await backButton(desktop).click()
  assert.equal(await rocketBody.evaluate(el => getComputedStyle(el).fill), 'rgb(12, 8, 16)')
  await backButton(desktop).waitFor({ state: 'hidden' })
  await desktop.close()

  const phone = await openPage({ ...devices['iPhone 13'], reducedMotion: 'reduce' })
  const cdp = await phone.context().newCDPSession(phone)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 44, right: 24, bottom: 34, left: 0 } })
  await go(phone, '/bgm')
  await phone.getByRole('heading', { name: '测试 BGM 34', exact: true }).waitFor()
  await scroll(phone, 1.25)
  await backButton(phone).waitFor()
  const checkInsets = async locator => {
    const bounds = await locator.boundingBox()
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0)
    assert.ok(bounds.x + bounds.width <= 390 - 24 && bounds.y + bounds.height <= 844 - 34, JSON.stringify(bounds))
    return bounds
  }
  const buttonBounds = await backButton(phone).boundingBox()
  assert.equal(await backButton(phone).evaluate(el => Boolean(el.closest('.site-shortcuts'))), false)
  assert.ok(buttonBounds.x + buttonBounds.width <= 390 - 24)
  assert.ok(buttonBounds.y >= 44 && buttonBounds.y + buttonBounds.height <= 844 - 34)
  assert.ok(buttonBounds.height >= 44)
  await phone.getByRole('heading', { name: '测试 BGM 13', exact: true }).click()
  const close = phone.getByTitle('关闭（停止播放）')
  await close.waitFor()
  const verifyNoOverlap = async () => {
    const button = await backButton(phone).boundingBox()
    const player = await phone.locator('iframe[title="测试 BGM 13"]').boundingBox()
    assert.ok(button.y + button.height < player.y, JSON.stringify({ button, player }))
    await checkInsets(close)
    await close.click({ trial: true })
    await backButton(phone).click({ trial: true })
  }
  await verifyNoOverlap()
  await phone.getByTitle('放大', { exact: true }).click()
  await verifyNoOverlap()
  await close.click()
  await watchScrollBehavior(phone)
  await backButton(phone).click()
  assert.equal(await phone.evaluate(() => window.lastBackScrollBehavior), 'instant')
  const bgmTitle = phone.getByRole('heading', { name: '热门BGM库' })
  assert.equal(await isClearOfHeader(bgmTitle), true)
  assert.equal(await bgmTitle.evaluate(el => el === document.activeElement), true)
  await backButton(phone).waitFor({ state: 'hidden' })

  await go(phone, '/rankings/topics')
  const topicFilter = phone.getByRole('group', { name: '专题切换' })
  await topicFilter.getByRole('button', { name: '下一个专题' }).click()
  await scroll(phone, 2)
  await backButton(phone).click()
  assert.equal(await isClearOfHeader(topicFilter), true)
  assert.equal(await topicFilter.evaluate(el => el === document.activeElement), true)
  await phone.keyboard.press('Tab')
  assert.equal(await topicFilter.getByRole('button', { name: '上一个专题' }).evaluate(el => el === document.activeElement), true)
  assert.equal(await topicFilter.getByText('2 / 18').count(), 1)

  await go(phone, '/rankings/topics/topic-0')
  const topicTitle = phone.getByRole('heading', { name: '测试专题 0作品播放榜' })
  await topicTitle.waitFor()
  await scroll(phone, 2)
  await backButton(phone).click()
  assert.equal(await topicTitle.evaluate(el => el === document.activeElement), true)

  await go(phone, '/up-trends')
  const upFilter = phone.getByRole('group', { name: 'UP主动态视图' })
  await upFilter.getByRole('button', { name: 'UP主列表' }).click()
  await phone.getByRole('link', { name: '测试 UP 主 34', exact: true }).waitFor()
  await scroll(phone, 2)
  await backButton(phone).click()
  assert.equal(await isClearOfHeader(upFilter), true)
  assert.equal(await upFilter.evaluate(el => el === document.activeElement), true)
  assert.equal(await phone.getByRole('link', { name: '测试 UP 主 34', exact: true }).count(), 1)
  await scroll(phone, 2)
  await backButton(phone).waitFor()
  await phone.getByRole('button', { name: '打开导航菜单' }).click()
  await phone.getByRole('dialog', { name: '站点导航' }).waitFor()
  const inertBackButton = phone.locator('.app-shell[inert] .u343-up')
  await inertBackButton.waitFor({ state: 'attached' })
  assert.equal(await inertBackButton.evaluate(el => {
    el.focus({ preventScroll: true })
    return document.activeElement === el
  }), false)
  await phone.keyboard.press('Escape')
  await backButton(phone).waitFor()

  await phone.setViewportSize({ width: 844, height: 390 })
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 44, bottom: 21, left: 44 } })
  await go(phone, '/bgm')
  await phone.getByRole('heading', { name: '测试 BGM 34', exact: true }).waitFor()
  await scroll(phone, 1.3)
  await phone.getByRole('heading', { name: '测试 BGM 8', exact: true }).click()
  await phone.getByTitle('放大', { exact: true }).click()
  await backButton(phone).click({ trial: true })
  const landscapeButton = await backButton(phone).boundingBox()
  const preview = await phone.locator('.mini-player').boundingBox()
  const header = await phone.locator('.site-header').boundingBox()
  assert.ok(landscapeButton.y >= header.y + header.height)
  assert.ok(preview.y >= header.y + header.height)
  assert.ok(landscapeButton.x >= 44 && landscapeButton.x + landscapeButton.width < preview.x)
  assert.ok(preview.x >= 44 && preview.x + preview.width <= 844 - 44 && preview.y + preview.height <= 390 - 21)

  await phone.setViewportSize({ width: 375, height: 720 })
  await backButton(phone).click({ trial: true })
  await phone.setViewportSize({ width: 320, height: 640 })
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 44, right: 0, bottom: 34, left: 0 } })
  await scroll(phone, 1.4)
  await backButton(phone).waitFor()
  const shortcutBoxes = await phone.locator('.site-shortcuts').evaluate(el => [...el.children].map(item => {
    const rect = item.getBoundingClientRect()
    return { left: rect.left, right: rect.right, width: rect.width, height: rect.height, contentWidth: item.scrollWidth }
  }))
  assert.equal(shortcutBoxes.length, 3)
  for (const [index, bounds] of shortcutBoxes.entries()) {
    assert.ok(bounds.left >= 0 && bounds.right <= 320 && bounds.height >= 44)
    assert.ok(bounds.contentWidth <= Math.ceil(bounds.width))
    if (index > 0) assert.ok(bounds.left >= shortcutBoxes[index - 1].right)
  }
  await phone.close()

  const short = await openPage({ viewport: { width: 1440, height: 780 } }, { short: true })
  await go(short, '/bgm')
  await short.getByText('暂无BGM数据').waitFor()
  await scroll(short, 10)
  assert.ok(await short.evaluate(() => scrollY <= document.documentElement.clientHeight))
  assert.equal(await backButton(short).count(), 0)
  await short.locator('footer.site-footer').evaluate(el => { el.style.minHeight = '180vh' })
  await scroll(short, 10)
  assert.ok(await short.evaluate(() => scrollY > document.documentElement.clientHeight))
  assert.equal(await backButton(short).count(), 0, JSON.stringify(await short.evaluate(() => ({
    scrollY, height: document.documentElement.clientHeight,
    footerTop: document.querySelector('.site-footer').getBoundingClientRect().top + scrollY,
    titleTop: document.querySelector('main h1').getBoundingClientRect().top + scrollY,
  }))))
  await short.close()
  console.log('Verified the scroll threshold, short page, targets, keyboard, reduced motion, safe areas and BGM preview.')
} finally {
  await browser.close()
}
