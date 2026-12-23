"""P0 A3. No external requests or real video identifiers."""
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select, func

from tests.collection_samples import NOW
from tests.test_potential_archive import batch, publish, frozen_clock

HOUR = 3600


def point(hours, views=20000, **kwargs):
    return dict(dict(ts=NOW+hours*HOUR, observed_at=NOW+hours*HOUR,
                     metrics_source='bilibili_stat', source='ordinary', views=views,
                     likes=1, coins=1, favorites=1, shares=1, comments=1, danmaku=0), **kwargs)


def test_history_and_endpoints():
    from services.followups import history_feature, label
    video = dict(views=10000, observed_at=NOW, pub_date=NOW-20*HOUR)
    for h in (3, 6, 12):
        assert history_feature(video, [point(-h, 4000)])['speed'] == 6000/h
    assert history_feature(video, [point(-4, 2000), point(-8, 4000)])['speed'] == 750
    assert history_feature(video, [point(-6, 10000)])['speed'] == 0
    assert history_feature(video, [point(-6, 11000), point(-4, 2000)])['reason'] == 'counter_reset'
    assert history_feature(video, [point(2), point(-13), point(-2)])['speed'] == 500
    task = dict(t0=NOW, views=10000, published_at=NOW+10, horizon=48,
                due_at=NOW+48*HOUR, opens_at=NOW+46*HOUR, closes_at=NOW+50*HOUR)
    for h in (46, 50):
        assert label(task, [point(h)])['status'] == 'valid'
    assert label(task, [point(46, observed_at=NOW+46*HOUR-1),
                        point(50, observed_at=NOW+50*HOUR+1)])['status'] == 'missing'
    assert label(task, [point(48, coins=-1)])['status'] == 'invalid_stat'
    assert label(task, [point(48, 9000), point(49)])['status'] == 'counter_reset'
    assert label(task, [point(48, 9000), point(49)])['delta'] is None
    assert label(task, [point(47, 80000), point(49, 120000)])['delta'] == 70000
    assert label(task, [point(48, 100001, ts=12), point(48, 100002, ts=11)])['delta'] == 90002
    assert label(task, [])['breakthrough'] is None
    assert label(dict(task, views=100000), [])['breakthrough'] is False
    crossed = label(task, [point(22, 90000), point(45, 100000), point(48, 120000)])
    assert crossed['breakthrough'] and crossed['growth'] == 11
    assert crossed['crossing_seconds'] == [22*HOUR-10, 45*HOUR-10]
    partial = label(task, [point(45, 100001)])
    assert partial['crossing_seconds'] == [None, 45*HOUR-10] and partial['breakthrough'] is None


def test_preselection():
    from services.followups import full_pool_slot
    monday = datetime(2026, 12, 21, tzinfo=timezone(timedelta(hours=8)))
    slots = [monday+timedelta(days=d, hours=h) for d in range(7) for h in (3, 15)]
    chosen = [s for s in slots if full_pool_slot(int(s.timestamp()))]
    assert len(chosen) == 4 and {s.hour for s in chosen} == {3, 15}
    assert any(s.weekday() >= 5 for s in chosen)


def test_seats_frozen_and_startup_excluded(postgres_runtime):
    from storage.models import potential_followups as tasks
    publish(postgres_runtime, batch(), trigger='startup')
    with postgres_runtime.sessions() as s:
        assert not s.scalar(select(func.count()).select_from(tasks))
    result = batch()
    result.snapshot['meta']['started_at_ns'] = 10
    assert publish(postgres_runtime, result)['eligible']
    assert publish(postgres_runtime, result)['status'] == 'existing'
    with postgres_runtime.sessions() as s:
        rows = s.execute(select(tasks)).mappings().all()
    assert len(rows) == 35*3
    for horizon in (12, 24, 48):
        window = [r for r in rows if r['horizon'] == horizon]
        assert sum('top10' in r['reasons'] for r in window) == 10
        assert sum('low5' in r['reasons'] for r in window) == 5
        assert sum(r['priority'] == 0 for r in window) == 10
        assert all(r['lock_at'] == r['closes_at']+900 for r in window)


def test_settle_lock_buffer_late_revision_and_isolation(postgres_runtime):
    from storage.repositories.followups import settle, batch_status
    from storage.models import (potential_followup_observations as samples,
                                potential_labels as labels, video_observations)
    result = batch(1)
    bv = result.evaluated[0]['bvid']
    key = publish(postgres_runtime, result)['batch_id']
    lock_at = NOW + 50*HOUR + 900
    def save(s, h, views, run):
        data = point(h, views)
        s.execute(samples.insert().values(bvid=bv, observed_at=data['observed_at'],
            recorded_at=lock_at if run == 1 else lock_at+1, run_id=run,
            metrics={k: data[k] for k in ('views','likes','coins','favorites','shares','comments','danmaku')}))
    with postgres_runtime.sessions.begin() as s:
        save(s, 46, 20000, 1)
        assert batch_status(s, key, 48, NOW) == 'observing'
        assert settle(s, lock_at-1) == 2
        assert batch_status(s, key, 48, lock_at-1) == 'waiting'
        assert settle(s, lock_at) == 1
        assert batch_status(s, key, 48, lock_at) == 'closed'
        assert settle(s, lock_at) == 0
        save(s, 48, 100000, 2)
        assert settle(s, lock_at+1, batch_id=key) == 1
        assert settle(s, lock_at+1, batch_id=key) == 0
        revisions = s.scalars(select(labels.c.result).where(labels.c.status=='valid')
                              .order_by(labels.c.revision)).all()
        assert [r['delta'] for r in revisions] == [10000, 90000]
        assert [r['breakthrough'] for r in revisions] == [False, True]
        assert not s.scalar(select(func.count()).select_from(video_observations))
    assert postgres_runtime.business.video_observation_trend(bv, 0) == []


def allow_collection(runtime, now):
    from storage.models import potential_followup_budgets as budgets
    with runtime.sessions.begin() as s:
        for i in range(1, 8):
            s.execute(budgets.insert().values(run_id=-i, at=now-i*86400, mode='dry_run', stats={}))


def run_slice(runtime, run_id=1, **options):
    import time
    from jobs.followup_jobs import run_slice
    params = dict(deadline=time.monotonic()+240, limit=200, occupied=0,
                  protected=set(), failures={}, costs={}, ordinary_stop=None)
    with runtime.collection_lock.try_acquire(trigger='observe') as guard:
        return run_slice(guard, run_id, **(params | options))


def test_dry_run_cannot_call_and_window_stays_fixed(postgres_runtime, monkeypatch):
    from collectors import bilibili
    from storage.models import potential_followup_budgets as budgets
    from jobs.observation_queue import full_request, followup_budget
    import time
    assert followup_budget(200, 0, 240) <= 20
    assert followup_budget(100, 0, 240) == 10
    assert followup_budget(200, 195, 240) == 5
    assert followup_budget(200, 4, 11) == 0
    monkeypatch.setenv('KICHU_POTENTIAL_FOLLOWUP_MODE', 'collect')
    monkeypatch.setattr(bilibili, 'fetch_validation_stat', lambda bv: pytest.fail('unexpected HTTP'))
    monkeypatch.setattr(bilibili, '_online_breaker_open', lambda: False)
    publish(postgres_runtime, batch(30))
    monkeypatch.setattr(time, 'time', lambda: NOW+12*HOUR)
    result = run_slice(postgres_runtime)
    assert result['mode'] == 'dry_run' and 0 < result['simulated'] <= 20
    assert result['requested'] == 0 and result['due_bvs'] == 30
    with full_request():
        assert run_slice(postgres_runtime, 2)['stop'] == 'full_pending'
    assert run_slice(postgres_runtime, 3, occupied=200)['simulated'] == 0
    with postgres_runtime.sessions() as s:
        assert s.scalar(select(func.count()).select_from(budgets)) == 3


def test_merge_dedup_cooldown_and_rate_limit(postgres_runtime, monkeypatch):
    import time
    from collectors import bilibili
    from services.collection_contracts import StatSample
    from storage.models import potential_followup_observations, potential_followup_attempts
    from storage.repositories.followups import due_groups, reserve
    monkeypatch.setenv('KICHU_POTENTIAL_FOLLOWUP_MODE', 'collect')
    result = batch(6)
    publish(postgres_runtime, result)
    # One real observation can satisfy two overlapping windows.
    later = batch(6)
    later.snapshot['meta']['started_at_ns'] = 42
    assert publish(postgres_runtime, later, slot=NOW+1)['eligible']
    now = NOW+12*HOUR
    monkeypatch.setattr(time, 'time', lambda: now)
    allow_collection(postgres_runtime, now)
    bvs = [v['bvid'] for v in result.evaluated]
    with postgres_runtime.sessions.begin() as s:
        groups = due_groups(s, now)
        assert len(groups[bvs[0]]) == 2
        # Simulate process termination after the durable claim, before completion.
        assert reserve(s, bvs[0], 15, groups[bvs[0]], now) is None
    calls = []
    def fetch(bv):
        calls.append(bv)
        if len(calls) == 2:
            return 'rate_limited', None
        metrics = {k: 42 for k in ('likes','coins','favorites','shares','comments','danmaku')}
        return 'success', StatSample(dict(metrics, views=50000), 'view', now)
    monkeypatch.setattr(bilibili, 'fetch_validation_stat', fetch)
    monkeypatch.setattr(bilibili, '_online_pacing', lambda: None)
    monkeypatch.setattr(bilibili, '_online_breaker_open', lambda: False)
    summary = run_slice(postgres_runtime, 16, protected={bvs[1]},
                        failures={bvs[2]: {'next_retry_at': now+60}})
    assert calls == bvs[3:5] and summary['saved'] == 1 and summary['stop'] == 'rate_limited'
    assert run_slice(postgres_runtime, 17)['requested'] == 0
    with postgres_runtime.sessions() as s:
        assert s.scalar(select(func.count()).select_from(potential_followup_observations)) == 1
        assert bvs[3] not in due_groups(s, now)
        assert s.scalar(select(func.count()).select_from(potential_followup_attempts)) == 5
    assert not postgres_runtime.business.video_observation_trend(bvs[3], 0)


def test_real_observe_resume_does_not_hide_due_targets(postgres_runtime, monkeypatch):
    from collectors import bilibili
    from jobs import crawl_jobs, observation_queue
    from storage.models import crawl_runs
    import time
    result = batch(4)
    publish(postgres_runtime, result)
    bvs = [v['bvid'] for v in result.evaluated]
    now = NOW+24*HOUR
    monkeypatch.setattr(time, 'time', lambda: now)
    monkeypatch.setenv('KICHU_POTENTIAL_FOLLOWUP_MODE', 'collect')
    allow_collection(postgres_runtime, now)
    postgres_runtime.state.save_setting(observation_queue.OBSERVE_STATE_KEY, {'queue':[bvs[0]]}, now)
    postgres_runtime.business.register_video_metadata(dict(bvid=bvs[0], first_seen=NOW))
    monkeypatch.setattr(crawl_jobs, '_get_rank_bvids', lambda: [bvs[0]])
    monkeypatch.setattr(crawl_jobs.tsdb, 'get_observation_targets', lambda **kw: [])
    monkeypatch.setattr(crawl_jobs, '_radar_observations_changed', lambda: None)
    monkeypatch.setattr(postgres_runtime.radar, 'reference_observation_targets', lambda ts: [bvs[1]] + [f'ref-{i}' for i in range(438)])
    monkeypatch.setattr(bilibili, '_online_pacing', lambda: None)
    monkeypatch.setattr(bilibili, '_online_breaker_open', lambda: False)
    calls = []
    from tests.collection_samples import raw_video
    monkeypatch.setattr(bilibili, 'fetch_video_detail', lambda bv: calls.append(bv) or raw_video(bv))
    monkeypatch.setattr(bilibili, 'fetch_online_count', lambda bv,cid: (20,'exact','20'))
    monkeypatch.setattr(bilibili, 'fetch_validation_stat', lambda bv: calls.append(bv) or ('unknown', None))
    crawl_jobs.run_observe_job()
    assert calls == [bvs[0], bvs[2], bvs[3]]
    with postgres_runtime.sessions() as s:
        stats = s.scalar(select(crawl_runs.c.stats))
        assert stats['followups']['requested'] == 2 and stats['followups']['due_bvs'] == 3
        assert stats['targets'] == 440 and stats['followups']['occupied'] == 1
    assert postgres_runtime.state.load_setting(observation_queue.OBSERVE_STATE_KEY)['queue'] == []


def test_normal_observations_and_revisions(postgres_runtime, monkeypatch):
    import time
    from jobs.followup_jobs import run_settlement
    from storage.models import potential_labels as labels, potential_followups as tasks
    from storage.repositories.followups import due_groups
    result = batch(1)
    bv = result.evaluated[0]['bvid']
    publish(postgres_runtime, result)
    postgres_runtime.business.register_video_metadata(dict(bvid=bv, first_seen=NOW))
    def record(hour, value):
        data = point(hour, value)
        ts = data.pop('ts')
        postgres_runtime.business.record_observation(bv, ts, data)
    record(11, 13000)
    with postgres_runtime.sessions() as s:
        assert not due_groups(s, NOW+11*HOUR)
    now = NOW+13*HOUR+900
    monkeypatch.setattr(time, 'time', lambda: now)
    with postgres_runtime.sessions.begin() as s:
        s.execute(select(tasks).with_for_update())
        assert run_settlement() == 0
    assert run_settlement() == 1
    record(12, 15000)
    now += HOUR
    assert run_settlement() == 1
    with postgres_runtime.sessions() as s:
        outcomes = s.scalars(select(labels.c.result).order_by(labels.c.revision)).all()
        assert [r['delta'] for r in outcomes] == [3000, 5000]
        assert all(r['endpoint']['source'] == 'ordinary' for r in outcomes)


def test_no_more_requests_after_rate_limit_or_when_switched_off(postgres_runtime, monkeypatch):
    from collectors import bilibili
    from collectors.collection_context import measure_observation
    from tests.collection_samples import raw_video
    import time
    result = batch(4)
    publish(postgres_runtime, result)
    now = NOW+48*HOUR
    monkeypatch.setattr(time, 'time', lambda: now)
    monkeypatch.setattr(bilibili, 'get_headers', lambda: {})
    monkeypatch.setattr(bilibili, '_online_breaker_open', lambda: False)
    monkeypatch.setattr(bilibili, '_online_pacing', lambda: None)
    monkeypatch.setattr(time, 'sleep', lambda _: None)
    allow_collection(postgres_runtime, now)
    calls = []
    class Response:
        status_code = 412
        def raise_for_status(self):
            return None
        def json(self):
            return {'code':0, 'data':raw_video()}
    def stub(*args, **kwargs):
        calls.append(kwargs)
        return Response()
    monkeypatch.setattr(bilibili.requests, 'get', stub)
    with measure_observation() as costs:
        bilibili.fetch_video_detail('ordinary')
    assert costs['rate_limited'] and costs['retries'] == 2
    calls.clear()
    monkeypatch.setenv('KICHU_POTENTIAL_FOLLOWUP_MODE', 'off')
    assert run_slice(postgres_runtime)['mode'] == 'off'
    monkeypatch.setenv('KICHU_POTENTIAL_FOLLOWUP_MODE', 'collect')
    assert run_slice(postgres_runtime, 2, costs=costs)['requested'] == 0
    assert run_slice(postgres_runtime, 3, deadline=time.monotonic()+5)['requested'] == 0
    assert not calls
    assert run_slice(postgres_runtime, 4)['stop'] == 'rate_limited'
    assert len(calls) == 1 and calls[0]['allow_redirects'] is False
    Response.status_code = 200
    assert bilibili.fetch_validation_stat('other')[0] == 'invalid_stat'
    assert bilibili.fetch_validation_stat(raw_video()['bvid'])[0] == 'success'


def test_fixed_low_five_and_seven_day_gate(postgres_runtime):
    from storage.repositories.followups import rehearsal_complete
    from storage.models import potential_followup_budgets as budgets
    from services.followups import plan_tasks
    rows = batch(30).evaluated
    for i in range(10):
        rows[i]['views'] = 120000
    selected = plan_tasks('fixed', NOW, NOW, rows, {})
    fixed = [r for r in selected if r['horizon']==48 and r['priority']==0]
    assert [r['plan']['rank'] for r in fixed] == list(range(1, 16))
    with postgres_runtime.sessions.begin() as s:
        for d in (0, 1, 2, 3, 4, 5, 7):
            s.execute(budgets.insert().values(run_id=d+1, at=NOW+d*86400, mode='dry_run', stats={}))
        assert not rehearsal_complete(s, NOW+7*86400)
        s.execute(budgets.insert().values(run_id=7, at=NOW+6*86400, mode='dry_run', stats={}))
        assert not rehearsal_complete(s, NOW+7*86400-1)
        assert rehearsal_complete(s, NOW+7*86400)
