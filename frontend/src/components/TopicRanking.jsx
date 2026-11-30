const works = [
  { bvid: 'BV1faak6AEzm', title: '雨爱（司凤版）', author: '随安SuiAan', viewsWan: 1018.4 },
  { bvid: 'BV117HW6eE9Z', title: '雨爱（司凤版）', author: '音乐老友', viewsWan: 284.2 },
  { bvid: 'BV1XTad6oE8F', title: '春日影｜司凤版', author: '咕咕嘎嘎！', viewsWan: 73 },
].sort((a, b) => b.viewsWan - a.viewsWan)

export default function TopicRanking() {
  return (
    <section aria-labelledby="topic-ranking-title">
      <h1 id="topic-ranking-title" className="text-2xl font-bold text-haze-50">司凤版音乐作品播放榜</h1>
      <p className="mt-2 mb-5 text-sm text-haze-400">
        首期收录 {works.length} 条投稿 · 按累计播放量排序 · 播放量取自 2026 年 11 月 30 日查阅的页面快照
      </p>
      <ol className="kb-card divide-y divide-white/5 px-5">
        {works.map((work, index) => (
          <li key={work.bvid}>
            <a href={`https://www.bilibili.com/video/${work.bvid}/`} target="_blank" rel="noopener noreferrer"
               className="flex items-center gap-4 py-4 hover:text-primary-500">
              <span className="kb-num text-haze-400">{index + 1}</span>
              <span className="min-w-0 flex-1">
                <strong className="block">{work.title}</strong>
                <span className="text-xs text-haze-400">{work.author}</span>
              </span>
              <span className="kb-num shrink-0">{work.viewsWan} 万播放</span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  )
}
