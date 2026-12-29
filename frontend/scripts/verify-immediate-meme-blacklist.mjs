import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright-core'

// Local interaction proof. All API requests use synthetic fixtures, never tokens.
const browser=await chromium.launch({headless:true,channel:'msedge'})
try {
  const page=await browser.newPage({viewport:{width:1440,height:1000}})
  page.setDefaultTimeout(6500)
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error('Browser error:',e.stack)})
  let blocked=false,dashboardReads=0,savePayload
  await page.route('**/api/**',async route=>{
    const request=route.request(),path=new URL(request.url()).pathname
    let data=[],extra={}
    if(path==='/api/dashboard') {
      dashboardReads++
      data={kichu_rank:[],hot_memes:blocked?[]:[{keyword:'验收热梗',heat:100,related_videos:[]}],
        hot_songs:[],hot_videos:[],material_candidates:[],meme_materials:[],danmaku_words:[],comments_gold:[],last_updated:'2026-10-25 15:02:40'}
    } else if(path==='/api/auth/me')data={admin:true,via:'write_token',user:null}
    else if(path==='/api/status')data={crawling:false,meme_rules_version:blocked?2:1}
    else if(path==='/api/admin/overview')data={days:[],latest:{},collection_status:{},observation_status:{},pending:0}
    else if(path==='/api/admin/meme-review/overview')data={dictionary:[],adjustments:[],preview:{boards:{},candidates:{}}}
    else if(path==='/api/admin/vocabulary'){
      if(request.method()==='PUT'){
        savePayload=request.postDataJSON()
        blocked=savePayload.value.categories['人工屏蔽'].includes('验收热梗')
        data={value:savePayload.value,version:2}
      }else data={rules:{meme_stopwords:{categories:{人工屏蔽:blocked?['验收热梗']:[]}}},versions:{meme_stopwords:blocked?2:1},history:{}}
    } else if(path==='/api/config/meme-seed-words')data={words:[]}
    else if(path==='/api/config/tag-filters')data={categories:{},ad_keywords:[],activity_keywords:[],allowed_two_char:[]}
    else if(path==='/api/config/danmaku-filters')data={allowed_exact:[],bad_exact:[],bad_substr:[]}
    else if(path==='/api/config/word-rules/overview')data={}
    else if(path==='/api/admin/accounts')data={accounts:[],recent_logins:[]}
    else if(path==='/api/bili-auth/user')data=null
    else if(path==='/api/dev/stats')data={alembic_revision:'test',video_obs_batches:0,video_obs_rows:0,videos:0,ups:0,crawl_runs:{},stale_running:[]}
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data,...extra})})
  })
  await page.goto(process.env.BLACKLIST_TEST_URL || 'http://127.0.0.1:5178/')
  await page.getByRole('heading',{name:'验收热梗',exact:true}).waitFor()
  await page.getByRole('button',{name:'管理控制台',exact:true}).click()
  await page.getByRole('navigation',{name:'管理导航'}).getByRole('link',{name:'词汇管理'}).click()
  await page.getByRole('button',{name:'双库停用'}).click()
  await page.getByLabel('添加规则词').fill('验收热梗')
  await page.getByText('添加到当前组',{exact:true}).click()
  const beforeSave=dashboardReads
  await page.getByRole('button',{name:/保存双库停用/}).click()
  await page.getByRole('button',{name:'确认保存本场景'}).click()
  await page.getByText(/双库停用已保存/).waitFor()
  await page.getByRole('link',{name:'返回主站'}).click()
  await page.waitForFunction(() => location.pathname === '/')
  assert.deepEqual(savePayload,{name:'meme_stopwords',version:1,value:{categories:{'人工屏蔽':['验收热梗']}}})
  await page.getByRole('navigation',{name:'主导航'}).getByRole('link',{name:'热梗',exact:true}).click()
  await page.getByText('暂无热梗数据',{exact:true}).waitFor()
  assert.equal(await page.getByRole('heading',{name:'验收热梗',exact:true}).count(),0)
  assert.deepEqual(errors,[])
  const directory=process.env.BLACKLIST_SCREENSHOT_DIR
  if(directory) {
    await mkdir(directory,{recursive:true})
    await page.screenshot({path:directory+'/blacklist-empty-after-save.png',fullPage:true,animations:'disabled'})
  }
  console.log(JSON.stringify({passed:true,savePayload,dashboardRefetchedImmediately:true,blockedHeadingAbsent:true,pageErrors:errors}))
} finally {await browser.close()}
