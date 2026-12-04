import {lazy, Suspense, useEffect, useState} from 'react'
import {api} from '../utils/api'
import {resolvePublicPath} from '../routing/publicRoutes'
const MemeReviewCenter = lazy(() => import('./MemeReviewCenter'))
const MemeConfig = lazy(() => import('./DevPanel'))
const BacktestPanel = lazy(() => import('./BacktestPanel'))
const DataHealth = lazy(() => import('./DataHealth'))
const DemoCenter = lazy(() => import('./DemoCenter'))
const AdminAccountsPanel = lazy(() => import('./AdminAccountsPanel'))
const ObservationAdmin = lazy(() => import('./ObservationAdmin'))

const TopicAdmin = lazy(() => import('./TopicAdmin'))

const pages = [
  ['内容运营', 'topics', '专题榜管理', TopicAdmin],
  ['内容运营', 'memes', '梗库审核', MemeReviewCenter],
  ['内容运营', 'creators', 'UP 主观测', ObservationAdmin],
  ['数据与策略', 'rules', '词汇规则', MemeConfig],
  ['数据与策略', 'backtest', '回测面板', BacktestPanel],
  ['数据与策略', 'health', '数据体检', DataHealth],
  ['系统管理', 'administrators', '管理员管理', AdminAccountsPanel],
  ['系统管理', 'demo', '示例演示', DemoCenter],
]

function returnPath() {
  try {
    const url = new URL(sessionStorage.getItem('kb-admin-return') || '/', location.origin)
    if (url.origin === location.origin && resolvePublicPath(url.pathname).kind === 'page') {
      return url.pathname + url.search + url.hash
    }
  } catch {}
  return '/'
}

export default function DevConsole() {
  const [access, setAccess] = useState('checking')
  const [message, setMessage] = useState('')
  const [path, setPath] = useState(location.pathname)
  const [reviewTab, setReviewTab] = useState('today')
  const [theme, setTheme] = useState(() => localStorage.getItem('kb-theme') ||
    (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
  const slug = path.replace(/^\/admin\/?/, '').replace(/\/$/, '')
  const page = pages.find(([, id]) => id === slug)
  const [visited, setVisited] = useState([])
  useEffect(() => {
    if (page) setVisited(previous => previous.includes(slug) ? previous : [...previous, slug])
  }, [page, slug])
  const title = page?.[2] || (slug ? '页面不存在' : '控制台概览')
  useEffect(() => {
    let active = true
    api.getAuthMe().then(res => {
      if (!active) return
      setAccess(res.success && res.data?.admin ? 'admin' : 'guest')
      if (!res.success) setMessage(res.message || '身份验证暂不可用')
    })
    const onPop = () => setPath(location.pathname)
    window.addEventListener('popstate', onPop)
    return () => { active = false; window.removeEventListener('popstate', onPop) }
  }, [])
  useEffect(() => { document.title = title + ' · GuichuHub 管理控制台' }, [title])
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('kb-theme', theme)
  }, [theme])

  async function login() {
    setAccess('checking')
    const result = await api.adminLogin()
    const identity = result.success && await api.getAuthMe()
    setAccess(identity?.data?.admin ? 'admin' : 'guest')
    setMessage(identity?.data?.admin ? '' : result.message || '请重新验证管理员身份')
  }
  function go(id) {
    const next = id ? '/admin/' + id : '/admin'
    if (next !== location.pathname) history.pushState({}, '', next)
    setPath(next)
  }
  function link(id, label) {
    return <a key={id} href={id ? '/admin/' + id : '/admin'} aria-current={slug === id ? 'page' : undefined}
      onClick={event => {
        if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) {
          event.preventDefault()
          if (id === 'memes') setReviewTab('today')
          go(id)
        }
      }}>{label}</a>
  }
  if (access !== 'admin') return <main className="admin-gate"><h1>管理控制台</h1>
    {access === 'checking' ? <p>正在确认管理员身份…</p> : <>
      <p>{message || '请验证管理员身份以进入控制台。'}</p><button onClick={login}>验证管理员身份</button>
    </>}<a href={returnPath()}>返回主站</a></main>
  return <div className="admin-layout"><aside><strong>GuichuHub 管理控制台</strong>
    <nav aria-label="管理导航">{link('', '控制台概览')}
      {Array.from(new Set(pages.map(([group]) => group))).map(group => <section key={group}>
        <h2>{group}</h2>{pages.filter(([g]) => g === group).map(([, id, label]) => link(id, label))}
      </section>)}</nav><button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>切换主题</button>
    <a href={returnPath()}>返回主站</a></aside>
    <main><header>管理控制台 / {page && page[0] + ' / '}{title}</header>
      <h1>{title}</h1><Suspense fallback={<p>模块加载中…</p>}>
      {pages.filter(([, id]) => id === slug || visited.includes(id)).map(([, id, , Panel]) =>
        <div key={id} hidden={slug !== id}><Panel initialTab={reviewTab} onRules={() => go('rules')}
          onOpenReview={() => { setReviewTab('seeds'); go('memes') }} /></div>)}
      {!page && (slug ? link('', '返回控制台概览') : <div className="admin-shortcuts">{pages.map(([, id, label]) => link(id,label))}</div>)}
      </Suspense></main></div>
}
