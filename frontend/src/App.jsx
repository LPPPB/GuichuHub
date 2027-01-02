import { PageSkeleton, BurstSkeleton, TopicSkeleton, TreasureSkeleton } from './components/LoadingSkeleton'
import RankingSource from './components/RankingSource'
import MemeBoard from './components/MemeBoard'
import { useState, useEffect, useRef, lazy, Suspense, startTransition } from 'react'
import { usePublicNavigation } from './routing/usePublicNavigation'
import PublicLink, { PublicNavigationAvailability } from './routing/PublicLink'
import PublicSnapshotTime from './publicPages/PublicSnapshotTime'
import { api, verifyAdminSilent } from './utils/api'
import Sidebar from './components/Sidebar'

import TopicRanking, { TopicArt, useTopics } from './components/TopicRanking'
import MemeCard from './components/MemeCard'
import SongCard from './components/SongCard'
import VideoCard from './components/VideoCard'
import InteractionQualityCard from './components/InteractionQualityCard'
import DashboardRanking from './components/DashboardRanking'
import DashboardOverview from './components/DashboardOverview'
import ContentHeading, { RankingHeadingIcon, DiscoveryHeadingIcon, TagHeadingIcon } from './components/ContentHeading'
import DanmakuCloud from './components/DanmakuCloud'
import CommentList from './components/CommentList'
import FavoritesPanel from './components/FavoritesPanel'
import BackToTop from './components/BackToTop'
import MiniPlayer from './components/MiniPlayer'
import './components/FloatingActions.css'
import OnlineBreakerChart from './components/OnlineBreakerChart'
import SiteFooter from './components/SiteFooter'
import { Flame, Music, Video, MessageCircle, Star, TrendingUp, Trophy, Zap, Sparkles, Users, Search, Code2, LayoutDashboard, LineChart, Layers, ScanSearch, ChevronRight, AlertTriangle } from 'lucide-react'

const UpTrends = lazy(() => import('./components/UpTrends'))
const BurstingVideos = lazy(() => import('./components/BurstingVideos'))

const EMPTY_DATA = {
  kichu_rank: [], hot_memes: [], hot_songs: [], hot_videos: [],
  material_candidates: [], meme_materials: [], danmaku_words: [],
  comments_gold: [], last_updated: null,
}
const PUBLIC_FIELDS = {'kichu-rank':'kichu_rank',memes:'hot_memes',videos:'hot_videos',songs:'hot_songs',
  'meme-materials':'meme_materials',materials:'material_candidates',danmaku:'danmaku_words'}

export default function App({initialTab, initialData, initialAux, renderYear} = {}) {
  const availableTabs = useRef(new Set(initialData
    ? [initialTab, ...Object.entries(PUBLIC_FIELDS).filter(([,field])=>Array.isArray(initialData[field])).map(([tab])=>tab),
       ...(initialAux?.sections?.['up-trends'] ? ['up-trends'] : [])]
    : ['dashboard','up-trends',...Object.keys(PUBLIC_FIELDS)]))
  const isPublicTabAvailable = tab => tab === 'topics' || availableTabs.current.has(tab)
  const {activeTab: routeTab, navigate: setActiveTab} = usePublicNavigation(initialTab, isPublicTabAvailable)
  const activeTab = routeTab === 'meme-materials' ? 'memes' : routeTab
  const [data, setData] = useState(() => ({...EMPTY_DATA, ...initialData}))
  const topicList = useTopics(initialData?.topics, activeTab === 'dashboard' || activeTab === 'topics')
  const [interactionQuality, setInteractionQuality] = useState(null)
  const [tagHeat, setTagHeat] = useState([])
  const [risingWords, setRisingWords] = useState([])
  const [risingMeta, setRisingMeta] = useState(null)
  const maxHeat = Math.max(...(data.hot_memes || []).map((m) => Number(m.heat) || 0), 1)
  const [loadState, setLoadState] = useState(initialData ? 'ready' : 'pending')
  const ready = loadState === 'ready'
  const hasPublicData = useRef(Boolean(initialData))
  const [preferencesReady, setPreferencesReady] = useState(!initialData)
  const [favorites, setFavorites] = useState([])
  const [showFavorites, setShowFavorites] = useState(false)
  // 顶部轻提示（如「需要管理员权限」）；3 秒自动消失
  const [notice, setNotice] = useState('')
  const noticeTimerRef = useRef(null)
  // 当前B站身份（扫码登录的账号；由 /auth/me 三态判定返回，访客未登录 = null）
  const [biliUser, setBiliUser] = useState(null)
  // 管理员身份（三态：写口令超管 / B站账号在管理员名单 / 访客）；访客 = false
  const [isAdmin, setIsAdmin] = useState(false)
  const [crawling, setCrawling] = useState(false)
  const crawlingRef = useRef(false)
  const dashboardRevisionRef = useRef(null)
  const dashboardRequestRef = useRef(0)
  const rulesReloadPendingRef = useRef(false)
  const [breakerTrend, setBreakerTrend] = useState([])
  const [breakerThreshold, setBreakerThreshold] = useState(3)
  const [isLive, setIsLive] = useState(false)
  const [liveExpired, setLiveExpired] = useState(false)
  const liveExpiryTimer = useRef(null)
  const [theme, setTheme] = useState(() => {
    if (initialData || typeof window === 'undefined') return 'dark'
    const saved = localStorage.getItem('kb-theme')
    if (saved === 'light' || saved === 'dark') return saved
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  })

  const favKeyOf = (type, item) => {
    if (type === 'video') return `video:${item.bvid}`
    if (type === 'song')  return `song:${item.bvid}`
    if (type === 'meme' || type === 'meme_material') {
      const rows = [...(data.hot_memes || []), ...(data.meme_materials || [])]
      const name = item.keyword || item.name
      const current = rows.find(r => r.keyword === name || r.name === name || r.aliases?.includes(name))
      const id = item.meme_id || current?.meme_id || name
      return `${type}:${data.meme_publication?.redirects?.[id] || id}`
    }
    return `${type}:${item.id || JSON.stringify(item)}`
  }
  const favSet = new Set(favorites.map(f => favKeyOf(f.type, f.data || f)))
  const isFav = (t, it) => favSet.has(favKeyOf(t, it))

  useEffect(() => {
    loadData()
    loadFavorites() // 收藏归属由请求头自动区分（访客 UUID / 管理员）
    ;(async () => {
      // 超管口令静默校验（失效凭证自动清除）→ 三态身份判定（B站管理员会话在此生效）
      await verifyAdminSilent()
      await refreshIdentity()
    })()
  }, [])

  useEffect(() => {
    const refreshRules = () => {
      rulesReloadPendingRef.current = true
      loadData({ background: true })
    }
    window.addEventListener('kichu:word-rules-changed', refreshRules)
    return () => window.removeEventListener('kichu:word-rules-changed', refreshRules)
  }, [])

  useEffect(() => {
    if (!initialData) return
    const saved = localStorage.getItem('kb-theme')
    // Startup effects can finish before public lazy chunks hydrate. Keep the
    // server content in place until those boundaries can accept the update.
    startTransition(() => {
      setTheme(saved === 'light' || saved === 'dark' ? saved : window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      setPreferencesReady(true)
    })
  }, [])

  useEffect(() => {
    if (!preferencesReady) return
    const root = document.documentElement
    if (theme === 'dark') root.classList.add('dark')
    else root.classList.remove('dark')
    localStorage.setItem('kb-theme', theme)
  }, [theme, preferencesReady])
  const toggleTheme = () => setTheme(t => t === 'dark' ? 'light' : 'dark')

  useEffect(() => {
    let timer; let stopped = false; let inFlight = false
    const delay = () => (crawlingRef.current ? 3000 : 15000)
    const poll = async () => {
      if (document.hidden || inFlight || stopped) return
      inFlight = true
      try {
        const res = await api.getStatus()
        if (stopped) return
        if (res.success && res.data) {
          const isCrawling = !!res.data.crawling
          const revision = JSON.stringify([res.data.last_updated, res.data.data_source,
            res.data.observation_revision, res.data.meme_rules_version, Math.floor(Date.now() / 60000)])
          const changed = dashboardRevisionRef.current != null && dashboardRevisionRef.current !== revision
          if ((crawlingRef.current && !isCrawling) || changed || rulesReloadPendingRef.current) {
            if (await loadData({ background: true })) dashboardRevisionRef.current = revision
          } else if (dashboardRevisionRef.current == null) dashboardRevisionRef.current = revision
          crawlingRef.current = isCrawling
          startTransition(() => {
            setCrawling(isCrawling)
            if (res.data.online_breaker?.trend) setBreakerTrend(res.data.online_breaker.trend)
            if (res.data.online_breaker?.threshold != null) setBreakerThreshold(res.data.online_breaker.threshold)
          })
        }
      } finally { inFlight = false }
      if (!stopped && !document.hidden) timer = setTimeout(poll, delay())
    }
    const onVisibility = () => {
      if (document.hidden) clearTimeout(timer)
      else { clearTimeout(timer); poll() }
    }
    document.addEventListener('visibilitychange', onVisibility)
    poll()
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVisibility) }
  }, [])

  useEffect(() => {
    let cancelled = false
    api.getInteractionQuality(20).then(res => {
      if (!cancelled && res.success) startTransition(() => setInteractionQuality(res.data || []))
      else if (!cancelled) setInteractionQuality(previous => previous ?? [])
    }).catch(() => {
      if (!cancelled) setInteractionQuality(previous => previous ?? [])
    })
    return () => { cancelled = true }
  }, [data.last_updated, isLive])

  useEffect(() => {
    let cancelled = false
    api.getTagHeat(40).then(res => { if (!cancelled && res.success) startTransition(() => setTagHeat(res.data || [])) }).catch(() => {})
    api.getRisingWords(2, 6, 30).then(res => {
      if (!cancelled && res.success) {
        startTransition(() => {
          setRisingWords(res.data || [])
          setRisingMeta(res.meta || null)
        })
      }
    }).catch(() => {})
    return () => { cancelled = true }
  }, [data.last_updated, isLive])

  useEffect(() => {
    return () => {
      if (liveExpiryTimer.current) { clearTimeout(liveExpiryTimer.current); liveExpiryTimer.current = null }
      if (noticeTimerRef.current) { clearTimeout(noticeTimerRef.current); noticeTimerRef.current = null }
    }
  }, [])

  const loadData = async ({ background = false } = {}) => {
    const requestId = ++dashboardRequestRef.current
    if (!background && !hasPublicData.current) setLoadState('pending')
    try {
    const res = await api.getDashboard()
    if (requestId !== dashboardRequestRef.current) return false
    if (res.success && res.data) {
      for (const [tab,field] of Object.entries(PUBLIC_FIELDS)) if (Array.isArray(res.data[field])) availableTabs.current.add(tab)
      if (Object.values(PUBLIC_FIELDS).every(field=>Array.isArray(res.data[field]))) availableTabs.current.add('dashboard')
      hasPublicData.current = true
      const newIsLive = res.data.is_live || false
      startTransition(() => {
        setData(previous => ({...previous, ...res.data}))
        setIsLive(newIsLive); setLiveExpired(false)
      })
      if (liveExpiryTimer.current) { clearTimeout(liveExpiryTimer.current); liveExpiryTimer.current = null }
      if (newIsLive) {
        liveExpiryTimer.current = setTimeout(() => { setLiveExpired(true); liveExpiryTimer.current = null }, 10 * 60 * 1000)
      }
      rulesReloadPendingRef.current = false
      return true
    }
    return false
    } catch { return false /* Retain the last successful public snapshot when offline. */ }
    finally {
      if (requestId === dashboardRequestRef.current) {
        const next = hasPublicData.current ? 'ready' : 'error'
        startTransition(() => setLoadState(next))
      }
    }
  }
  const loadFavorites = async () => { const res = await api.getFavorites(); if (res.success) startTransition(() => setFavorites(res.data || [])) }
  // 三态身份刷新：GET /auth/me → {admin, via, user}（口令超管 / B站管理员会话 / 访客）
  const refreshIdentity = async () => {
    const res = await api.getAuthMe()
    if (res.success && res.data) {
      startTransition(() => {
        setIsAdmin(!!res.data.admin)
        setBiliUser(res.data.user || null)
      })
    }
  }
  // 退出B站身份（api.logout 清除服务器会话与 HttpOnly Cookie）；口令超管身份不受影响，重判即可
  const handleLogout = async () => { await api.logout(); await refreshIdentity(); setActiveTab('dashboard') }
  const handleRefresh = async () => { const res = await api.refresh(); if (res.success || res.crawling) { crawlingRef.current = true; setCrawling(true) } }
  // 超管口令登录（应急后门）：成功后刷新身份（via=write_token）与（admin 归属的）收藏
  const handleAdminLogin = async () => {
    const res = await api.adminLogin()
    if (res && res.success) {
      await refreshIdentity()
      await loadFavorites()
    }
  }
  // 收藏记录保留；扫码身份登录下线期间不发起收藏写请求。
  const requireLogin = () => { flashNotice('B站登录已下线，收藏功能暂不可用'); return true }
  const handleAddFavorite = async (type, item) => { if (requireLogin()) return; await api.addFavorite(type, item); await loadFavorites() }
  const handleRemoveFavorite = async (id) => { if (requireLogin()) return; await api.removeFavorite(id); await loadFavorites() }
  // 顶部轻提示：3 秒自动消失（无权限/操作反馈）
  const flashNotice = (msg) => {
    setNotice(msg)
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => setNotice(''), 3000)
  }

  const trendColor = (label) => {
    switch (label) {
      case '爆发期': return 'kb-chip kb-chip--rose'
      case '上升期': return 'kb-chip kb-chip--pink'
      case '平稳期': return 'kb-chip kb-chip--ghost'
      case '衰退期': return 'kb-chip kb-chip--cyan'
      default: return 'kb-chip kb-chip--ghost'
    }
  }

  const formatNumber = (num) => {
    if (!num) return '0'
    if (num >= 100000000) return (num / 100000000).toFixed(1) + '亿'
    if (num >= 10000)     return (num / 10000).toFixed(1) + '万'
    return num.toString()
  }

  // 多级菜单分组（父级负责归类，点击父标题展开/折叠子菜单）
  const tabGroups = [
    {
      id: 'group-dashboard', label: '仪表盘', icon: LayoutDashboard,
      tabs: [
        { id: 'dashboard', label: '总览', icon: TrendingUp },
      ],
    },
    {
      id: 'group-trends', label: '内容趋势', icon: LineChart,
      tabs: [
        { id: 'kichu-rank', label: '鬼畜榜', icon: Trophy },
        { id: 'topics', label: '专题榜', icon: Layers },
        { id: 'memes', label: '热梗', icon: Flame },
        { id: 'videos', label: '潜力视频', icon: Zap },
      ],
    },
    {
      id: 'group-assets', label: '创作资源', icon: Layers,
      tabs: [
        { id: 'songs', label: '热歌 BGM', icon: Music },
        { id: 'materials', label: '素材发掘', icon: Search },
      ],
    },
    {
      id: 'group-insight', label: '互动洞察', icon: ScanSearch,
      tabs: [
        { id: 'danmaku', label: '弹幕 & 评论', icon: MessageCircle },
        { id: 'up-trends', label: 'UP 主动态', icon: Users },
      ],
    },
  ]
  // 底部独立入口（不参与折叠展开）
  const devTab = { id: 'dev', label: '管理控制台', icon: Code2 }

  const mainRef = useRef(null)
  const d = (idx, step = 45) => idx * step

  return (
    <PublicNavigationAvailability.Provider value={isPublicTabAvailable}>
    <div className="app-shell">
      <Sidebar
        tabGroups={tabGroups} devTab={devTab}
        activeTab={activeTab} onTabChange={setActiveTab}
        onRefresh={handleRefresh} loading={loadState === 'pending'} crawling={crawling}
        lastUpdated={data.last_updated} isLive={isLive} liveExpired={liveExpired}
        onToggleFavorites={() => { if (!biliUser) { flashNotice('B站登录已下线，收藏功能暂不可用'); return } setShowFavorites(v => !v) }} favoritesCount={favorites.length}
        onOpenLogin={() => flashNotice('B站登录已下线，后续将接入官方授权')} biliUser={biliUser} onLogout={handleLogout}
        isAdmin={isAdmin} onAdminLogin={handleAdminLogin}
        onDevBlocked={() => flashNotice('需要管理员权限')}
        theme={theme} onToggleTheme={toggleTheme}
      />
      {!showFavorites && <BackToTop key={activeTab} mainRef={mainRef} />}

      <main ref={mainRef} className="flex-1 min-w-0 relative z-10 flex flex-col">
        {notice && <div role="status" className="sticky top-4 z-30 mx-auto mt-4 rounded-xl border border-white/10 bg-void-900 px-4 py-3 text-sm text-haze-50">{notice}</div>}
        {activeTab === 'not-found' && <div className="p-8"><ContentHeading title="页面不存在" icon={<Search />} action={<PublicLink tabId="dashboard" onNavigate={setActiveTab}>返回首页</PublicLink>} /></div>}
          <div className="kb-page-content w-full max-w-[1400px] mx-auto px-4 md:px-8 py-4 md:py-6 kb-sections animate-stagger-in">
            {activeTab === 'dashboard' && <h1 className="sr-only">GuichuHub · B站鬼畜创作灵感看板</h1>}

            {breakerTrend.length > 0 && (
              <div className="kb-card overflow-hidden">
                <div className="inner px-2 pt-1">
                  <OnlineBreakerChart trend={breakerTrend} threshold={breakerThreshold} />
                </div>
              </div>
            )}

            {activeTab === 'topics' && <TopicRanking {...topicList} />}
            {!ready && activeTab !== 'topics' && activeTab !== 'not-found' && (
              loadState === 'error' ? <div role="alert" className="kb-card p-8 text-center">
                <p>暂时无法加载数据</p>
                <button type="button" className="mt-3 rounded-lg bg-bili-default/10 px-4 py-2 text-haze-50" onClick={() => loadData()}>重新加载</button>
              </div> : <PageSkeleton tab={activeTab} />
            )}

            {/* ═══════════ 总览 ═══════════ */}
            {ready && activeTab === 'dashboard' && (
              <div className="dashboard-home" role="region" aria-label="总览" data-back-to-top-target tabIndex={-1}>
                <DashboardOverview data={data} onNavigate={setActiveTab} />
                <div className="dashboard-columns">
                  <div className="kb-sections">
                    <Suspense fallback={<BurstSkeleton />}><BurstingVideos /></Suspense>

                    <DashboardRanking meta={data.kichu_rank_meta} videos={data.kichu_rank || []} formatNumber={formatNumber}
                                      onViewAll={() => setActiveTab('kichu-rank')} />

                    <Section title={data.meme_publication?.tag_board?'近 7 天热梗':'今日热梗 TOP'} icon={<Flame size={20} className="text-neon-rose" />}
                             total={data.hot_memes?.length}>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {data.hot_memes?.slice(0, 6).map((m, i) => (
                          <MemeCard key={m.keyword || i} meme={m} index={i} trendColor={trendColor} formatNumber={formatNumber}
                                    maxHeat={maxHeat} onFavorite={() => handleAddFavorite('meme', m)} isFavorited={isFav('meme', m)} staggerDelay={d(i)} />
                        ))}
                        {data.hot_memes?.length === 0 && <EmptyHint colSpan={2} text="暂无热梗数据" />}
                      </div>
                    </Section>
                  </div>

                  <div className="kb-sections dashboard-rail">
                    <Section title="专题榜" icon={<Layers size={20} className="text-primary-500" />}>
                      {!topicList.topics && !topicList.error ? <TopicSkeleton/> :
                      <PublicLink tabId="topics" onNavigate={setActiveTab} className="block">
                        {topicList.topics?.[0] ? <TopicArt topic={topicList.topics[0]} compact /> :
                          <span className="kb-card block p-4">进入专题大厅 →</span>}
                      </PublicLink>}
                    </Section>
                    <Section title="热门 BGM" moreTab="songs" more={() => setActiveTab('songs')} moreText="全部热歌" icon={<Music size={20} className="text-primary-500" />}>
                      <div className="kb-card overflow-hidden">
                        <div className="inner dashboard-songs">
                          {data.hot_songs?.slice(0, 5).map((s, i) => (
                            <SongCard key={s.bvid || i} song={s} index={i} trendColor={trendColor} formatNumber={formatNumber}
                                      onFavorite={() => handleAddFavorite('song', s)} isFavorited={isFav('song', s)} staggerDelay={d(i, 50)} />
                          ))}
                          {data.hot_songs?.length === 0 && <div className="p-8 text-center text-xs text-haze-400">暂无BGM数据</div>}
                        </div>
                      </div>
                    </Section>

                    <Section title="弹幕热词" icon={<MessageCircle size={20} className="text-neon-emerald" />}>
                      <DanmakuCloud words={data.danmaku_words || []} />
                    </Section>

                    <Section title="神评论" icon={<Star size={20} className="text-neon-amber" />}>
                      <CommentList comments={(data.comments_gold || []).slice(0, 10)} formatNumber={formatNumber} compact />
                    </Section>
                  </div>
                </div>

                <div className="dashboard-discovery">
                  <Section title="鬼畜潜力视频" icon={<Zap size={20} className="text-primary-500" />}
                           moreText="查看全部" more={() => setActiveTab('videos')} moreTab="videos"
                           desc="综合播放、互动质量、发布时间和在看人数，发现有爆发潜力的作品。">
                    <RankingSource meta={data.potential_meta} />
                    <div className="space-y-3">
                      {data.hot_videos?.slice(0, 4).map((v, i) => (
                        <VideoCard key={v.bvid || i} video={v} index={i} trendColor={trendColor} formatNumber={formatNumber}
                                   onFavorite={() => handleAddFavorite('video', v)} isFavorited={isFav('video', v)} staggerDelay={d(i)} />
                      ))}
                      {data.hot_videos?.length === 0 && <EmptyHint text="暂无潜力视频数据" />}
                    </div>
                  </Section>
                  <Section title="素材发掘" icon={<DiscoveryHeadingIcon />}
                           moreText="查看全部" more={() => setActiveTab('materials')} moreTab="materials"
                           desc="从音乐区和搞笑区挑选适合二创的作品，按热度、传播性和新鲜度排序。">
                    <div className="space-y-3">
                      {data.material_candidates?.slice(0, 4).map((v, i) => (
                        <VideoCard key={v.bvid || i} video={v} index={i} trendColor={trendColor} formatNumber={formatNumber}
                                   onFavorite={() => handleAddFavorite('video', v)} isFavorited={isFav('video', v)} staggerDelay={d(i)} />
                      ))}
                      {data.material_candidates?.length === 0 && <EmptyHint text="暂无素材发掘数据" />}
                    </div>
                  </Section>
                </div>

                <Section title="互动质量宝藏视频" icon={<Sparkles size={20} className="text-neon-amber" />}
                         desc={interactionQuality?.length > 0 ? '近 14 天 · 百万播放以下。按点赞、投币、收藏、分享、评论与弹幕的同龄分位综合排序；「宝藏」表示低播放、高投币率。' : null}>
                  {interactionQuality === null ? <TreasureSkeleton/> : <div className="dashboard-treasures">
                    {interactionQuality.slice(0, 10).map((v, i) => (
                      <InteractionQualityCard key={v.bvid} video={v} rank={i + 1}
                                              formatNumber={formatNumber} delay={d(i, 35)} />
                    ))}
                    {interactionQuality.length === 0 && <EmptyHint text="近 14 天暂无符合条件的互动质量视频（需最新批次视频观测）" />}
                  </div>}
                </Section>
              </div>
            )}

            {/* ═══════════ 鬼畜榜 ═══════════ */}
            {ready && activeTab === 'kichu-rank' && (
              <>
                <ContentHeading backToTopTarget title="鬼畜区排行榜" icon={<RankingHeadingIcon />}
                                description="查看 B 站鬼畜区近期热门作品。" />
                <RankingSource meta={data.kichu_rank_meta} />
                <div className="space-y-3">
                  {data.kichu_rank?.map((v, i) => (
                    <VideoCard key={v.bvid || i} video={v} index={i} displayRank={data.kichu_rank_meta?.source === 'bilibili_official_ranking_v2' ? v.official_rank : undefined} trendColor={trendColor} formatNumber={formatNumber} showRadar
                               onFavorite={() => handleAddFavorite('video', v)} isFavorited={isFav('video', v)} staggerDelay={d(i)} />
                  ))}
                  {data.kichu_rank?.length === 0 && <EmptyHint text="暂无鬼畜区排行数据" />}
                </div>
              </>
            )}

            {/* ═══════════ 热梗 ═══════════ */}
            {ready && activeTab === 'memes' && (
              <>
                <ContentHeading backToTopTarget title="热梗库" icon={<Flame />}
                  description="展开关键词，查看作品、UP 主和 BGM 素材。" />
                <MemeBoard rows={data.hot_memes} board={data.meme_publication?.tag_board}
                  materials={data.meme_materials} formatNumber={formatNumber}
                  favorite={m=>handleAddFavorite(m.keyword?'meme':'meme_material',m)}
                  isFav={m=>isFav(m.keyword?'meme':'meme_material',m)}
                  renderSong={(song,i)=><SongCard key={song.bvid || i} song={song} index={i}
                    trendColor={trendColor} formatNumber={formatNumber} staggerDelay={d(i,30)}
                    onFavorite={()=>handleAddFavorite('song',song)} isFavorited={isFav('song',song)}/>}/>
              </>
            )}

            {/* ═══════════ 热歌 ═══════════ */}
            {ready && activeTab === 'songs' && (
              <>
                <ContentHeading backToTopTarget title="热门BGM库" icon={<Music />}
                                description="音乐区 + 鬼畜区热门作品，适合做 BGM 的素材。" />
                <div className="kb-card overflow-hidden">
                  <div className="inner divide-y divide-white/5">
                    {data.hot_songs?.map((s, i) => (
                      <SongCard key={s.bvid || i} song={s} index={i} trendColor={trendColor} formatNumber={formatNumber}
                                onFavorite={() => handleAddFavorite('song', s)} isFavorited={isFav('song', s)} staggerDelay={d(i, 30)} />
                    ))}
                    {data.hot_songs?.length === 0 && <div className="p-10 text-center text-xs text-haze-400">暂无BGM数据</div>}
                  </div>
                </div>
              </>
            )}

            {/* ═══════════ 潜力视频 ═══════════ */}
            {ready && activeTab === 'videos' && (
              <>
                <ContentHeading backToTopTarget title="鬼畜潜力视频" icon={<Zap />}
                                description="已发布的鬼畜作品中具有爆发潜力的视频。" />
                <RankingSource meta={data.potential_meta} />
                <div className="space-y-3">
                  {data.hot_videos?.map((v, i) => (
                    <VideoCard key={v.bvid || i} video={v} index={i} trendColor={trendColor} formatNumber={formatNumber} showRadar
                               onFavorite={() => handleAddFavorite('video', v)} isFavorited={isFav('video', v)} staggerDelay={d(i)} />
                  ))}
                  {data.hot_videos?.length === 0 && <EmptyHint text="暂无潜力视频数据" />}
                </div>
              </>
            )}

            {/* ═══════════ 素材发掘 ═══════════ */}
            {ready && activeTab === 'materials' && (
              <>
                <ContentHeading backToTopTarget title="鬼畜素材发掘" icon={<DiscoveryHeadingIcon />}
                                description="从鬼畜作品中寻找常用标签和创作线索。" />
                <div className="kb-sections">
                  <section aria-labelledby="tag-heat-title">
                    <ContentHeading as="h2" id="tag-heat-title" title="鬼畜标签热度" icon={<TagHeadingIcon />}
                                    description="按近 7 天投稿且使用该标签的作品数排序。"
                                    note="星标表示该标签的平均播放量高于各标签平均播放量的中位数。" />
                    <div className="kb-card p-5">
                      <div className="inner">
                        {tagHeat.length === 0 ? (
                          <p className="text-xs text-haze-400 text-center py-5">暂无标签数据</p>
                        ) : (
                          <div className="space-y-2">
                            {tagHeat.slice(0, 20).map((t, i) => {
                              const maxCount = Math.max(...tagHeat.map(x => x.count), 1)
                              const barPct = (t.count / maxCount) * 100
                              return (
                                <div key={t.tag} className="flex items-center gap-3">
                                  <span className="w-6 text-xs text-haze-400 text-right tabular-nums">{i + 1}</span>
                                  <span className="w-24 max-w-24 truncate text-xs font-medium text-haze-100" title={t.tag}>{t.tag}</span>
                                  <div className="flex-1 h-5 bg-void-800/60 rounded-lg overflow-hidden">
                                    <div className={`h-full rounded-lg transition-all duration-700 ease-out ${
                                      t.is_hot ? 'kb-bar--hot' : 'kb-bar--cool'
                                    }`} style={{ width: `${Math.max(barPct, 3)}%` }} />
                                  </div>
                                  {/* 右侧指标使用固定三列；无星标时也保留占位，避免各行轨道和数字错位。 */}
                                  <div className="grid grid-cols-[3.5rem_5rem_1rem] items-center gap-2 flex-shrink-0">
                                    <span className="text-xs text-haze-400 text-right tabular-nums">{t.count}部</span>
                                    <span className={`text-xs text-right tabular-nums ${t.is_hot ? 'font-semibold text-neon-amber' : 'text-haze-300'}`}>
                                      {formatNumber(t.avg_views)}均播
                                    </span>
                                    <span
                                      className={`text-xs text-center ${t.is_hot ? '' : 'invisible'}`}
                                      title={t.is_hot ? '平均播放高于中位数' : undefined}
                                      aria-hidden={!t.is_hot}
                                    >
                                      ⭐
                                    </span>
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </section>

                  <Section title="鬼畜素材相关视频" icon={<Video />}
                           total={data.material_candidates?.length}
                           desc="从音乐区/搞笑区挖掘有潜力被二创成鬼畜的热门素材。按素材热度 × 传播性 × 新鲜度评分；不设播放上限、不用同接补正，时效窗口 60 天。">
                    <div className="space-y-3">
                      {data.material_candidates?.map((v, i) => (
                        <VideoCard key={v.bvid || i} video={v} index={i} trendColor={trendColor} formatNumber={formatNumber}
                                   onFavorite={() => handleAddFavorite('video', v)} isFavorited={isFav('video', v)} staggerDelay={d(i)} />
                      ))}
                      {data.material_candidates?.length === 0 && <EmptyHint text="暂无素材发掘数据" />}
                    </div>
                  </Section>
                </div>
              </>
            )}

            {/* ═══════════ 弹幕 & 评论 ═══════════ */}
            {ready && activeTab === 'danmaku' && (
              <div className="kb-sections max-w-6xl">
                <ContentHeading backToTopTarget title="弹幕 & 评论" icon={<MessageCircle />}
                                description="查看升温热词、弹幕词云和精选评论。" />
                <Section title="弹幕热词升温榜" icon={<TrendingUp size={20} className="text-neon-rose" />}
                         subtitle={`最近 ${risingMeta?.recent_batch_count || 2} 批 vs 此前 ${risingMeta?.base_batch_count || 6} 批`}
                         desc="按每批每万词出现率计算，降低抓取量和缺失批次对升温倍率的干扰。">
                  <div className="kb-card p-5">
                    <div className="inner">
                      {risingMeta?.is_stale && (
                        <div className="mb-3 flex items-center gap-2 rounded-lg border border-neon-amber/25 bg-neon-amber/10 px-3 py-2 text-xs text-neon-amber">
                          <AlertTriangle size={14} />
                          最近弹幕词观测距今 {risingMeta.data_age_hours} 小时，榜单仅供历史参考。
                        </div>
                      )}
                      {risingWords.length === 0 ? (
                        <p className="text-xs text-haze-400 text-center py-5">暂无升温词数据（需积累足够观测批次）</p>
                      ) : (
                        <div className="space-y-2">
                          {risingWords.slice(0, 20).map((w, i) => {
                            const maxCount = Math.max(...risingWords.map(x => x.recent_count), 1)
                            const barPct = (w.recent_count / maxCount) * 100
                            const chipCls = w.growth_ratio >= 5 ? 'kb-chip kb-chip--rose' : w.growth_ratio >= 3 ? 'kb-chip kb-chip--pink' : 'kb-chip kb-chip--amber'
                            return (
                              <div key={w.word} className="flex items-center gap-3">
                                <span className="w-6 text-xs text-haze-400 text-right tabular-nums">{i + 1}</span>
                                <span className="w-24 max-w-24 truncate text-xs font-medium text-haze-100" title={w.word}>{w.word}</span>
                                <div className="flex-1 h-5 bg-void-800/60 rounded-lg overflow-hidden">
                                  <div className="h-full rounded-lg transition-all duration-700 ease-out kb-bar--hot" style={{ width: `${Math.max(barPct, 3)}%` }} />
                                </div>
                                <span className="w-16 text-xs text-haze-400 text-right tabular-nums" title={`近期每万词出现 ${w.recent_rate} 次`}>{w.recent_count}次/批</span>
                                <span className="w-16 text-xs text-haze-500 text-right tabular-nums" title={`基准每万词出现 ${w.base_rate} 次`}>{w.base_count}次/批</span>
                                <span className={chipCls} title={`标准化出现率为基准期的 ${w.growth_ratio} 倍`}>{w.is_new ? '新词' : `↑${w.growth_ratio}x`}</span>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </Section>

                <Section title="弹幕热词云" icon={<MessageCircle size={20} className="text-neon-emerald" />}
                         desc="从热门内容中分析出的高频弹幕词汇，悬停词汇可屏蔽。">
                  <DanmakuCloud words={data.danmaku_words || []} large />
                </Section>

                <Section title="神评论精选" icon={<Star size={20} className="text-neon-amber" />}
                         desc="热门视频中的高赞评论，可能是下一个梗的来源。">
                  <CommentList comments={data.comments_gold || []} formatNumber={formatNumber} />
                </Section>
              </div>
            )}

            {/* ═══════════ UP主动态 ═══════════ */}
            {ready && activeTab === 'up-trends' && (
                <Suspense fallback={<PageSkeleton tab="up-trends" />}><UpTrends formatNumber={formatNumber} isAdmin={isAdmin} initialPublicAnalysis={initialAux?.sections?.['up-trends']?.data?.up_analysis} initialRenderYear={renderYear} /></Suspense>
            )}
            <PublicSnapshotTime bootstrap={initialAux} tab={routeTab} />
          </div>
        <SiteFooter renderYear={renderYear}
          tabGroups={tabGroups}
          activeTab={activeTab}
          onNavigate={(tabId) => { setActiveTab(tabId); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
        />
      </main>

      {showFavorites && (
        <FavoritesPanel favorites={favorites} onClose={() => setShowFavorites(false)}
                        onRemove={handleRemoveFavorite} formatNumber={formatNumber} onRefresh={loadFavorites} />
      )}
      <MiniPlayer />
    </div>
    </PublicNavigationAvailability.Provider>
  )
}

function Section({ title, icon, subtitle, desc, total, more, moreTab, moreText, children }) {
  return (
    <section>
      <ContentHeading as="h2" title={title} icon={icon} description={desc || subtitle}
                      detail={desc && subtitle}
                      meta={total != null && <span className="kb-chip kb-chip--ghost">共 {total} 条</span>}
                      action={more && (
                        <PublicLink tabId={moreTab} onNavigate={more} className="kb-heading-link">
                          {moreText || '查看更多'} →
                        </PublicLink>
                      )} />
      {children}
    </section>
  )
}

function EmptyHint({ text, colSpan = 1 }) {
  return (
    <div className="kb-card p-10 flex flex-col items-center gap-3 text-center"
         style={{ gridColumn: colSpan > 1 ? `span ${colSpan}` : undefined }}>
      <div className="inner flex flex-col items-center gap-3">
        <div className="w-14 h-14 rounded-2xl flex items-center justify-center bg-gradient-to-br from-white/5 to-primary-500/5">
          <Sparkles size={22} className="text-haze-500" />
        </div>
        <p className="text-xs text-haze-400">{text}</p>
      </div>
    </div>
  )
}
