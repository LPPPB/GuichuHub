// <!-- Lucian UX/UI Prompt #417 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#417 -->
import {ChevronLeft, Activity, ArrowLeft, LineChart, ClipboardCheck, FlaskConical, KeyRound, Layers, LayoutDashboard, Menu, Moon, ShieldCheck, Sun, Tags} from 'lucide-react'
import ContentHeading from './ContentHeading'
import {lazy, Suspense, useLayoutEffect, useRef, useEffect, useState} from 'react'
import {api} from '../utils/api'
import {resolvePublicPath} from '../routing/publicRoutes'
const AdminOverview = lazy(() => import('./AdminOverview'))
const MemeReviewCenter = lazy(() => import('./MemeReviewCenter'))
const MemeTrial = lazy(() => import('./MemeTrial'))
const ModelSettings = lazy(() => import('./ModelSettings'))
const BacktestPanel = lazy(() => import('./PotentialQuality'))
const DataHealth = lazy(() => import('./DataHealth'))
const DemoCenter = lazy(() => import('./DemoCenter'))
const AdminAccountsPanel = lazy(() => import('./AdminAccountsPanel'))
const ObservationAdmin = lazy(() => import('./ObservationAdmin'))

const TopicAdmin = lazy(() => import('./TopicAdmin'))

const pages = [
  ['内容运营', 'topics', '专题榜管理', TopicAdmin],
  ['内容运营', 'memes', '梗库审核', MemeReviewCenter],
  ['内容运营', 'creators', 'UP 主观测', ObservationAdmin],
  ['数据与策略', 'rules', '词汇管理', MemeReviewCenter],
  ['数据与策略', 'backtest', '回测面板', BacktestPanel],
  ['数据与策略', 'health', '数据体检', DataHealth],
  ['功能测试', 'meme-trial', '新版热梗试排', MemeTrial],
  ['系统管理', 'ai', 'AI 模型设置', ModelSettings],
  ['系统管理', 'administrators', '管理员管理', AdminAccountsPanel],
  ['系统管理', 'demo', '示例演示', DemoCenter],
]

const navIcons = {
  '': LayoutDashboard, topics: Layers, memes: ClipboardCheck, creators: Activity,
  rules: Tags, backtest: LineChart, health: Activity,
  'meme-trial': FlaskConical, ai: KeyRound, administrators: ShieldCheck, demo: FlaskConical,
}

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
  const [rail, setRail] = useState(false)
  const navigation = useRef(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [path,setPath]=useState(location.pathname+location.search)
  const [models,setModels] = useState(null)
  const [theme, setTheme] = useState(() => localStorage.getItem('kb-theme') ||
    (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
  const slug = path.split('?')[0].replace(/^\/admin\/?/, '').replace(/\/$/, '')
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
    const onPop = () => setPath(location.pathname+location.search)
    window.addEventListener('popstate', onPop)
    return () => { active = false; window.removeEventListener('popstate', onPop) }
  }, [])
  useEffect(() => { document.title = title + ' · GuichuHub 管理控制台' }, [title])
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('kb-theme', theme)
  }, [theme])

  useLayoutEffect(() => {
    const nav = navigation.current
    const active = nav?.querySelector('[aria-current="page"]')
    if (!active) return
    const slide = () => nav.style.setProperty('--py', active.offsetTop + 'px')
    slide()
    if (!window.ResizeObserver) return
    const observer = new ResizeObserver(slide)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [access, slug, menuOpen])

  function focusLink(event) {
    const step = {ArrowDown: 1, ArrowUp: -1}[event.key]
    if (!step) return
    const links = [...event.currentTarget.querySelectorAll('a')]
    const next = links[links.indexOf(event.target) + step]
    if (next) {
      event.preventDefault()
      next.focus()
    }
  }

  async function login() {
    setAccess('checking')
    const result = await api.adminLogin()
    const identity = result.success && await api.getAuthMe()
    setAccess(identity?.data?.admin ? 'admin' : 'guest')
    setMessage(identity?.data?.admin ? '' : result.message || '请重新验证管理员身份')
  }
  function go(id,query='') {
    const next = (id ? '/admin/' + id : '/admin') + query
    if (next !== location.pathname+location.search) history.pushState({}, '', next)
    setPath(next)
    setMenuOpen(false)
  }
  function link(id, label) {
    const Icon = navIcons[id]
    return <a className="admin-nav-link u417-it" title={label} key={id} href={id ? '/admin/' + id : '/admin'} aria-current={slug === id ? 'page' : undefined}
      onClick={event => {
        if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) {
          event.preventDefault()
          go(id)
        }
      }}>{Icon && <Icon aria-hidden="true" size={18} />}<span className="u417-lb">{label}</span></a>
  }
  const brand = <span className="admin-brand"><img src="/favicon.svg" alt="" width="32" height="32" />
    <span className="u417-lb"><strong>GuichuHub</strong><small>管理控制台</small></span></span>
  if (access !== 'admin') return <main className="admin-gate">
    {brand}<ContentHeading title="管理控制台" />
    {access === 'checking' ? <p role="status">正在确认管理员身份…</p> : <>
      <p>{message || '请验证管理员身份以进入控制台。'}</p>
      <button type="button" className="admin-primary" onClick={login}>验证管理员身份</button>
    </>}
    <a className="admin-nav-link" href={returnPath()}><ArrowLeft size={18} aria-hidden="true" />返回主站</a>
  </main>
  const reviewActive = ['memes','rules'].includes(slug)
  const ThemeIcon = theme === 'dark' ? Sun : Moon
  return <div className={rail ? 'admin-layout u417 is-rail' : 'admin-layout u417'}>
    <aside id="admin-sidebar" className="admin-sidebar ux u417-sb">
    <button className="u417-tg" type="button" aria-controls="admin-sidebar" aria-expanded={!rail}
      aria-label={rail ? '展开侧栏' : '收起侧栏'} onClick={() => setRail(value => !value)}>
      <ChevronLeft aria-hidden="true" />
    </button>
    <div className="admin-sidebar-top">{brand}<button type="button" className="admin-menu-toggle"
      aria-expanded={menuOpen} aria-controls="admin-navigation" onClick={() => setMenuOpen(value => !value)}>
      <Menu size={20} aria-hidden="true" />菜单</button></div>
    <nav ref={navigation} onKeyDown={focusLink} id="admin-navigation" className={menuOpen ? 'admin-navigation is-open' : 'admin-navigation'} aria-label="管理导航">
      {(page || !slug) && <span aria-hidden="true" className="u417-pl" />}
      {link('', '控制台概览')}
      {Array.from(new Set(pages.map(([group]) => group))).map(group => <section key={group}>
        <h2 className="u417-lb">{group}</h2>{pages.filter(([g]) => g === group).map(([, id, label]) => link(id, label))}
      </section>)}
    </nav>
    <div className="admin-sidebar-actions">
      <button type="button" className="admin-nav-link u417-it" title="切换主题" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
        <ThemeIcon size={18} aria-hidden="true" /><span className="u417-lb">切换主题</span></button>
      <a className="admin-nav-link u417-it" title="返回主站" href={returnPath()}><ArrowLeft size={18} aria-hidden="true" /><span className="u417-lb">返回主站</span></a>
    </div></aside>
    <main className="admin-main"><div className="admin-breadcrumb">
      <a href="/admin" onClick={event => {
        if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) {
          event.preventDefault(); go('')
        }
      }}>管理控制台</a><span aria-hidden="true">/</span><span>{page?.[0] || title}</span>
    </div>
      <ContentHeading title={title} />
      {(reviewActive || visited.some(id=>['memes','rules'].includes(id))) &&
        <div hidden={!reviewActive}>
          <Suspense fallback={<p role="status">加载审核工作区…</p>}>
            <MemeReviewCenter route={reviewActive?path:null} navigate={go} models={models}
              onModels={setModels} onSettings={()=>go('ai')} />
          </Suspense>
        </div>}
      {pages.filter(([,id])=>!['memes','rules'].includes(id)).filter(([, id]) => id === slug || (!['ai','meme-trial'].includes(id) && visited.includes(id))).map(([, id, , Panel]) =>
        <div key={id} hidden={slug !== id}>
          <Suspense fallback={<p role="status">模块加载中…</p>}>
            <Panel models={models} onModels={setModels} onSettings={()=>go('ai')}
              onAssistant={()=>go('memes','?assistant=1')} onOpenReview={()=>go('rules','?view=seeds')} />
          </Suspense>
        </div>)}
      {!page && <Suspense fallback={<p role="status">模块加载中…</p>}>
        {slug ? link('', '返回控制台概览') : <AdminOverview />}
      </Suspense>}
    </main></div>
}
