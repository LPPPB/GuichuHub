import RankingSource from './RankingSource'
import PublicLink from '../routing/PublicLink'
import ContentHeading, { RankingHeadingIcon } from './ContentHeading'
import VideoCard from './VideoCard'
import './DashboardRanking.css'

export default function DashboardRanking({ videos = [], meta, formatNumber, onViewAll }) {
  return (
    <section className="dashboard-ranking" aria-labelledby="dashboard-ranking-title">
      <div className="inner">
        <ContentHeading as="h2" id="dashboard-ranking-title" title="鬼畜区排行榜" icon={<RankingHeadingIcon />}
                        meta="Top 5"
                        action={<PublicLink tabId="kichu-rank" onNavigate={onViewAll} className="kb-heading-link">查看全部 →</PublicLink>} />
        <RankingSource meta={meta} />
        {videos.length ? (
          <ol className="dashboard-ranking-list">
            {videos.slice(0, 5).map((video, index) => (
              <li key={video.bvid || index}>
                <VideoCard video={video} index={index} displayRank={meta?.source === 'bilibili_official_ranking_v2' ? video.official_rank : undefined} formatNumber={formatNumber} variant="dashboard" staggerDelay={index * 40} />
              </li>
            ))}
          </ol>
        ) : <p className="dashboard-ranking-empty">暂无鬼畜区排行数据</p>}
      </div>
    </section>
  )
}
