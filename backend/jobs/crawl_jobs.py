"""调度层 — 全量抓取 + 轻量观测任务

设计依据（docs/架构演进实施检查清单.md）：
- 抓取互斥锁：定时任务与手动刷新不能并发（会互相覆盖）
- 抓取批次的观测与 dashboard 状态由 PostgreSQL 持久化
- A3 非空保护：某板块抓取被限流返回空时，保留旧数据
"""

import os
import time
from uuid import uuid4
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
from jobs import collection_status, observation_queue
from storage.repositories.state import StateRepository

from storage.cache import get_data, persist_data
from storage import db as tsdb
from collectors import run_all_crawlers
from config import (OBSERVE_HOT_LIMIT, RETRY_DELAY_MINUTES, RETRY_MAX_ATTEMPTS,
                    RETRY_BACKOFF_BASE)
from logger import get_logger

logger = get_logger(__name__)

from jobs.collection_lock import get_collection_lock, CollectionLockLost
from storage.repositories.collection_state import get_collection_repository
from config import load_collection_policy, CRAWL_HOURS

_crawl_slot = ContextVar('crawl_slot', default=None)


def _scheduled_slot(now):
    local = datetime.fromtimestamp(now, timezone(timedelta(hours=8)))
    hours = [int(h) for h in CRAWL_HOURS.split(',')]
    times = [local.replace(hour=h, minute=0, second=0, microsecond=0) for h in hours]
    return int(max(t if t <= local else t - timedelta(days=1) for t in times).timestamp())


_crawl_status = {
    'crawling': False,
    'started_at': None,
    'last_finished_at': None,
    'last_error': None,
}


def get_status():
    """返回抓取状态快照（线程安全只读）"""
    return dict(_crawl_status)


def _get_rank_bvids():
    """当前榜单视频 bvid 列表（方案A：榜单视频强制纳入观测）。

    榜单 = 前端直接展示的视频集合（鬼畜榜 kichu_rank + 热门视频 hot_videos），
    来自最近一次全量抓取的 PostgreSQL dashboard state。无论 A4 分级如何，
    这些用户看得见的视频都必须保持高频观测，否则播放量折线图会停更。
    """
    from services.collection_views import select_collection_views
    data=select_collection_views(get_data() or {},live=None,
        mode=load_collection_policy(os.environ).mode,now=int(time.time()))
    return list(dict.fromkeys(v['bvid'] for key in ('kichu_rank','hot_videos')
                             for v in data[key] if v.get('bvid')))


def try_acquire_lock(trigger='manual'):
    return get_collection_lock().try_acquire(trigger=trigger)


def mark_crawling():
    """锁已持有后，标记抓取状态为进行中（设置 started_at 供 _crawl_job_locked 写观测批次用）"""
    _crawl_status.update({
        'crawling': True,
        'started_at': int(time.time()),
        'last_error': None,
    })


def run_crawl_job(trigger='scheduled'):
    """全量抓取任务（scheduler 入口）：获取锁后同步执行，失败自动重试。

    HTTP 手动刷新入口见 refresh_data 路由（在请求线程先 acquire，再交工作线程执行）。
    定时触发失败后延迟 RETRY_DELAY_MINUTES 分钟重试，最多 RETRY_MAX_ATTEMPTS 次。
    """
    # Pin the scheduled slot across lock waits and retries, even across midnight.
    token = _crawl_slot.set(_scheduled_slot(time.time()) if trigger == 'scheduled' else None)
    try:
        with observation_queue.full_request():
            _run_with_retry(_crawl_once, trigger, RETRY_MAX_ATTEMPTS)
    finally:
        _crawl_slot.reset(token)


# 锁等待参数：全量抓取触发时若观测等短任务正在跑，等待其释放而非立即跳过。
# 观测任务通常 1-3 分钟完成，5 分钟超时足以覆盖；超时则抛异常走 _run_with_retry 重试。
_CRAWL_LOCK_WAIT_TIMEOUT = 300   # 秒
_CRAWL_LOCK_WAIT_INTERVAL = 5    # 秒


def _acquire_crawl_lock_with_wait():
    """带超时等待的锁获取，避免与短时观测任务冲突时静默跳过定时抓取。

    全量抓取触发时若观测任务正在跑，等待其释放（每 5 秒重试，最多 5 分钟）。
    返回原始 session guard，超时返回 None。
    """
    deadline = time.time() + _CRAWL_LOCK_WAIT_TIMEOUT
    while True:
        guard=try_acquire_lock('full')
        if guard is not None:
            return guard
        if time.time() >= deadline:
            return None
        time.sleep(_CRAWL_LOCK_WAIT_INTERVAL)


def _crawl_once(trigger):
    """单次全量抓取（不含重试逻辑，由 run_crawl_job 包装）。

    失败时异常向上抛出，由 _run_with_retry 决定是否重试。
    _crawl_job_locked 内部 finally 会释放锁并重置 crawling 状态。

    锁冲突时短时等待（最多5分钟）而非立即跳过，避免观测任务偶发占用导致
    定时窗口被静默错过；等待超时则抛异常，由 _run_with_retry 在更长时间后重试。
    """
    # 登录态预检：未登录时 412 限流风险高，记日志但不阻断（降级为游客模式继续抓）
    try:
        from collectors.bilibili_auth import is_logged_in
        if not is_logged_in():
            logger.warning('[抓取] B站登录已过期或未登录，将以游客模式抓取（412 风险升高）')
    except Exception as e:
        logger.warning(f'[抓取] 登录态检测失败: {e}，继续以游客模式抓取')

    collection_status.full_phase('waiting', trigger)
    try:
        with observation_queue.full_request():
            guard = _acquire_crawl_lock_with_wait()
    except Exception as error:
        collection_status.full_phase('failed', trigger, type(error).__name__)
        raise
    if guard is None:
        collection_status.full_phase('failed', trigger, 'lock_timeout')
        msg = f'抓取锁等待超时（{_CRAWL_LOCK_WAIT_TIMEOUT}秒），已有任务长时间占用（触发源: {trigger}）'
        logger.warning(f'[抓取] {msg}')
        raise RuntimeError(msg)  # 抛异常让 _run_with_retry 延迟重试，不再静默跳过
    _crawl_status.update({
        'crawling': True,
        'started_at': int(time.time()),
        'last_error': None,
    })
    # _crawl_job_locked 内部 finally 释放锁；异常向上抛给 _run_with_retry
    _crawl_job_locked(trigger,guard=guard)
    return True


def _radar_observations_changed():
    from storage.repositories.radar import get_radar_repository
    from jobs.radar_jobs import run_radar_baseline_job
    repository = get_radar_repository()
    if repository is not None:
        repository.touch_observations(int(time.time()))
        try:
            run_radar_baseline_job()
        except Exception as error:
            logger.warning('雷达基线构建失败，保留明确不可用状态: %s', type(error).__name__)


def _collect_round():
    policy=load_collection_policy(os.environ)
    if policy.mode=='legacy':
        return run_all_crawlers()
    from collectors.bilibili import make_collection_context
    data=get_data() or {}
    prior=data.get('potential_v2_attempt') or {}
    context=make_collection_context(policy,int(time.time()),seed_cursor=prior.get('seed_cursor',0))
    return run_all_crawlers(context=context,official_snapshot=data.get('official_kichu_snapshot'),
                            pending=data.get('potential_pending'),mode=policy.mode)


def _crawl_job_locked(trigger,*,guard):
    records_written=0
    run_id=None
    mode=None
    attempt_identity=dict(attempt_id=uuid4().hex,started_at=int(time.time()),started_at_ns=time.time_ns())
    archive = dict(status='not_published', attempt_id=attempt_identity['attempt_id'])
    try:
        guard.assert_held()
        slot_id = (_crawl_slot.get() or _scheduled_slot(time.time())) if trigger == 'scheduled' else None
        archive['slot_id'] = slot_id
        mode=load_collection_policy(os.environ).mode
        collection_status.full_phase('running', trigger)
        run_id=tsdb.begin_crawl_run(trigger)
        new_data=_collect_round()
        review=new_data.pop('_meme_review',None)
        all_videos=new_data.pop('_all_videos',[])
        result=new_data.pop('_potential_result',None)
        if result is not None:
            result.attempt.update(attempt_identity)
            if result.snapshot is not None:
                result.snapshot['meta'].update(attempt_identity)
        summary=new_data.pop('_collection_summary',{})
        ts=_crawl_status.get('started_at') or int(time.time())
        business=tsdb.get_business_repository()
        from services.collection_contracts import STAT_KEYS,nonnegative_int
        for video in all_videos:
            guard.assert_held()
            row=dict(video)
            source=row.pop('_source',None) or 'unknown'
            preserve=row.pop('_preserve_tier',False)
            row.setdefault('first_seen',ts)
            # Reused official samples are metadata only. Never invent a fresh point.
            real=(row.get('metrics_source')=='bilibili_stat'
                  and all(nonnegative_int(row.get(k)) is not None for k in STAT_KEYS.values())
                  and ts<=row.get('observed_at',0)<=int(time.time()))
            if trigger=='startup' or (result is not None and not real):
                if row.get('tags'):
                    row['_tag_ts'] = ts
                business.register_video_metadata({**row,'source':source},new_tier=row.get('observe_tier','warm'))
            elif preserve:
                business.record_video(row,ts=ts,source=source,preserve_tier=True)
                records_written+=1
            else:
                tsdb.record_video(row,ts,source)
                records_written+=1
        if trigger!='startup':
            guard.assert_held()
            tsdb.record_words(new_data.get('danmaku_words',[]),ts)
            tsdb.refresh_observe_tiers()
        guard.assert_held()
        if result is not None:
            get_collection_repository().publish_generation(new_data,result,guard=guard,
                mode=mode, trigger=trigger, slot_id=slot_id, crawl_run_id=run_id, audit=archive)
            summary['potential_archive'] = archive
        else:
            persist_data({k:v for k,v in new_data.items() if not k.startswith('_')})
        if review is not None:
            from services.meme_publication import get_meme_review_service
            mode_tags = os.getenv('MEME_TAG_BOARD', 'off')
            if mode_tags in ('active','shadow'):
                from config import KICHU_TIDS_WITH_PARENT
                from collectors.bilibili import is_useless_tag
                from services.meme_tags import tag_snapshot, midnight, DAY
                cutoff = int(time.time())
                try:
                    snapshot = tag_snapshot(business.meme_tag_rows(
                        KICHU_TIDS_WITH_PARENT, midnight(cutoff)-6*DAY, cutoff), cutoff, is_useless_tag)
                except Exception as exc:
                    # A failed auxiliary query must not suppress the materials publication.
                    logger.warning('热梗标签快照失败，保留原有发布: %s', type(exc).__name__)
                    snapshot = dict(complete=False, evidence_complete=False, evidence=[],
                                    cards=[], source_status='tag_snapshot_failed')
                if mode_tags == 'active':
                    review['context']['legacy_hot'] = review['boards']['hot_memes']
                    review['boards']['hot_memes'] = snapshot
                elif snapshot.get('meta'):
                    review['context']['shadow_tags'] = snapshot
            get_meme_review_service().ingest(str(run_id), review['boards'], int(time.time()), review['context'])
        tsdb.finish_crawl_run(run_id,'success',dict(summary,mode='startup_no_obs' if trigger=='startup' else summary.get('mode','legacy'),
                                                  videos_registered=len(all_videos),videos_recorded=records_written))
        collection_status.full_phase('success', trigger)
        _crawl_status['last_finished_at']=int(time.time())
    except Exception as error:
        collection_status.full_phase('failed', trigger, type(error).__name__)
        _crawl_status['last_error']=str(error)
        if mode in ('shadow','official'):
            from services.collection_contracts import PotentialResult
            failed=dict(attempt_identity,finished_at=int(time.time()),outcome='error',error_code='pipeline_exception')
            try:
                guard.assert_held()
                get_collection_repository().publish_generation({},PotentialResult(None,[],failed),guard=guard,mode=mode)
            except Exception as publication_error:
                logger.warning('Failed-attempt publication unavailable: %s',type(publication_error).__name__)
        if run_id is not None:
            try: tsdb.finish_crawl_run(run_id,'failed',{'error':type(error).__name__, 'potential_archive':archive})
            except Exception: pass
        raise
    finally:
        if records_written:
            try: _radar_observations_changed()
            except Exception as error: logger.warning('Radar revision failed: %s',type(error).__name__)
        _crawl_status['crawling']=False
        guard.release()


def _crawl_job_live(trigger='manual',*,guard):
    from storage.cache import set_live_cache,invalidate_live_cache
    try:
        new_data=_collect_round()
        merged={k:v for k,v in new_data.items() if not k.startswith('_')
                and (v or k in ('potential_v2_snapshot','potential_v2_attempt'))}
        guard.assert_held()
        set_live_cache(merged)
        _crawl_status['last_finished_at']=int(time.time())
    except Exception as error:
        _crawl_status['last_error']=str(error)
        invalidate_live_cache()
        raise
    finally:
        _crawl_status['crawling']=False
        guard.release()


def run_observe_job():
    """每半小时限时观测榜单、分级及雷达参考视频，不更新看板内容。

    与全量抓取的差异：不发现新视频、不抓弹幕/评论，只记录已知视频的指标变化。
    观测对象由 A4 分级策略给出（hot每小时/warm每天/cold停测），成本有恒定上界。
    """
    from collectors.collection_context import measure_observation
    with measure_observation() as costs:
        return _observe_slice(costs)


def _observe_slice(costs):
    from collectors.bilibili import fetch_video_detail, fetch_online_count, _online_breaker_open, _online_pacing
    from jobs.followup_jobs import run_slice
    if observation_queue.full_pending():
        return
    deadline = time.monotonic() + observation_queue.OBSERVE_BUDGET_SECONDS
    guard = try_acquire_lock('observe')
    if guard is None:
        print('[观测] 全量抓取进行中，跳过本轮')
        return
    run_id = None
    progress = {}
    try:
        targets = tsdb.get_observation_targets(hot_limit=OBSERVE_HOT_LIMIT)
        # 方案A：榜单视频（鬼畜榜/热门视频）强制纳入观测，无论 A4 分级如何。
        # 榜单 bvid 在前、去重保序，避免用户可见视频的折线图因分级降级而停更。
        ranked = _get_rank_bvids()
        from jobs.official_ranking_jobs import select_observation_targets
        limit = load_collection_policy(os.environ).observe_limit
        targets = select_observation_targets(ranked, targets, limit=limit)
        # Shared hot-tier coverage can contain fewer than 200 eligible ghost
        # videos. A stable reference quota prevents a permanently empty baseline.
        # Reference-only targets need complete stats, not extra online requests.
        from storage.repositories.radar import get_radar_repository
        repository = get_radar_repository()
        reference_only = set()
        if repository is not None:
            try:
                references = repository.reference_observation_targets(int(time.time()))
                reference_only = set(references)-set(targets)
                targets = list(dict.fromkeys(targets+references))
            except Exception as error:
                logger.warning('雷达参考观测目标读取失败，保留常规观测: %s', type(error).__name__)
        state = observation_queue.read_observe_state()
        eligible = set(targets)
        failures = {key: value for key, value in state.get('failures', {}).items() if key in eligible}
        ts = int(time.time())
        ready = [key for key in targets if failures.get(key, {}).get('next_retry_at', 0) <= ts]
        pending = observation_queue.fair_targets(ready, ranked, state)
        def extra(stop):
            # A resumed queue can be much smaller than the complete candidate list.
            # Count actual HTTP, including radar, retries and concurrent viewers.
            occupied = max(costs['detail_attempts'] + costs['online_attempts'],
                           costs.get('ordinary_processed', 0))
            return run_slice(guard, run_id, deadline=deadline, limit=limit, occupied=occupied,
                             protected=eligible, failures=state.get('failures', {}) | failures,
                             ordinary_stop=stop, costs=costs)

        if not pending:
            phase = 'cooldown' if failures else 'empty'
            collection_status.publish_observation(collection_status.observation(phase, cooldown=len(failures)))
            run_id = tsdb.begin_crawl_run('observe')
            summary = extra(None)
            tsdb.finish_crawl_run(run_id, 'success', {'ordinary': phase, 'followups': summary})
            return
        ranked = set(ranked)
        run_id = tsdb.begin_crawl_run('observe')
        observed = failed = 0
        reason = None
        progress = collection_status.observation('running', remaining=len(pending), cooldown=len(failures))
        collection_status.publish_observation(progress)
        costs.update(ordinary_seconds=0.0, radar_seconds=0.0)
        for index, bvid in enumerate(pending):
            if observation_queue.full_pending():
                reason = 'full_pending'
                break
            if time.monotonic() >= deadline:
                reason = 'time_budget'
                break
            step_start = time.monotonic()
            metrics = None
            error_name = None
            try:
                detail = fetch_video_detail(bvid)
                _online_pacing()
                if not detail:
                    raise ValueError('missing detail')
                stat = detail.get('stat', {})
                observed_at = int(time.time())
                cid = detail.get('cid')
                online = None
                online_precision = None
                if cid and bvid not in reference_only and not _online_breaker_open():
                    online, online_precision, online_display = fetch_online_count(bvid, cid)
                    _online_pacing()
                else:
                    online_display = None
                metrics = {
                    'views': stat.get('view'),
                    'likes': stat.get('like'),
                    'coins': stat.get('coin'),
                    'favorites': stat.get('favorite'),
                    'shares': stat.get('share'),
                    'comments': stat.get('reply'),
                    'danmaku': stat.get('danmaku'),
                    'online_count': online,
                    'online_precision': online_precision,
                    'online_display': online_display,
                    'online_observed_at': int(time.time()) if online is not None else None,
                    'observed_at': observed_at,
                    'metrics_source': 'bilibili_stat' if all(stat.get(k) is not None for k in
                        ('view', 'like', 'coin', 'favorite', 'share', 'reply', 'danmaku')) else 'legacy_unknown',
                }
            except Exception as error:
                error_name = type(error).__name__
            with guard.publication_connection() as connection:
                if metrics is not None:
                    try:
                        with connection.begin_nested():
                            tsdb.record_obs(bvid, ts, metrics, connection=connection)
                    except Exception as error:
                        error_name = type(error).__name__
                if error_name:
                    failed += 1
                    observation_queue.failed_target(failures, bvid, int(time.time()), error_name)
                    logger.warning('视频观测失败 %s: %s', bvid, error_name)
                else:
                    observed += 1
                    failures.pop(bvid, None)
                checkpoint = collection_status.observation(
                    'running', observed, failed, len(pending) - index - 1, len(failures))
                StateRepository.save_setting_on(connection, collection_status.OBSERVE, checkpoint, checkpoint['updated_at'])
                StateRepository.save_setting_on(connection, observation_queue.OBSERVE_STATE_KEY, {
                    'queue': pending[index + 1:], 'failures': failures,
                    'next_lane': 1 if bvid in ranked else 0,
                }, int(time.time()))
            costs['radar_seconds' if bvid in reference_only else 'ordinary_seconds'] += time.monotonic()-step_start
            progress = checkpoint
        guard.assert_held()
        if observed:
            _radar_observations_changed()
        retired = tsdb.refresh_observe_tiers() if not reason else None
        status = 'success'
        if reason:
            status = 'deferred'
        elif failed:
            status = 'partial' if observed else 'failed'
        costs['ordinary_processed'] = observed + failed
        summary = extra(reason or ('ordinary_failure' if failed else None))
        tsdb.finish_crawl_run(run_id, status, {
            'followups': summary, 'targets': len(targets), 'reference_only': len(reference_only),
            'ordinary_targets': len(targets) - len(reference_only), 'observed': observed,
            'failed': failed, 'deferred_reason': reason, 'retired_to_cold': retired,
        })
        collection_status.publish_observation(collection_status.observation(
            status, observed, failed, progress['remaining'], len(failures), reason))
    except CollectionLockLost:
        logger.exception('观测锁失效，本轮停止写入')
    except Exception as error:
        logger.exception('观测中断，保留最近一次已提交的进度')
        if run_id is not None:
            guard.assert_held()
            tsdb.finish_crawl_run(run_id, 'failed', {'error': type(error).__name__})
        collection_status.publish_observation({**progress, 'phase': 'failed',
                                               'updated_at': int(time.time()), 'reason': type(error).__name__})
    finally:
        guard.release()


# ─── 调度层包装函数（供 scheduler.py 调用）─────────────────────────

def run_analysis_job(trigger='scheduled'):
    """UP 主动态分析的调度入口（定时任务调用）。

    从 PostgreSQL 读取 enabled UP 列表，调用 start_analysis 异步执行。
    start_analysis 内部有 _analysis_lock 互斥，与手动触发"刷新动态"按钮共用。
    """
    try:
        # 复用 tracked_ups.py 的 repository-backed 读取逻辑。
        from storage.tracked_ups import load_tracked_list
        tracked = load_tracked_list()
        if not tracked or not tracked.get('ups'):
            logger.warning('[UP分析] 名单为空，跳过本次分析')
            return False

        enabled_ups = [up for up in tracked['ups'] if up.get('enabled', True)]
        if not enabled_ups:
            logger.warning('[UP分析] 无启用的UP主，跳过本次分析')
            return False

        logger.info(f'[UP分析] 启动（trigger={trigger}, {len(enabled_ups)} UPs）')
        from jobs.up_trends_jobs import start_analysis
        task_id = start_analysis(enabled_ups, requested_by=f'system:{trigger}')

        if task_id is None:
            logger.info('[UP分析] 已有分析任务在跑，跳过')
            return False

        logger.info(f'[UP分析] 任务已启动 task_id={task_id}')
        return True
    except Exception as e:
        logger.error(f'[UP分析] 启动失败: {e}', exc_info=True)
        return False


def _run_with_retry(job_func, trigger, max_attempts):
    """通用失败重试包装。

    job_func 执行失败后，延迟 RETRY_DELAY_MINUTES 分钟重试，最多 max_attempts 次。
    重试期间 sleep 不占用 GIL（time.sleep 释放 GIL）。
    """
    import time as _time

    for attempt in range(1, max_attempts + 2):  # 1 次初始 + max_attempts 次重试
        try:
            job_func(trigger)
            if attempt > 1:
                logger.info(f'[重试] 第 {attempt-1} 次重试成功')
            return  # 成功则退出
        except Exception as e:
            if attempt <= max_attempts:
                logger.warning(f'[重试] 第 {attempt}/{max_attempts} 次失败: {e}，'
                             f'{RETRY_DELAY_MINUTES} 分钟后重试')
                _time.sleep(RETRY_DELAY_MINUTES * 60)
            else:
                logger.error(f'[重试] 已达上限 {max_attempts} 次，放弃: {e}', exc_info=True)


def fetch_with_backoff(fetch_func, *args, **kwargs):
    """412 限流指数退避包装（供 collectors 层调用）。

    捕获 HTTP 412 时按 RETRY_BACKOFF_BASE × 2^n 指数退避，最多 3 次。
    超过重试上限则返回 None，由调用方跳过该请求。

    用法：
        data = fetch_with_backoff(fetch_video_detail, bvid)
        if data is None:
            continue  # 跳过此视频
    """
    import time as _time

    for n in range(3):
        try:
            return fetch_func(*args, **kwargs)
        except Exception as e:
            # 检查是否为 412 限流（requests.HTTPError 或带 412 字样的异常）
            is_412 = ('412' in str(e) or 'Precondition' in str(e)
                      or (hasattr(e, 'response') and e.response is not None
                          and getattr(e.response, 'status_code', None) == 412))
            if not is_412:
                raise  # 非 412 异常直接抛出

            delay = RETRY_BACKOFF_BASE * (2 ** n)
            logger.warning(f'[412限流] 第 {n+1}/3 次退避 {delay:.1f}s: {e}')
            _time.sleep(delay)

    logger.warning(f'[412限流] 已达 3 次上限，跳过此请求')
    return None
