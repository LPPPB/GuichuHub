export const SITE_ORIGIN = 'https://guichuhub.cn'
export const SITE_DESCRIPTION = 'GuichuHub 是面向 B站鬼畜创作者的数据看板，提供鬼畜区榜单、热门梗素材、潜力视频、BGM、弹幕热词及 UP 主动态，帮助创作者发现热点、筛选素材并观察内容趋势。'

export const PUBLIC_ROUTES = [
  {tabId: 'dashboard', path: '/', title: 'GuichuHub｜B站鬼畜热点、素材与趋势看板', description: SITE_DESCRIPTION},
  {tabId: 'kichu-rank', path: '/rankings/kichu', title: '鬼畜区排行榜', description: '查看 B站鬼畜区近期热门作品及其播放、互动和最近观测数据，了解鬼畜创作热点与榜单变化。'},
  {tabId: 'topics', path: '/rankings/topics', title: '专题榜', description: '浏览鬼畜热梗专题，按累计播放量查看各专题收录的 B 站作品。'},
  {tabId: 'memes', path: '/memes', title: '热梗库', description: '查看鬼畜区创作热点、参与 UP 主、近期投稿与相关视频和 BGM 素材。'},
  {tabId: 'videos', path: '/rankings/potential', title: '潜力视频', description: '发现已发布的鬼畜作品中具有爆发潜力的视频，结合播放与互动数据比较本批候选作品，观察创作趋势。'},
  {tabId: 'meme-materials', path: '/meme-materials', canonicalPath: '/memes', title: '热梗库', description: '在热梗库浏览热门梗素材、相关视频和参与创作的 UP 主。'},
  {tabId: 'songs', path: '/bgm', title: '热歌 BGM', description: '浏览近期热门 BGM、相关视频与热度变化，为鬼畜创作挑选音乐和音频素材提供参考。'},
  {tabId: 'materials', path: '/materials', title: '素材发掘', description: '从 B站音乐区、搞笑区等内容中发现适合二创的热门素材，结合热度、传播性与新鲜度寻找鬼畜创作灵感。'},
  {tabId: 'danmaku', path: '/insights/discussion', title: '弹幕 & 评论', description: '查看鬼畜相关视频的弹幕热词与热门评论，了解观众讨论话题和互动反馈，为创作选题提供线索。'},
  {tabId: 'up-trends', path: '/up-trends', title: 'UP 主动态', description: '查看收录 UP 主近期作品、更新节奏和互动数据，观察鬼畜创作者的内容动态。', noindex: true},
]
export function resolvePublicPath(pathname) {
  if (/^\/rankings\/topics\/[a-z0-9-]+$/.test(pathname))
    return {kind: 'page', route: routeForTab('topics')}
  const route = PUBLIC_ROUTES.find(route => route.path === pathname)
  if (route) return {kind: 'page', route}
  const canonical = PUBLIC_ROUTES.find(route => route.path !== '/' && `${route.path}/` === pathname)
  return canonical ? {kind: 'redirect', location: canonical.path} : {kind: 'not-found'}
}
export const routeForTab = tabId => PUBLIC_ROUTES.find(route => route.tabId === tabId)
