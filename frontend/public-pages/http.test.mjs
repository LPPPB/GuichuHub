import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createPublicPageHandler} from './http.mjs'
import {PUBLIC_ROUTES} from '../src/routing/publicRoutes.js'

async function server(t, pages=new Map(PUBLIC_ROUTES.map(r=>[r.path,{html:`<h1>${r.title}</h1>`,etag:'"abc"'}])), refresh=async()=>({failures:[],validatedTabs:['memes','meme-materials']})) {
  const instance=createServer(createPublicPageHandler({publisher:{snapshot:()=>pages,refresh},buildId:'build-test'}))
  await new Promise(resolve=>instance.listen(0,'127.0.0.1',resolve))
  t.after(()=>new Promise(resolve=>{instance.closeAllConnections();instance.close(resolve)}))
  return `http://127.0.0.1:${instance.address().port}`
}
test('public topic detail deep links resolve only for published topics',async t=>{
  const page={html:'<h1>专题榜</h1>',etag:'"topics"',bootstrap:{sections:{topics:{data:{topics:[{id:'sifeng-music'}]}}}}}
  const base=await server(t,new Map([['/rankings/topics',page]]))
  assert.equal((await fetch(base+'/rankings/topics/sifeng-music')).status,200)
  assert.equal((await fetch(base+'/rankings/topics/private-topic')).status,404)
})

test('exact pages, HEAD, conditional and query requests share cached documents',async t=>{
  const base=await server(t)
  for(const route of PUBLIC_ROUTES) {
    const response=await fetch(base+route.path+'?tracking=1')
    assert.equal(response.status,200)
    assert.equal(response.headers.get('content-type'),'text/html; charset=utf-8')
    assert.equal(response.headers.get('cache-control'),'no-cache')
    assert.equal(response.headers.get('etag'),'"abc"')
    assert.match(await response.text(),/<h1>/)
    assert.equal((await fetch(base+route.path,{method:'HEAD'})).headers.get('etag'),'"abc"')
    assert.equal(await (await fetch(base+route.path,{method:'HEAD'})).text(),'')
    assert.equal((await fetch(base+route.path,{headers:{'If-None-Match':'"other", W/"abc"'}})).status,304)
  }
})

test('meme documents and overview refresh before using cached HTML or ETags',async t=>{
  const pages=new Map([['/memes',{html:'blocked meme',etag:'"old"'}]])
  let refreshed=0
  const base=await server(t,pages,async()=>{
    refreshed++
    pages.set('/memes',{html:'empty list',etag:'"new"'})
    return {failures:[],validatedTabs:['memes','meme-materials']}
  })
  const response=await fetch(base+'/memes',{headers:{'If-None-Match':'"old"'}})
  assert.equal(refreshed,1)
  assert.equal(response.status,200)
  assert.equal(await response.text(),'empty list')
  await fetch(base+'/')
  await fetch(base+'/meme-materials')
  assert.equal(refreshed,3)
})

test('a failed rules refresh cannot serve possibly blocked cached memes',async t=>{
  const pages=new Map([['/memes',{html:'blocked meme',etag:'"old"'}]])
  const base=await server(t,pages,async()=>({failures:['fetch']}))
  const response=await fetch(base+'/memes')
  assert.equal(response.status,503)
  assert.doesNotMatch(await response.text(),/blocked meme/)
})

test('an unavailable or missing meme source cannot confirm stale cached content',async t=>{
  const pages=new Map([['/memes',{html:'blocked meme',etag:'"old"'}]])
  const base=await server(t,pages,async()=>({failures:[],validatedTabs:[]}))
  const response=await fetch(base+'/memes')
  assert.equal(response.status,503)
  assert.doesNotMatch(await response.text(),/blocked meme/)
})
test('canonical redirects, unknown paths and unsupported methods have honest status',async t=>{
  const base=await server(t)
  const redirect=await fetch(base+'/rankings/kichu/?a=1',{redirect:'manual'})
  assert.equal(redirect.status,308)
  assert.equal(redirect.headers.get('location'),'/rankings/kichu?a=1')
  for(const path of ['/unknown','/internal/public-pages','//memes','/rankings%2Fkichu'])assert.equal((await fetch(base+path)).status,404)
  assert.equal((await fetch(base+'/memes',{method:'POST'})).status,405)
  assert.equal(await (await fetch(base+'/__public-pages/build')).text(),'build-test')
})
test('unpublished pages return retryable non-indexable 503',async t=>{
  const base=await server(t,new Map())
  const response=await fetch(base+'/memes')
  assert.equal(response.status,503)
  assert.equal(response.headers.get('retry-after'),'60')
  assert.equal(response.headers.get('x-robots-tag'),'noindex')
})

test('a running publisher refuses pages requested by a different client build',async t=>{
  const base=await server(t)
  assert.equal((await fetch(base+'/memes',{headers:{'X-Public-Pages-Build':'build-test'}})).status,200)
  const incompatible=await fetch(base+'/memes',{headers:{'X-Public-Pages-Build':'previous-build'}})
  assert.equal(incompatible.status,503)
  assert.equal(incompatible.headers.get('x-robots-tag'),'noindex')
})


test('an unrelated source failure does not block a safely confirmed meme page',async t=>{
  const pages=new Map([['/memes',{html:'safe empty list',etag:'"new"'}]])
  const base=await server(t,pages,async()=>({failures:['songs'],validatedTabs:['memes','meme-materials']}))
  const response=await fetch(base+'/memes')
  assert.equal(response.status,200)
  assert.equal(await response.text(),'safe empty list')
})

test('a merged library never serves unconfirmed material links',async t=>{
  const pages=new Map([['/memes',{html:'stale material',etag:'"old"'}]])
  const base=await server(t,pages,async()=>({failures:[],validatedTabs:['memes']}))
  assert.equal((await fetch(base+'/memes')).status,503)
})

test('an adjustment that expires during refresh cannot serve stale HTML',async t=>{
  const pages=new Map([['/memes',{html:'expired override',etag:'"old"',bootstrap:{sections:{memes:{expires_at:1}}}}]])
  const base=await server(t,pages)
  assert.equal((await fetch(base+'/memes')).status,503)
})
