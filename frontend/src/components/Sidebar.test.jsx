import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { Flame, Layers, TrendingUp, Trophy, Users, Zap } from 'lucide-react'
import Sidebar from './Sidebar'

const groups = [
  { id: 'home', label: '仪表盘', icon: TrendingUp, tabs: [{ id: 'dashboard', label: '总览', icon: TrendingUp }] },
  { id: 'trends', label: '内容趋势', icon: Flame, tabs: [
    { id: 'kichu-rank', label: '鬼畜榜', icon: Trophy },
    { id: 'memes', label: '热梗', icon: Flame },
    { id: 'videos', label: '潜力视频', icon: Zap },
  ] },
  { id: 'assets', label: '创作资源', icon: Layers, tabs: [{ id: 'meme-materials', label: '梗素材库', icon: Layers }] },
  { id: 'insight', label: '互动洞察', icon: Users, tabs: [{ id: 'up-trends', label: 'UP 主动态', icon: Users }] },
]

function Harness(props) {
  const [activeTab, setActiveTab] = useState('dashboard')
  return <div className="app-shell">
    <Sidebar tabGroups={groups} activeTab={activeTab} onTabChange={setActiveTab} theme="light" {...props} />
    <main><h1>{activeTab}</h1><button>页面操作</button></main>
  </div>
}

afterEach(() => { document.body.style.overflow = ''; vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('keeps one highlight in scroll coordinates and targets a closed group heading', async () => {
  const user = userEvent.setup()
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200)
  render(<Harness />)
  const nav = screen.getByRole('navigation', { name: '主导航' })
  const link = within(nav).getByRole('link', { name: '热梗' })
  const heading = within(nav).getByRole('button', { name: '内容趋势' })
  nav.scrollTop = 40
  nav.getBoundingClientRect = () => ({ top: 100, left: 16 })
  link.getBoundingClientRect = () => ({ top: 235, left: 40, height: 36 })
  heading.getBoundingClientRect = () => ({ top: 144, left: 28, height: 40 })
  await user.click(link)
  expect(nav.style.getPropertyValue('--selection-y')).toBe('175px')
  expect(nav.style.getPropertyValue('--selection-x')).toBe('24px')
  await user.click(heading)
  expect(nav.style.getPropertyValue('--selection-y')).toBe('84px')
  expect(nav.style.getPropertyValue('--selection-height')).toBe('40px')
  await user.click(heading)
  expect(nav.style.getPropertyValue('--selection-y')).toBe('175px')
})

it('closes the mobile drawer and releases the page when its brand returns home',async()=>{
  const user=userEvent.setup()
  render(<Harness />)
  await user.click(within(screen.getByRole('navigation',{name:'快捷导航'})).getByRole('link',{name:'潜力视频'}))
  await user.click(screen.getByRole('button',{name:'打开导航菜单'}))
  const drawer=screen.getByRole('dialog',{name:'站点导航'})
  await user.click(within(drawer).getByRole('link',{name:'品牌标志'}))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('heading',{name:'dashboard'})).toBeVisible()
  expect(document.querySelector('.app-shell')).not.toHaveAttribute('inert')
  expect(document.body.style.overflow).toBe('')
})

it('exposes the brand before opening navigation and lets the brand return home', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  const header = within(screen.getByRole('banner'))
  expect(header.getByText('GuichuHub')).toBeVisible()
  await user.click(within(screen.getByRole('navigation', { name: '快捷导航' })).getByRole('link', { name: '潜力视频' }))
  expect(screen.getByRole('heading', { name: 'videos' })).toBeVisible()
  await user.click(header.getByRole('link', { name: 'GuichuHub 首页' }))
  expect(screen.getByRole('heading', { name: 'dashboard' })).toBeVisible()
})

it('closes the drawer after choosing a destination and marks the selected page', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  const menu = screen.getByRole('button', { name: '打开导航菜单' })
  await user.click(menu)
  const drawer = screen.getByRole('dialog', { name: '站点导航' })
  await user.click(within(drawer).getByRole('link', { name: '热梗', exact: true }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'memes' })).toBeVisible()
  expect(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('link', { name: '热梗', exact: true })).toHaveAttribute('aria-current', 'page')
  expect(menu).toHaveFocus()
})

it('locks the background, traps focus, and restores focus and scrolling on Escape', async () => {
  const user = userEvent.setup()
  document.body.style.overflow = 'auto'
  render(<Harness />)
  const menu = screen.getByRole('button', { name: '打开导航菜单' })
  await user.click(menu)
  const drawer = screen.getByRole('dialog', { name: '站点导航' })
  const close = within(drawer).getByRole('button', { name: '关闭导航菜单' })
  expect(close).toHaveFocus()
  expect(document.body.style.overflow).toBe('hidden')
  expect(document.querySelector('.app-shell')).toHaveAttribute('inert')
  const brand = within(drawer).getByRole('link', { name: '品牌标志' })
  brand.focus() // Focus the first link without activating its home navigation.
  await user.tab({ shift: true })
  expect(within(drawer).getByRole('button', { name: '我的收藏' })).toHaveFocus()
  await user.tab()
  expect(brand).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(document.querySelector('.app-shell')).not.toHaveAttribute('inert')
  expect(document.body.style.overflow).toBe('auto')
  expect(menu).toHaveFocus()
})

it('removes login from the desktop and mobile drawer while keeping backdrop dismissal', async () => {
  const user = userEvent.setup()
  const onOpenLogin = vi.fn()
  render(<Harness onOpenLogin={onOpenLogin} />)
  expect(screen.queryByRole('button', { name: 'B 站账号登录' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '打开导航菜单' }))
  expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'B 站账号登录' })).not.toBeInTheDocument()
  expect(within(screen.getByRole('dialog')).getByText('B站登录已下线')).toBeVisible()
  expect(onOpenLogin).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: '关闭导航遮罩', hidden: true }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('keeps guests and former members out of developer navigation', () => {
  const devTab = { id: 'dev', label: '开发者后台' }
  const { rerender } = render(<Harness devTab={devTab} />)
  expect(screen.queryByRole('button', { name: '刷新数据' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '开发者后台' })).not.toBeInTheDocument()
  rerender(<Harness devTab={devTab} biliUser={{ name: '旧会话用户' }} />)
  expect(screen.queryByRole('button', { name: '开发者后台' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'B 站账号登录' })).not.toBeInTheDocument()
})

it('keeps write-token administrator navigation available without a Bilibili identity', async () => {
  const user = userEvent.setup()
  const onRefresh = vi.fn()
  render(<Harness isAdmin onRefresh={onRefresh} devTab={{ id: 'dev', label: '开发者后台' }} />)
  await user.click(screen.getByRole('button', { name: '刷新数据' }))
  expect(onRefresh).toHaveBeenCalledOnce()
  await user.click(screen.getByRole('button', { name: '开发者后台' }))
  expect(screen.getByRole('heading', { name: 'dev' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: '打开导航菜单' }))
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: '开发者后台' })).toBeVisible()
})

it('preserves the hidden administrator shortcut on the header brand', async () => {
  const user = userEvent.setup()
  const onAdminLogin = vi.fn()
  render(<Harness onAdminLogin={onAdminLogin} />)
  const brand = screen.getByRole('link', { name: 'GuichuHub 首页' })
  for (let i = 0; i < 4; i++) await user.click(brand)
  expect(onAdminLogin).not.toHaveBeenCalled()
  await user.click(brand)
  expect(onAdminLogin).toHaveBeenCalledOnce()
  await user.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('link', { name: '热梗', exact: true }))
  const sidebarBrand = within(screen.getByRole('complementary', { name: '桌面侧边栏' })).getByRole('link', { name: '品牌标志' })
  for (let i = 0; i < 5; i++) await user.click(sidebarBrand)
  expect(onAdminLogin).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('heading', { name: 'dashboard' })).toBeVisible()
})

it('restores focus to the island brand when resizing and the selected desktop group is hidden', async () => {
  const user = userEvent.setup()
  const desktop = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }
  vi.stubGlobal('matchMedia', () => desktop)
  render(<Harness />)
  const navigation = within(screen.getByRole('navigation', { name: '主导航' }))
  await user.click(navigation.getByRole('link', { name: '热梗', exact: true }))
  await user.click(navigation.getByRole('button', { name: '内容趋势' }))
  await user.click(screen.getByRole('button', { name: '打开导航菜单' }))
  desktop.matches = true
  const onResize = desktop.addEventListener.mock.calls[0][1]
  const { act } = await import('@testing-library/react')
  act(() => onResize(desktop))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(within(screen.getByRole('complementary', { name: '桌面侧边栏' })).getByRole('link', { name: '品牌标志' })).toHaveFocus()
})

it('keeps just the three requested shortcuts available after navigating', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  const navigation = within(screen.getByRole('navigation', { name: '快捷导航' }))
  expect(navigation.getAllByRole('link').map(link => link.textContent.trim())).toEqual(['鬼畜榜', '潜力视频', 'UP 主动态'])
  await user.click(navigation.getByRole('link', { name: 'UP 主动态' }))
  expect(screen.getByRole('heading', { name: 'up-trends' })).toBeVisible()
  expect(navigation.getByRole('link', { name: 'UP 主动态' })).toHaveAttribute('aria-current', 'page')
  await user.click(navigation.getByRole('link', { name: '鬼畜榜' }))
  expect(screen.getByRole('heading', { name: 'kichu-rank' })).toBeVisible()
})

it('preserves the original compact group shortcuts and restores the full menu on expansion', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  const collapse = screen.getByRole('button', { name: '收起侧边栏' })
  const navigation = within(screen.getByRole('navigation', { name: '主导航' }))
  await user.click(navigation.getByRole('link', { name: '潜力视频', exact: true }))
  expect(collapse).toHaveAttribute('aria-expanded', 'true')
  await user.click(collapse)
  expect(screen.getByRole('button', { name: '展开侧边栏' })).toHaveAttribute('aria-expanded', 'false')
  expect(navigation.queryByRole('link', { name: '热梗', exact: true })).not.toBeInTheDocument()
  await user.click(navigation.getByRole('link', { name: '潜力视频', exact: true }))
  expect(screen.getByRole('heading', { name: 'videos' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: '展开侧边栏' }))
  expect(screen.getByRole('button', { name: '收起侧边栏' })).toHaveAttribute('aria-expanded', 'true')
  expect(navigation.getByRole('link', { name: '热梗', exact: true })).toBeVisible()
})

it('uses full navigation in the narrow-screen drawer even after collapsing the desktop island', async () => {
  const user = userEvent.setup()
  render(<Harness />)
  await user.click(screen.getByRole('button', { name: '收起侧边栏' }))
  await user.click(screen.getByRole('button', { name: '打开导航菜单' }))
  const drawer = within(screen.getByRole('dialog', { name: '站点导航' }))
  expect(drawer.getByRole('heading', { name: '内容趋势' })).toBeVisible()
  expect(drawer.queryByRole('button', { name: '内容趋势' })).not.toBeInTheDocument()
  await user.click(drawer.getByRole('link', { name: '潜力视频' }))
  expect(screen.getByRole('heading', { name: 'videos' })).toBeVisible()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '展开侧边栏' })).toHaveAttribute('aria-expanded', 'false')
})

it('presents flat drawer groups with working theme, favorites and account controls', async () => {
  const user = userEvent.setup()
  const onToggleTheme = vi.fn(), onToggleFavorites = vi.fn()
  render(<Harness onToggleTheme={onToggleTheme} onToggleFavorites={onToggleFavorites} />)
  await user.click(screen.getByRole('button', { name: '打开导航菜单' }))
  const drawer = within(screen.getByRole('dialog', { name: '站点导航' }))
  expect(drawer.getByRole('heading', { name: '内容趋势' })).toBeVisible()
  expect(drawer.getByRole('heading', { name: '创作资源' })).toBeVisible()
  expect(drawer.queryByText('个人技术小站 · 鬼畜看板')).not.toBeInTheDocument()
  await user.click(drawer.getByRole('button', { name: '切换到夜间模式' }))
  expect(onToggleTheme).toHaveBeenCalledOnce()
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  await user.click(drawer.getByRole('button', { name: '我的收藏' }))
  expect(onToggleFavorites).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
