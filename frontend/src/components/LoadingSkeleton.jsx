import ContentHeading from './ContentHeading'
import './LoadingSkeleton.css'

function Placeholder({ label, className = '', children }) {
  return <div role="status" className={'gh-loading ' + className}>
    <span className="sr-only">{label}</span>
    <div aria-hidden="true">{children}</div>
  </div>
}

function Summary() {
  return <div className="overview-tiles">
    {[0,1,2,3].map(i => <div key={i} className="kb-card gh-sk-stat">
      <div className="gh-sk-copy"><i/><i/><i/></div>
      <div className="gh-sk-symbol"><i/><i/><i/><i/></div>
    </div>)}
  </div>
}

function Rows({ count, compact = false }) {
  return <div className={'kb-card gh-sk-rows' + (compact ? ' gh-sk-compact' : '')}>
    {Array.from({ length: count }, (_, i) => <div className="gh-sk-row" key={i}>
      <i className="gh-sk-rank"/><i className="gh-sk-cover"/>
      <div className="gh-sk-copy"><i/><i/></div>
      {!compact && <i className="gh-sk-spark"/>}
      <i className="gh-sk-value"/>
    </div>)}
  </div>
}

function Burst() {
  return <section>
    <ContentHeading as="h2" title="正在爆发"/>
    <Rows count={8}/>
  </section>
}

export function BurstSkeleton() {
  return <Placeholder label="正在加载爆发视频"><Burst/></Placeholder>
}

export function TopicSkeleton() {
  return <Placeholder label="正在加载专题…">
    <i className="gh-sk-banner"/>
  </Placeholder>
}

export function ChartSkeleton() {
  return <Placeholder label="加载观测数据..." className="obs-loading">
    <div className="gh-sk-toolbar"><i/><i/></div>
    <div className="gh-sk-plot"/>
  </Placeholder>
}

function Dashboard() {
  return <div className="dashboard-home">
    <section className="dashboard-overview">
      <header><h2>观测概览</h2><i className="gh-sk-date"/></header>
      <Summary/>
    </section>
    <div className="dashboard-columns">
      <Burst/>
      <div className="kb-sections">
        <section><ContentHeading as="h2" title="专题榜"/><i className="gh-sk-banner"/></section>
        <section><ContentHeading as="h2" title="热门 BGM"/><Rows count={5} compact/></section>
      </div>
    </div>
  </div>
}

export function PageSkeleton({ tab }) {
  if (tab === 'dashboard') return <Placeholder label="正在加载首页"><Dashboard/></Placeholder>
  if (tab === 'up-trends') return <Placeholder label="正在加载 UP 主动态">
    <div className="dashboard-home">
      <ContentHeading title="UP主动态"/>
      <Summary/>
      <div className="kb-card p-5"><div className="gh-sk-plot"/></div>
    </div>
  </Placeholder>
  const videos = ['kichu-rank','videos','materials'].includes(tab)
  return <Placeholder label="数据加载中…">
    <i className="gh-sk-title"/>
    {videos ? <div className="space-y-3">
      {[0,1,2,3].map(i => <div key={i} className="kb-card gh-sk-video">
        <i className="gh-sk-cover"/>
        <div className="gh-sk-copy"><i/><i/><i/><i/></div>
      </div>)}
    </div> : <Rows count={9} compact={tab === 'songs'}/>}
  </Placeholder>
}

export function TreasureSkeleton() {
  return <Placeholder label="正在加载宝藏视频">
    <div className="dashboard-treasures">
      {[0,1].map(i => <div className="kb-card p-5" key={i}>
        <div className="gh-sk-copy"><i/><i/><i/></div>
      </div>)}
    </div>
  </Placeholder>
}
