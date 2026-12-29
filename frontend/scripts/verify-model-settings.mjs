// Run after npm run build. No real admin credentials, providers or candidate data.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {preview} from 'vite'

const server=await preview({preview:{host:'127.0.0.1',port:0}})
const base='http://127.0.0.1:'+server.httpServer.address().port
const browser=await chromium.launch(process.env.LAYOUT_BROWSER_PATH
  ? {executablePath:process.env.LAYOUT_BROWSER_PATH}
  : {channel:'msedge'})
try {
  for(const width of [1280,375,320,1024]){
    const errors=[],calls=[]
    const page=await browser.newPage({viewport:{width,height:840},reducedMotion:'reduce',
      colorScheme:width===320||width===1024?'dark':'light'})
    page.setDefaultTimeout(4500)
    page.on('pageerror',e=>errors.push(e.message))
    const models={
      deepseek:{external:true,configured:true,manageable:true,editable:false,revision:'a',
        catalog:{'deepseek-flash':'DeepSeek V4.1 Flash'},models:[{id:'deepseek-flash',name:'DeepSeek V4.1 Flash',enabled:true}]},
      mimo:{configured:false,editable:true,manageable:true,revision:'b',catalog:{'mimo-v2.6-flash':'MiMo V2.6 Flash'},models:[]},
    }
    const board={hot_memes:[],meme_materials:[]}
    const overview={assistant:models,dictionary:[],adjustments:[],preview:{boards:board,candidates:board,base_boards:board}}
    await page.route('**/api/**',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname
      let data=null
      if(path==='/api/auth/me')data={admin:true}
      if(path.endsWith('/overview'))data=overview
      if(path.endsWith('/meme-seed-words'))data={version:1,words:[],links:{}}
      if(path.endsWith('/model-keys')){
        const body=req.postDataJSON()
        if(body){
          calls.push(body.action)
          const info=models[body.provider]
          if(body.action==='add'){
            info.configured=true
            info.models.push({id:body.model,name:info.catalog[body.model],enabled:true})
            info.revision='added'
          }
          if(body.action==='enable'){
            info.models[0].enabled=body.enabled
            info.revision='changed'
          }
        }
        data=models
      }
      if(path.endsWith('/assistant'))calls.push('unexpected send')
      await route.fulfill({json:{success:true,data}})
    })
    const check=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
      [...document.querySelectorAll('.ms-body,.ms-dialog,.ms-menu,.ms-options')].every(el=>el.scrollWidth<=el.clientWidth+1)), 'overflow at '+width)
    const click=name=>page.getByRole('button',{name,exact:true}).click()
    const shot=async name=>{
      if(process.env.MODEL_SHOTS)await page.screenshot({path:process.env.MODEL_SHOTS+'/'+width+'-'+name+'.png'})
    }
    await page.goto(base+'/admin/memes?assistant=1')
    await page.getByLabel('审核指令').fill('保留此条审核指令')
    await click('管理模型')
    await click('添加模型')
    const picker=page.getByRole('combobox',{name:'服务商'})
    await picker.click()
    await page.getByRole('option',{name:'Xiaomi MiMo'}).waitFor()
    await page.evaluate(()=>Promise.all([...document.querySelectorAll('.ms-brand')].map(i=>i.decode())))
    await check()
    await shot('picker')
    await page.keyboard.press('Escape')
    await page.getByLabel('API Key',{exact:true}).fill('sk-browser-test-only')
    await click('测试连接')
    assert.equal(calls.length,0)
    await click('发送测试')
    await page.getByText('模型已回复').waitFor()
    await click('保存')
    await page.getByText('已添加模型').waitFor()
    await page.getByText('已添加模型').waitFor({state:'hidden'})
    await check()
    await shot('settings')
    await click('前往梗库审核')
    const select=page.getByLabel('审核模型')
    await select.selectOption('mimo:mimo-v2.6-flash:added')
    assert.equal(await page.getByLabel('审核指令').inputValue(),'保留此条审核指令')
    await check()
    await click('管理模型')
    await click('MiMo V2.6 Flash 的更多操作')
    await check()
    await shot('menu')
    await page.getByRole('menuitem',{name:'停用模型'}).click()
    await page.getByText('已停用',{exact:true}).waitFor()
    await click('前往梗库审核')
    assert.equal(await select.inputValue(),'')
    assert(await page.getByText('发送并分析').isDisabled())
    assert.deepEqual(calls,['probe','add','enable'])
    assert.deepEqual(errors,[])
    console.log(width,'OK')
    await page.close()
  }
}finally{
  await browser.close()
  await new Promise(resolve=>server.httpServer.close(resolve))
}
