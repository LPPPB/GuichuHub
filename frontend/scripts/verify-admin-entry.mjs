import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {preview} from 'vite'

const server = await preview({preview:{host:'127.0.0.1', port:0}})
const base = 'http://127.0.0.1:' + server.httpServer.address().port
let browser
try {
  browser = await chromium.launch({headless:true, executablePath:process.env.LAYOUT_BROWSER_PATH})
  const page = await browser.newPage()
  let admin = false
  const calls = []
  const stop = Date.parse('2026-12-27T00:00:00+08:00') / 1000
  const week = {start:stop - 7 * 86400, stop, now:stop - 1, slots:[], batches:[], budgets:[], summary:{eligible:0}}
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    calls.push(path)
    if (path === '/api/auth/verify') admin = true
    const data = path === '/api/auth/me' ? {admin}
      : path === '/api/dashboard' ? {}
      : path === '/api/admin/potential/batches' ? week : null
    await route.fulfill({json:{success:true, data}})
  })
  await page.goto(base + '/admin/demo')
  await page.getByRole('button',{name:'验证管理员身份'}).waitFor()
  assert.deepEqual(calls, ['/api/auth/me'])
  await page.getByRole('button',{name:'验证管理员身份'}).click()
  await page.getByRole('heading',{name:'示例演示',level:1}).waitFor()
  assert.equal(await page.locator('.site-sidebar').count(), 0)
  assert.match(await page.locator('meta[name="robots"]').getAttribute('content'), /noindex/)
  await page.reload()
  await page.getByRole('heading',{name:'示例演示',level:1}).waitFor()
  const nav = page.getByRole('navigation',{name:'管理导航'})
  const destinations = await nav.getByRole('link').evaluateAll(links => links.map(link => link.getAttribute('href')))
  assert.deepEqual(destinations.sort(), [
    '/admin', '/admin/topics', '/admin/memes', '/admin/creators', '/admin/rules',
    '/admin/backtest', '/admin/health', '/admin/meme-trial', '/admin/ai', '/admin/administrators', '/admin/demo',
  ].sort())
  await nav.getByRole('link',{name:'控制台概览'}).click()
  await page.goBack()
  await page.getByRole('heading',{name:'示例演示',level:1}).waitFor()
  await nav.getByRole('link',{name:'回测面板',exact:true}).click()
  await page.waitForURL(base + '/admin/backtest')
  await page.getByRole('button',{name:'V1 回测分析',exact:true,pressed:true}).waitFor()
  await page.getByText('本期没有可查看的 V1 留档。',{exact:true}).waitFor()
  assert.ok(calls.includes('/api/admin/potential/batches'))
  await page.getByRole('link',{name:'返回主站'}).click()
  await page.waitForURL(base + '/')
  await page.goto(base + '/memes?from=admin-check')
  await page.getByRole('button',{name:'管理控制台',exact:true}).click()
  await page.waitForURL(base + '/admin')
  await page.getByRole('link',{name:'返回主站'}).click()
  await page.waitForURL(base + '/memes?from=admin-check')
  console.log('Admin authentication, navigation, refresh, history and return passed')
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
