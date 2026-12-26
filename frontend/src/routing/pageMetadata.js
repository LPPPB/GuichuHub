import { SITE_ORIGIN } from './publicRoutes'

export function publicPageMetadata(route) {
  const title=route.tabId==='dashboard' ? route.title : `${route.title} · GuichuHub`
  const canonical=SITE_ORIGIN+(route.canonicalPath || route.path)
  return {title,canonical,metas:[
    ['name','description',route.description],
    ['name','robots',`${route.noindex ? 'noindex' : 'index'}, follow`],
    ['property','og:title',title],
    ['property','og:description',route.description],
    ['property','og:url',canonical],
    ['property','og:site_name','GuichuHub'],
    ['property','og:type','website'],
    ['name','twitter:card','summary'],
    ['name','twitter:title',title],
    ['name','twitter:description',route.description],
  ]}
}

export function updatePublicMetadata(document,route) {
  const {title,canonical,metas}=publicPageMetadata(route)
  document.title=title
  let link=document.querySelector('link[rel="canonical"]')
  if(!link){link=document.createElement('link');link.rel='canonical';document.head.append(link)}
  link.href=canonical
  for(const [attribute,key,value] of metas) {
    let meta=document.querySelector(`meta[${attribute}="${key}"]`)
    if(!meta){meta=document.createElement('meta');meta.setAttribute(attribute,key);document.head.append(meta)}
    meta.content=value
  }
}
