import test from 'node:test'
import assert from 'node:assert/strict'
import { createPublisher } from './publisher.mjs'

const section = (v, field='kichu_rank') => ({status:'ready',content_version:v,source_updated_at:null,data:{[field]:[{title:v,bvid:'BV1HYp16oE8v'}]}})

test('a request after a rule save waits for a new read after an older in-flight poll',async()=>{
  let finish,requests=0
  const publisher=createPublisher({buildId:'build1',
    fetchSections:()=>{
      requests++
      if(requests===1)return new Promise(resolve=>{finish=resolve})
      return Promise.resolve({schema_version:1,sections:{memes:{status:'empty',content_version:'blocked',source_updated_at:null,data:{hot_memes:[]}}}})
    },renderPage:async({bootstrap})=>JSON.stringify(bootstrap),
    cache:{load:async()=>new Map(),commitBatch:async()=>{}},
  })
  const old=publisher.refresh()
  await new Promise(resolve=>setImmediate(resolve))
  const fresh=publisher.refresh({afterCurrent:true})
  finish({schema_version:1,sections:{memes:section('old blocked meme','hot_memes')}})
  await Promise.all([old,fresh])
  assert.equal(requests,2)
  assert.equal(publisher.snapshot().get('/memes').bootstrap.sections.memes.status,'empty')
})

function harness() {
  let input={schema_version:1,sections:{'kichu-rank':section('one')}}
  let calls=0, failRender=false, failDisk=false, saved=new Map()
  const publisher=createPublisher({buildId:'build1',clock:()=>1000,
    fetchSections:async()=>structuredClone(input),
    renderPage:async ({route,bootstrap})=>{calls++;if(failRender && route.tabId==='memes')throw Error('render');return JSON.stringify(bootstrap)},
    cache:{load:async()=>saved,commitBatch:async batch=>{if(failDisk)throw Error('disk');saved=new Map(batch)}},
  })
  return {publisher,setInput:v=>{input=v},calls:()=>calls,failRender:()=>{failRender=true},failDisk:()=>{failDisk=true}}
}

test('replace legacy lists on home and both ranking pages, including confirmed empty results', async () => {
  const h = harness()
  h.setInput({schema_version:1, sections:{'kichu-rank':section('legacy'), videos:section('legacy','hot_videos')}})
  await h.publisher.refresh()
  const rank = section('official')
  rank.data.kichu_rank_meta = {source:'bilibili_official_ranking_v2'}
  const videos = {status:'empty', content_version:'strict', source_updated_at:null,
    data:{hot_videos:[], potential_meta:{source:'independent_discovery'}}}
  h.setInput({schema_version:1, sections:{'kichu-rank':rank, videos}})
  assert.deepEqual((await h.publisher.refresh()).failures, [])
  h.setInput({schema_version:1, sections:{'kichu-rank':{status:'unavailable'}, videos:{status:'unavailable'}}})
  await h.publisher.refresh()
  const pages = h.publisher.snapshot()
  for (const [path, tab, expected] of [['/rankings/kichu','kichu-rank',rank], ['/rankings/potential','videos',videos]]) {
    assert.deepEqual(pages.get(path).bootstrap.sections[tab], expected)
    assert.deepEqual(pages.get('/').bootstrap.sections[tab], expected)
  }
})

test('both library URLs load and refresh the joined hot and material sections',async()=>{
  const h=harness()
  for (const version of ['one','two']) {
    const sections={memes:section('hot','hot_memes'),'meme-materials':section(version,'meme_materials')}
    h.setInput({schema_version:1,sections})
    assert.deepEqual((await h.publisher.refresh()).failures,[])
    for (const path of ['/memes','/meme-materials']) {
      assert.deepEqual(h.publisher.snapshot().get(path).bootstrap.sections,sections)
    }
  }
})

test('only sources confirmed in this refresh can authorize cached meme documents',async()=>{
  const h=harness()
  h.setInput({schema_version:1,sections:{memes:section('blocked','hot_memes')}})
  assert.deepEqual((await h.publisher.refresh()).validatedTabs,['memes'])
  assert.deepEqual((await h.publisher.refresh()).validatedTabs,['memes'])
  h.setInput({schema_version:1,sections:{memes:{status:'unavailable',data:{}}}})
  assert.deepEqual((await h.publisher.refresh()).validatedTabs,[])
})
test('publishes changed content and leaves timestamps and ETag unchanged for equal versions', async()=>{
  const h=harness();await h.publisher.refresh()
  const before=h.publisher.snapshot().get('/rankings/kichu');const calls=h.calls()
  assert.ok(before.html.includes('one'))
  assert.deepEqual((await h.publisher.refresh()).changedPaths,[])
  assert.equal(h.calls(),calls)
  assert.equal(h.publisher.snapshot().get('/rankings/kichu').etag,before.etag)
  assert.equal(before.bootstrap.confirmed_at['kichu-rank'],1000)
})
test('keeps failed source and home summary while independently updating another source', async()=>{
  const h=harness();await h.publisher.refresh()
  const before=h.publisher.snapshot().get('/rankings/kichu')
  h.setInput({schema_version:1,sections:{'kichu-rank':{status:'unavailable',data:{}},memes:section('new meme','hot_memes')}})
  await h.publisher.refresh()
  assert.equal(h.publisher.snapshot().get('/rankings/kichu').etag,before.etag)
  assert.ok(h.publisher.snapshot().get('/').html.includes('one'))
  assert.ok(h.publisher.snapshot().get('/memes').html.includes('new meme'))
})
test('failed candidate render or disk commit never replaces a successful batch', async()=>{
  const h=harness();await h.publisher.refresh()
  const home=h.publisher.snapshot().get('/').etag
  h.setInput({schema_version:1,sections:{memes:section('bad','hot_memes')}});h.failRender()
  assert.ok((await h.publisher.refresh()).failures.length)
  assert.equal(h.publisher.snapshot().get('/').etag,home)
  assert.equal(h.publisher.snapshot().has('/memes'),false)
  h.setInput({schema_version:1,sections:{'kichu-rank':section('two')}});h.failDisk()
  await h.publisher.refresh()
  assert.equal(h.publisher.snapshot().get('/').etag,home)
})
test('coalesces overlapping refreshes and retains successful data after fetch failure', async()=>{
  let finish,requests=0
  const publisher=createPublisher({buildId:'build1',clock:()=>1000,
    fetchSections:()=>{requests++;return new Promise(resolve=>{finish=resolve})},renderPage:async()=>'<html>one</html>',
    cache:{load:async()=>new Map(),commitBatch:async()=>{}},
  })
  const a=publisher.refresh(),b=publisher.refresh()
  await new Promise(resolve=>setImmediate(resolve))
  finish({schema_version:1,sections:{'kichu-rank':section('one')}})
  await Promise.all([a,b]);assert.equal(requests,1)
})
test('publishes an explicit empty result and refreshes UP independently', async()=>{
  const h=harness();await h.publisher.refresh()
  h.setInput({schema_version:1,sections:{'kichu-rank':{status:'empty',content_version:'empty',source_updated_at:null,data:{kichu_rank:[]}},'up-trends':section('UP','up_analysis')}})
  await h.publisher.refresh()
  assert.equal(h.publisher.snapshot().get('/rankings/kichu').bootstrap.sections['kichu-rank'].status,'empty')
  assert.ok(h.publisher.snapshot().get('/up-trends').html.includes('UP'))
})
test('a fetch timeout aborts and returns without replacing the committed page',async()=>{
  const saved=new Map(), row=section('last good')
  let offline=false,aborted=false
  const publisher=createPublisher({buildId:'build1',timeoutMs:15,
    fetchSections:async({signal})=>{
      if(!offline)return {schema_version:1,sections:{'kichu-rank':row}}
      signal.addEventListener('abort',()=>{aborted=true});return new Promise(()=>{})
    },renderPage:async()=>'<html>last good</html>',cache:{load:async()=>saved,commitBatch:async()=>{}},
  })
  await publisher.refresh();const before=publisher.snapshot().get('/').etag
  offline=true
  assert.ok((await publisher.refresh()).failures.includes('fetch'))
  assert.equal(aborted,true)
  assert.equal(publisher.snapshot().get('/').etag,before)
})
test('a new build regenerates old cached content before exposing documents',async()=>{
  const h=harness();await h.publisher.refresh();const old=h.publisher.snapshot()
  const publisher=createPublisher({buildId:'build2',fetchSections:async()=>{throw Error('offline')},
    renderPage:async({bootstrap})=>`new assets ${bootstrap.build_id}`,cache:{load:async()=>old,commitBatch:async()=>{}},
  })
  assert.equal(publisher.snapshot().size,0)
  await publisher.refresh()
  assert.equal(publisher.snapshot().get('/rankings/kichu').html,'new assets build2')
  assert.equal(publisher.snapshot().get('/rankings/kichu').bootstrap.confirmed_at['kichu-rank'],1000)
})

test('restart serves already committed same-build documents without any disk writes',async()=>{
  const h=harness();await h.publisher.refresh();const saved=h.publisher.snapshot()
  let writes=0
  const publisher=createPublisher({buildId:'build1',fetchSections:async()=>{throw Error('offline')},
    renderPage:async()=>{throw Error('must not rerender')},cache:{load:async()=>saved,commitBatch:async()=>{writes++;throw Error('ENOSPC')}},
  })
  await publisher.refresh()
  assert.deepEqual(publisher.snapshot(),saved)
  assert.equal(writes,0)
})

test('new-build reconstruction retries when the first durable commit fails',async()=>{
  const h=harness();await h.publisher.refresh();const saved=h.publisher.snapshot()
  let fail=true
  const publisher=createPublisher({buildId:'build2',fetchSections:async()=>{throw Error('offline')},
    renderPage:async()=>'<html>new build</html>',cache:{load:async()=>saved,commitBatch:async()=>{if(fail)throw Error('ENOSPC')}},
  })
  await publisher.refresh();assert.equal(publisher.snapshot().size,0)
  fail=false;await publisher.refresh()
  assert.equal(publisher.snapshot().size,2)
})

test('review publication never commits only one of the paired meme boards',async()=>{
  const batches=[]
  const publisher=createPublisher({buildId:'build1',clock:()=>1000,
    fetchSections:async()=>({schema_version:1,sections:{
      memes:{...section('review-hot','hot_memes'),publication_id:'one'},
      'meme-materials':{...section('review-material','meme_materials'),publication_id:'one'},
    }}),
    renderPage:async({route})=>{if(route.tabId==='meme-materials')throw Error('render failure');return route.path},
    cache:{load:async()=>new Map(),commitBatch:async batch=>batches.push(batch)},
  })
  const result=await publisher.refresh()
  assert.equal(batches.length,0)
  assert.deepEqual(result.validatedTabs,[])
})
