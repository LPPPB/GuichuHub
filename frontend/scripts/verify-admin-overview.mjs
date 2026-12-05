import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {preview} from 'vite'

const server = await preview({preview:{host:'127.0.0.1',port:0}})
const browser = await chromium.launch({executablePath:process.env.LAYOUT_BROWSER_PATH})
try {
  for (const [width, colorScheme] of [[1440,'light'],[390,'dark']]) {
    const page = await browser.newPage({viewport:{width,height:850},colorScheme})
    const now=1796447000
    let stale=false
    await page.route('**/api/**', route => {
      const url=new URL(route.request().url())
      const data={now, heartbeat:now-(stale?150:1), scheduled_due:now-500, pending:2, review:true,
        latest:{registered:394,status:'success',trigger_source:'scheduled',started_at:now-200,finished_at:now-100},
        collection_status:{phase:'success',last_success_at:now-100,last_scheduled_success_at:now-100},
        observation_status:{phase:'deferred',reason:'time_budget',remaining:39,failed:8,observed:324,updated_at:now},
        days:Array.from({length:7},(_,i)=>({day:i < 2 ? '2026-11-'+(29+i) : '2026-12-0'+(i-1),registered:i?i*10:null,observed:i*4}))}
      return route.fulfill({json:{success:true,status:'live',data:url.pathname.endsWith('/me')?{admin:true}:url.pathname.endsWith('/overview')?data:{pending:[],processed:[]}}})
    })
    await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/admin')
    await page.getByText(/本轮时间预算已用完/).waitFor()
    if (width === 390) {
      const menu = page.getByRole('button', {name:'菜单'})
      const navigation = page.getByRole('navigation', {name:'管理导航'})
      assert.equal(await navigation.isVisible(), false)
      await menu.click()
      assert.equal(await navigation.isVisible(), true)
      await navigation.getByRole('link', {name:'控制台概览'}).click()
      assert.equal(await menu.getAttribute('aria-expanded'), 'false')
    }
    const root = page.locator('html')
    await page.getByRole('button', {name:'切换主题'}).click()
    assert.equal(await root.evaluate(el => el.classList.contains('dark')), colorScheme === 'light')
    await page.getByRole('button', {name:'切换主题'}).click()
    assert.equal(await page.getByRole('alert').count(),0)
    assert.equal(await page.locator('.ov-column').count(),7)
    await page.getByRole('combobox').selectOption('observed')
    assert.equal(await page.locator('.ov-column span').first().textContent(),'0')
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
    stale=true
    await page.reload()
    await page.getByRole('alert').getByText(/Worker 心跳超时/).waitFor()
    assert.equal(await page.locator('.ov > :first-child').getAttribute('role'),'alert')
    await page.locator('.ov a[href="/admin/creators"]').click()
    await page.getByRole('heading',{name:'UP 主观测',exact:true}).waitFor()
    await page.close()
  }
  console.log('Overview alert, resume state, chart, navigation and viewport checks passed')
} finally {
  await browser.close()
  await new Promise(resolve=>server.httpServer.close(resolve))
}
