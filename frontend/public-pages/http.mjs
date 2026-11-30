import {resolvePublicPath} from '../src/routing/publicRoutes.js'

export function createPublicPageHandler({publisher,buildId}) {
  return async (request,response)=>{
    const send=(status,body='',headers={})=>{
      response.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache',...headers})
      response.end(request.method==='HEAD'?'':body)
    }
    if(!['GET','HEAD'].includes(request.method))return send(405,'Method not allowed',{Allow:'GET, HEAD'})
    // Parse origin-form without URL normalization hiding encoded/duplicate paths.
    const raw=request.url || '/'
    const index=raw.indexOf('?'),path=index<0?raw:raw.slice(0,index),query=index<0?'':raw.slice(index)
    if(path==='/health/live')return send(200,'ok',{'Content-Type':'text/plain; charset=utf-8'})
    if(path==='/__public-pages/build')return send(200,buildId,{'Content-Type':'text/plain; charset=utf-8'})
    const resolved=resolvePublicPath(path)
    if(resolved.kind==='redirect')return send(308,'',{Location:resolved.location+query})
    if(resolved.kind!=='page')return send(404,'<h1>页面不存在</h1>',{'X-Robots-Tag':'noindex'})
    if(request.headers['x-public-pages-build'] && request.headers['x-public-pages-build']!==buildId)
      return send(503,'<h1>页面版本正在切换，请稍后重试</h1>',{'Retry-After':'60','X-Robots-Tag':'noindex'})
    if(['/', '/memes', '/meme-materials'].includes(path)) {
      try {
        const result=await publisher.refresh({afterCurrent:true})
        const required=path==='/'?['memes','meme-materials']:[resolved.route.tabId]
        if(!required.every(tab=>result.validatedTabs?.includes(tab)))throw Error('Rules refresh unavailable')
      } catch {
        return send(503,'<h1>公开数据暂不可用</h1>',{'Retry-After':'15','X-Robots-Tag':'noindex'})
      }
    }
    const page=publisher.snapshot().get(resolved.route.path)
    if (resolved.route.tabId === 'topics' && path !== resolved.route.path && page &&
        !page.bootstrap?.sections?.topics?.data?.topics?.some(topic => topic.id === path.split('/').pop()))
      return send(404,'<h1>专题不存在</h1>',{'X-Robots-Tag':'noindex'})
    if(!page)return send(503,'<h1>公开数据暂不可用</h1>',{'Retry-After':'60','X-Robots-Tag':'noindex'})
    if(['/', '/memes', '/meme-materials'].includes(path) &&
       Object.values(page.bootstrap?.sections || {}).some(section=>section.expires_at!=null && Date.now()>=section.expires_at*1000))
      return send(503,'<h1>榜单正在更新，请稍后重试</h1>',{'Retry-After':'1','X-Robots-Tag':'noindex'})
    const conditions=(request.headers['if-none-match'] || '').split(',').map(v=>v.trim().replace(/^W\//,''))
    if(conditions.includes('*') || conditions.includes(page.etag))return send(304,'',{ETag:page.etag})
    return send(200,page.html,{ETag:page.etag})
  }
}
