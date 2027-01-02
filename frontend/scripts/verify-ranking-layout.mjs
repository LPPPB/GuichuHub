import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { chromium } from 'playwright-core'
import { resolvePublicPath } from '../src/routing/publicRoutes.js'

// Run after npm run build. Uses only packaged assets and synthetic API responses;
// no local server, production requests, credentials, or runtime data are involved.
const root = resolve('dist')
const axes = ['播放规模', '观众认可', '收藏倾向', '讨论活跃', '分享倾向', '近期增速']
const video = {
  bvid: 'BVlayout', title: '烧心大赛！【AI全民制作人】长标题在手机端也应保持整齐易读', author: '很长的测试作者名字用于验证窄屏信息布局', views: 4197000,
  pub_date: 1700000000, tname: '鬼畜调教', trend_label: '上升期', likes: 180000, shares: 21000,
  description: '这里是视频简介，用于验证多行文本与关键数据之间的布局。',
  danmaku: 120, comments: 80, duration: 60, potential_score: 71,
  online_observation: { count: 392, display: '392', precision: 'exact', status: 'available', observed_at: 1700000000 },
  radar: { algorithm_version: 'radar-v2', observed_at: 1700000000, baseline_version: 'radar-v2-layout', axes: axes.map((label, i) => ({
    id: ['reach', 'approval', 'retention', 'discussion', 'sharing', 'growth'][i],
    label, score: 60, raw: 60, status: 'available', unit: i === 0 ? '次' : i === 5 ? '播放/小时' : '次/千播放',
    components: (i === 1 ? [{ id: 'likes_rate', label: '点赞', raw: 43, score: 80 }, { id: 'coins_rate', label: '投币', raw: 2, score: 40 }] :
      i === 3 ? [{ id: 'comments_rate', label: '评论', raw: 2, score: 50 }, { id: 'danmaku_rate', label: '弹幕', raw: 5, score: 70 }] :
      [{ id: 'demo', label, raw: 60, score: 60 }]).map(c => ({ ...c, reference: { count: 240, age_min_days: 0, age_max_days: 7 } })),
  })) },
}
const browser = await chromium.launch({
  headless: true,
  ...(process.env.LAYOUT_BROWSER_CHANNEL ? { channel: process.env.LAYOUT_BROWSER_CHANNEL } : {}),
  ...(process.env.LAYOUT_BROWSER_PATH ? { executablePath: process.env.LAYOUT_BROWSER_PATH } : {}),
})
try {
  if (process.env.LAYOUT_SCREENSHOT_DIR) {
    await mkdir(process.env.LAYOUT_SCREENSHOT_DIR, { recursive: true })
  }
  for (const width of [1920, 1440, 1280, 900, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } })
    await page.emulateMedia({ colorScheme: process.env.LAYOUT_COLOR_SCHEME || 'light' })
    await page.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.hostname !== 'layout.test') return route.abort()
      if (url.pathname.startsWith('/api/')) {
        const data = url.pathname === '/api/dashboard' ? {
          kichu_rank: [0, 1, 2].map(i => ({ ...video, bvid: i===0 ? video.bvid : `BVlayout${i}`,official_rank:i+7 })), hot_videos: [video], hot_memes: [], hot_songs: [],
          kichu_rank_meta:{source:'bilibili_official_ranking_v2',status:'available',fetched_at:1700000000,
            historical:true,last_attempt:{outcome:'error'}},
          potential_meta:{source:'independent_discovery',status:'available',fetched_at:1700000000},
          material_candidates: [], meme_materials: [], danmaku_words: [], comments_gold: [],
        } : url.pathname === '/api/auth/me' ? null : []
        return route.fulfill({ json: { success: true, data } })
      }
      const path = resolve(root, resolvePublicPath(url.pathname).kind === 'page' ? 'index.html' : `.${url.pathname}`)
      assert.ok(path.startsWith(root + sep))
      const contentType = path.endsWith('.js') ? 'application/javascript' :
        path.endsWith('.css') ? 'text/css' : path.endsWith('.svg') ? 'image/svg+xml' :
          path.endsWith('.png') ? 'image/png' : 'text/html'
      return route.fulfill({ body: await readFile(path), contentType })
    })
    await page.goto('https://layout.test/')
    await page.getByRole('heading', { name: '鬼畜区排行榜', exact: true }).waitFor()
    await page.getByText('哔哩哔哩官方榜',{exact:true}).waitFor()
    const home = await page.locator('.dashboard-ranking').evaluate(section => {
      const grid = section.closest('[aria-label="总览"]')
      const tiles = [...grid.querySelectorAll('.overview-tile')]
      const frames = [...grid.querySelectorAll('.kb-card, .treasure-card, .danmaku-cloud, .topic-art')]
      const style = getComputedStyle(tiles[0])
      return {
        tileHeights: tiles.map(tile => tile.offsetHeight),
        uniformFrames: frames.every(card => {
          const frame = getComputedStyle(card)
          return frame.borderRadius === style.borderRadius && frame.border === style.border &&
            frame.boxShadow === style.boxShadow && (card.matches('.topic-art') || frame.background === style.background)
        }),
        overviewTiles: tiles.every(card => {
          const tile = getComputedStyle(card)
          return tile.borderRadius === style.borderRadius && tile.background === style.background && tile.border === style.border &&
            tile.boxShadow.includes('inset') && tile.getPropertyValue('--tile-accent').trim() ===
              'rgb(' + tile.getPropertyValue('--bili-default').trim() + ')'
        }),
        layers: style.backgroundImage.match(/linear-gradient/g)?.length ?? 0,
        surface: style.backgroundColor,
        edge: style.borderColor,
        radius: style.borderRadius,
        dark: document.documentElement.classList.contains('dark'),
        top: getComputedStyle(grid.parentElement).paddingTop,
        extra: getComputedStyle(grid).marginTop,
        next: getComputedStyle(section.nextElementSibling).marginTop,
        action: section.querySelector('.kb-heading-link').offsetHeight,
      }
    })
    assert.equal(home.top, width < 768 ? '16px' : '24px')
    assert.equal(home.extra, '0px', 'Hidden heading must not push down the overview')
    assert.equal(home.next, width < 768 ? '20px' : '24px')
    assert.ok(home.action >= 44)
    assert.equal(home.tileHeights.length, 4)
    assert.ok(home.tileHeights.every(height => height <= 130), 'Keep the overview compact')
    assert.ok(home.uniformFrames, 'Home cards should share one frame and background')
    assert.ok(home.overviewTiles, 'All overview tiles use the blue accent and shared edge')
    assert.equal(home.layers, home.dark ? 2 : 0, 'Only dark cards have a gradient rim')
    assert.equal(home.radius, home.dark ? '14px' : '16px')
    if (!home.dark) {
      assert.equal(home.surface, 'rgb(255, 255, 255)')
      assert.equal(home.edge, 'rgb(233, 233, 233)')
    }
    const tile = page.locator('.overview-tile').first()
    const videoCard = page.locator('.dashboard-ranking .kb-card').first()
    for (const card of [tile, videoCard]) {
      await card.hover()
      await page.waitForFunction(el => getComputedStyle(el).translate === '0px -3px', await card.elementHandle(), { timeout: 2000 })
      await page.mouse.move(0, 0)
      await page.waitForFunction(el => getComputedStyle(el).translate === 'none', await card.elementHandle(), { timeout: 2000 })
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await tile.hover()
    assert.equal(await tile.evaluate(el => getComputedStyle(el).translate), 'none')
    await page.mouse.move(0, 0)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    assert.equal(await page.getByRole('img', { name: '视频数据雷达图' }).count(), 0)
    for (const name of ['鬼畜区排行榜', '鬼畜潜力视频']) {
      await page.goto('https://layout.test/')
      await page.getByRole('heading', { name, exact: true }).waitFor()
      if (name === '鬼畜区排行榜') {
        await page.getByRole('link', { name: '查看全部 →' }).first().click()
      } else {
        const section = page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) })
        await section.getByRole('link', { name: '查看全部 →' }).click()
      }
      const card = page.locator('article').first()
      await card.waitFor()
      assert.equal(await card.locator('.kb-rank').textContent(),name==='鬼畜区排行榜'?'7':'1')
      if (name==='鬼畜区排行榜') {
        await page.getByText(/更新失败/).waitFor()
        await page.getByText(/历史榜单/).waitFor()
      } else await page.getByText(/独立发现 · 本批相对评分/).waitFor()
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all(document.getAnimations().filter(animation =>
          Number.isFinite(animation.effect.getComputedTiming().iterations)
        ).map(animation => animation.finished.catch(() => {})))
      })
      const gaps = await page.locator('.kb-page-content > .ranking-source').evaluate(source => {
        const rect = source.getBoundingClientRect()
        return [
          rect.top - source.previousElementSibling.getBoundingClientRect().bottom,
          source.nextElementSibling.getBoundingClientRect().top - rect.bottom,
        ].map(Math.round)
      })
      assert.deepEqual(gaps, [8, width < 768 ? 12 : 16], name + ' source spacing at ' + width)
      const sizes = await card.evaluate(el => {
        const content = el.parentElement.parentElement
        const contentRect = content.getBoundingClientRect()
        const mainRect = document.querySelector('main').getBoundingClientRect()
        const style = getComputedStyle(content)
        return { card: el.getBoundingClientRect().width,
          content: contentRect.width, main: mainRect.width,
          contentCenter: contentRect.left + contentRect.width / 2,
          mainCenter: mainRect.left + mainRect.width / 2,
          padding: parseFloat(style.paddingLeft) + parseFloat(style.paddingRight),
          overflow: document.documentElement.scrollWidth > window.innerWidth }
      })
      assert.ok(sizes.content >= Math.min(sizes.main, 1400) - 2,
        `${width}px ${name}: content shrank: ${JSON.stringify(sizes)}`)
      assert.equal(sizes.overflow, false, `${width}px ${name}: horizontal overflow`)
      assert.ok(sizes.content <= 1401, `${width}px ${name}: maximum width exceeded`)
      assert.ok(Math.abs(sizes.contentCenter - sizes.mainCenter) < 2,
        `${width}px ${name}: content not centered`)
      assert.ok(Math.abs(sizes.card - (sizes.content - sizes.padding)) < 2,
        `${width}px ${name}: card does not fill the content area`)
      const radar = page.locator('.kb-video-radar-slot').first()
      const cardContentWidth = await card.evaluate(el => el.clientWidth -
        parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight))
      assert.equal(await radar.isVisible(), cardContentWidth >= 820,
        `${width}px ${name}: radar visibility does not match available width`)
      assert.equal(await radar.isVisible(), width >= 1280,
        `${width}px ${name}: unexpected radar at a regression viewport`)
      if (name === '鬼畜区排行榜') {
        if (width >= 1280) {
          await radar.getByRole('button', { name: '观众认可详情' }).click()
          await radar.getByRole('dialog', { name: '观众认可' }).waitFor()
          await page.waitForFunction(() => Number(document.querySelector('.kb-video-radar-slot [data-testid="radar-data-polygon"]').getAttribute('points').split(' ')[0].split(',')[1]) <= 50.85)
          await radar.getByRole('button', { name: '关闭详情' }).click({ trial: true, timeout: 1200 })
          if (process.env.LAYOUT_SCREENSHOT_DIR) await page.screenshot({ path: resolve(process.env.LAYOUT_SCREENSHOT_DIR, `${width}-radar-detail.png`) })
          await page.keyboard.press('Escape')
        } else {
          await card.getByRole('button', { name: '视频表现', exact: true }).click()
          const portrait = card.locator('.video-card-mobile-portrait')
          await portrait.getByRole('button', { name: '分享倾向详情' }).click()
          await portrait.getByRole('dialog', { name: '分享倾向' }).waitFor()
          await page.waitForFunction(() => Number(document.querySelector('.video-card-mobile-portrait [data-testid="radar-data-polygon"]').getAttribute('points').split(' ')[0].split(',')[1]) <= 50.85)
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
          if (process.env.LAYOUT_SCREENSHOT_DIR) await page.screenshot({ path: resolve(process.env.LAYOUT_SCREENSHOT_DIR, `${width}-portrait-detail.png`) })
          await card.getByRole('button', { name: '收起表现', exact: true }).click()
        }
      }
      const status = await card.locator('.video-card-status').evaluate(el => ({
        height: el.clientHeight, line: parseFloat(getComputedStyle(el).lineHeight),
      }))
      assert.ok(status.height < status.line * 2, 'Status must remain one line')
      for (const button of await card.locator('.video-card-actions button').all()) {
        if (!await button.isVisible()) continue
        const box = await button.boundingBox()
        const actionBounds = await card.locator('.video-card-actions').boundingBox()
        // Preserve the deployed compact footer; dashboard inline actions are checked separately at 44px.
        const minimumHeight = sizes.card < 560 ? 36 : 44
        assert.ok(box.height >= minimumHeight && box.x >= 0 && box.x + box.width <= width,
          `${width}px: action must fit the viewport and have a ${minimumHeight}px touch target: ${JSON.stringify(box)}`)
        assert.ok(box.x >= actionBounds.x - 1 && box.x + box.width <= actionBounds.x + actionBounds.width + 1,
          `${width}px: action must fit its card action row: ${JSON.stringify(box)}`)
      }
      assert.equal(await card.locator('.video-card-views').evaluate(el => getComputedStyle(el).color), 'rgb(251, 114, 153)')
      await card.getByRole('button', { name: '观测趋势', exact: true }).click()
      await card.getByText(/数据积累中/).waitFor()
      assert.equal(page.url(), `https://layout.test/${name === '鬼畜区排行榜' ? 'rankings/kichu' : 'rankings/potential'}`)
      await card.getByRole('button', { name: '收起趋势', exact: true }).click()
      console.log(`${width}px ${name}: card=${Math.round(sizes.card)}px radar=${await radar.isVisible()}`)
      if (process.env.LAYOUT_SCREENSHOT_DIR) {
        await page.evaluate(()=>window.scrollTo(0,0))
        await page.evaluate(async () => {
          await document.fonts.ready
          await Promise.all(document.getAnimations().filter(animation =>
            Number.isFinite(animation.effect.getComputedTiming().iterations)
          ).map(animation => animation.finished.catch(() => {})))
        })
        await page.screenshot({ path: resolve(process.env.LAYOUT_SCREENSHOT_DIR,
          `${width}-${name === '鬼畜区排行榜' ? 'ranking' : 'potential'}.png`) })
      }
    }
    await page.close()
  }
} finally {
  await browser.close()
}
