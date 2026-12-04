import { useCallback, useEffect, useState, useRef } from 'react'
import { resolvePublicPath, routeForTab } from './publicRoutes'
import { updatePublicMetadata } from './pageMetadata'

function currentTab() {
  if (typeof window === 'undefined') return 'dashboard'
  const result = resolvePublicPath(window.location.pathname)
  return result.route?.tabId || (result.kind === 'redirect' ? resolvePublicPath(result.location).route.tabId : 'not-found')
}
export function usePublicNavigation(initialTab, isAvailable=()=>true) {
  const availability = useRef(isAvailable)
  availability.current = isAvailable
  const [activeTab, setActiveTab] = useState(() => initialTab || currentTab())
  const navigate = useCallback(tabId => {
    const route = routeForTab(tabId)
    if (tabId === 'dev') {
      sessionStorage.setItem('kb-admin-return', location.pathname + location.search + location.hash)
      window.location.assign('/admin')
      return
    }
    if (!route) return
    if (route && !availability.current(tabId)) { window.location.assign(route.path); return }
    if (route && (window.location.pathname !== route.path || window.location.search)) window.history.pushState({}, '', route.path)
    if (route?.tabId === 'topics') window.dispatchEvent(new Event('popstate'))
    setActiveTab(tabId)
  }, [])
  useEffect(() => {
    const route = routeForTab(activeTab)
    if (!route) return
    updatePublicMetadata(document,route)
  }, [activeTab])
  useEffect(() => {
    const result = resolvePublicPath(window.location.pathname)
    if (result.kind === 'redirect') window.history.replaceState({}, '', result.location + window.location.search)
    const onPop = () => {
      const tab = currentTab()
      if (routeForTab(tab) && !availability.current(tab)) { window.location.reload(); return }
      setActiveTab(tab)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  return {activeTab, navigate}
}
