"""V1 archive contracts, on an isolated PostgreSQL database."""
from copy import deepcopy
import time
from uuid import uuid4

import pytest
from sqlalchemy import func, select, text

from tests.collection_samples import NOW, raw_video
from tests.test_potential_selection import run, video


@pytest.fixture(autouse=True)
def frozen_clock(monkeypatch):
    monkeypatch.setattr(time, 'time', lambda: NOW)
    monkeypatch.setenv('KICHU_POTENTIAL_ARCHIVE_ENABLED', '1')
    monkeypatch.delenv('KICHU_PUBLIC_STRICT_POTENTIAL', raising=False)


def batch(n=35, partial=False):
    result, _ = run([video(bvid=f'BV{i:010d}') for i in reversed(range(n))],
                    online=(50, 'exact', '50'), partial=partial)
    result.attempt['attempt_id'] = uuid4().hex
    result.snapshot['meta'].update(result.attempt)
    return result


def publish(runtime, result, trigger='scheduled', mode='official', slot=NOW):
    guard = runtime.collection_lock.try_acquire(trigger=trigger)
    audit = {}
    try:
        runtime.collection_state.publish_generation(
            {}, result, guard=guard, mode=mode, trigger=trigger,
            slot_id=slot if trigger == 'scheduled' else None, audit=audit)
    finally:
        guard.release()
    return audit


def test_full_pool_and_public_prefix_replay(postgres_runtime, monkeypatch):
    from storage.models import potential_candidates, potential_scores
    from storage.repositories.potential_archive import replay_v1
    from utils import scorer
    result = batch()
    result.evaluated[0]['private_cookie'] = 'never archive'
    original = deepcopy(result.snapshot)
    audit = publish(postgres_runtime, result)
    assert audit['status'] == 'archived' and audit['eligible']
    assert original == postgres_runtime.state.load_dashboard()['potential_v2_snapshot']
    assert len(original['items']) == 30
    assert [v['bvid'] for v in original['items']] == [f'BV{i:010d}' for i in range(30)]
    monkeypatch.setattr(scorer, 'ONLINE_INDEX_THRESHOLD', 9999)
    monkeypatch.setattr(scorer, 'ONLINE_FACTOR_BASE', 0)
    with postgres_runtime.sessions.begin() as session:
        rows = session.execute(select(potential_candidates.c.inputs)).scalars().all()
        assert len(rows) == 35
        assert all('private_cookie' not in r and 'potential_score' not in r for r in rows)
        check = replay_v1(session, audit['batch_id'])
        assert check['matched'] and check['count'] == 35 and check['public_count'] == 30
        # Owner-only corruption must be detected even outside the displayed 30.
        session.execute(potential_scores.update().where(potential_scores.c.rank == 35).values(score=999))
        assert not replay_v1(session, audit['batch_id'])['matched']
        monkeypatch.setattr(scorer, 'calc_trend_score', lambda *a, **k: 0)
        with pytest.raises(ValueError, match='unavailable'):
            replay_v1(session, audit['batch_id'])


def test_publication_slot_and_attempt_identity(postgres_runtime, monkeypatch):
    from storage.models import potential_batches
    runtime = postgres_runtime
    for index, (result, trigger, mode, reason) in enumerate([
            (batch(2), 'startup', 'official', 'startup'),
            (batch(2), 'manual', 'official', 'manual'),
            (batch(0), 'scheduled', 'official', 'empty'),
            (batch(2, partial=True), 'scheduled', 'official', 'partial'),
            (batch(2), 'scheduled', 'shadow', 'shadow_only')]):
        result.snapshot['meta']['started_at_ns'] = index
        assert reason in publish(runtime, result, trigger, mode)['flags']
    first = batch(2)
    first.snapshot['meta']['started_at_ns'] = 10
    assert publish(runtime, first)['eligible']
    with monkeypatch.context() as delayed:
        delayed.setattr(time, 'time', lambda: NOW + 7200)
        duplicate = publish(runtime, first)
        assert duplicate['status'] == 'existing' and duplicate['published_at'] == NOW
    retry = batch(2)
    retry.snapshot['meta']['started_at_ns'] = 11
    assert 'duplicate_slot' in publish(runtime, retry)['flags']
    assert publish(runtime, first)['status'] == 'superseded'
    assert runtime.state.load_dashboard()['potential_v2_snapshot'] == retry.snapshot
    with runtime.sessions() as session:
        slots = session.execute(select(potential_batches.c.official_slot)).scalars().all()
        assert len(slots) == 7 and slots.count(NOW) == 1


def test_failed_detail_write_rolls_back_archive_only(postgres_runtime, monkeypatch):
    from storage.models import potential_batches, potential_candidates, potential_runs, potential_scores
    from storage.repositories import potential_archive
    result = batch()
    def broken(connection, *args, **kwargs):
        connection.execute(text('SELECT 1 / 0'))
    monkeypatch.setattr(potential_archive, '_insert_scores', broken)
    assert publish(postgres_runtime, result)['status'] == 'missing'
    assert postgres_runtime.state.load_dashboard()['potential_v2_snapshot'] == result.snapshot
    with postgres_runtime.sessions() as session:
        for table in (potential_batches, potential_candidates, potential_runs, potential_scores):
            assert not session.scalar(select(func.count()).select_from(table))
    monkeypatch.setenv('KICHU_POTENTIAL_ARCHIVE_ENABLED', '0')
    assert publish(postgres_runtime, result)['status'] == 'disabled'


@pytest.mark.parametrize('views,expected', [(1499,0), (1500,1), (1000000,1), (1000001,0)])
def test_v1_boundaries(views, expected):
    for h in (24, 72, 168):
        for offset in (-1, 0, 1):
            stats = dict(raw_video()['stat'], view=views, like=views//10)
            result, _ = run([video(stat=stats, pubdate=NOW-h*3600+offset)])
            assert len(result.evaluated) == expected


def test_live_dashboard_and_crawl_audit(client, postgres_runtime, monkeypatch):
    from collectors import bilibili
    from jobs import crawl_jobs
    from services.potential_evidence import projection
    from storage.models import potential_batches, crawl_runs
    from storage.repositories import potential_archive
    from tests.test_collection_generation import context
    monkeypatch.setenv('COLLECTION_RULES_MODE', 'shadow')
    monkeypatch.setenv('KICHU_PUBLIC_STRICT_POTENTIAL', '1')
    rows = [raw_video(f'BV{i:010d}', tid=22) for i in range(36)]
    monkeypatch.setattr(bilibili, 'make_collection_context', lambda *args, **kw: context(rows))
    for name in ('get_hot_memes', 'get_hot_songs', 'get_meme_materials',
                 'get_real_danmaku_words', 'get_golden_comments'):
        monkeypatch.setattr(bilibili, name, lambda *a, **kw: [])

    def full():
        crawl_jobs.mark_crawling()
        guard = postgres_runtime.collection_lock.try_acquire(trigger='scheduled')
        crawl_jobs._crawl_job_locked('scheduled', guard=guard)
        with postgres_runtime.sessions() as session:
            return session.execute(select(crawl_runs).order_by(crawl_runs.c.id.desc())).mappings().first()

    run_row = full()
    audit = run_row['stats']['potential_archive']
    assert audit['status'] == 'archived'
    public = client.get('/api/dashboard').json['data']
    assert public['potential_meta']['snapshot_id'] == audit['batch_id']
    with postgres_runtime.sessions() as session:
        saved = session.execute(select(potential_batches)).mappings().one()
        assert saved['crawl_run_id'] == run_row['id']
        assert saved['qualified_count'] == 36
        assert saved['public_projection'] == projection(public['hot_videos'])
        assert potential_archive.replay_v1(session, audit['batch_id'])['matched']
    def fail(*args):
        raise RuntimeError('private details')
    monkeypatch.setattr(potential_archive, '_insert_scores', fail)
    retry = full()
    missing = retry['stats']['potential_archive']
    assert retry['status'] == 'success' and missing['status'] == 'missing'
    assert missing['slot_id'] == audit['slot_id'] and missing['error'] == 'RuntimeError'
    assert 'private details' not in str(missing)
    assert postgres_runtime.state.load_dashboard()['potential_v2_snapshot']['meta']['snapshot_id'] == missing['batch_id']


def test_actual_smoothing_inputs_are_frozen(postgres_runtime, monkeypatch):
    from collectors import bilibili
    from services.collection_contracts import DiscoveryResult
    from services.potential_selection import generate_potential
    from storage.models import potential_candidates
    from storage.repositories.potential_archive import replay_v1
    from tests.test_collection_generation import context
    history = [dict(ts=NOW-100+i, online_observed_at=NOW-80+i, online_count=n)
               for i, n in enumerate([99, 5, 10])]
    monkeypatch.setattr(bilibili, 'get_video_obs_trend', lambda *a, **kw: history)
    ctx = context()
    ctx.loaders['online'] = lambda bv, cid: (20 if bv.endswith('1') else None, None, None)
    discovery = DiscoveryResult({'latest': [video(bvid=f'BV{i:010d}') for i in range(4)]},
                                {}, [], dict(outcome='success', started_at=NOW))
    with ctx.activate():
        result = generate_potential(discovery, context=ctx, now=NOW, history=bilibili._smooth_online)
    history.clear()
    audit = publish(postgres_runtime, result)
    assert audit['eligible']
    with postgres_runtime.sessions() as session:
        saved = session.scalars(select(potential_candidates.c.inputs)).all()
        assert {v['online_count'] for v in saved} == {8, 14}
        assert all([p['online_count'] for p in v['history']] == [5, 10] for v in saved)
        assert replay_v1(session, audit['batch_id'])['matched']


def test_slot_is_fixed_across_retries(monkeypatch):
    from jobs import crawl_jobs
    attempts = []
    def crawl(trigger):
        attempts.append(crawl_jobs._crawl_slot.get())
        if len(attempts) == 1:
            monkeypatch.setattr(time, 'time', lambda: NOW+86400)
            raise RuntimeError('retry')
    monkeypatch.setattr(crawl_jobs, '_crawl_once', crawl)
    monkeypatch.setattr(time, 'sleep', lambda seconds: None)
    crawl_jobs.run_crawl_job()
    assert attempts == [crawl_jobs._scheduled_slot(NOW)] * 2
    assert crawl_jobs._crawl_slot.get() is None


def test_lock_loss_rolls_back_publication_and_all_evidence(postgres_runtime, monkeypatch):
    from jobs.collection_lock import CollectionLockLost
    from storage.models import potential_batches
    from storage.repositories import potential_archive
    original = batch(3)
    publish(postgres_runtime, original)
    def lost(*args):
        raise CollectionLockLost()
    newer = batch(4)
    newer.snapshot['meta']['started_at_ns'] = 2
    monkeypatch.setattr(potential_archive, '_insert_scores', lost)
    with pytest.raises(CollectionLockLost):
        publish(postgres_runtime, newer)
    assert postgres_runtime.state.load_dashboard()['potential_v2_snapshot'] == original.snapshot
    with postgres_runtime.sessions() as session:
        assert session.scalar(select(func.count()).select_from(potential_batches)) == 1


def test_quality_and_idempotency(postgres_runtime):
    from storage.repositories.potential_archive import replay_v1
    result = batch(4)
    for v in result.evaluated:
        v['observed_at'] = NOW - 1801
    audit = publish(postgres_runtime, result)
    assert not audit['eligible'] and 'stale_start' in audit['flags']
    result.evidence['components'][result.evaluated[0]['bvid']]['heat'] = -1
    assert publish(postgres_runtime, result)['status'] == 'missing'
    with postgres_runtime.sessions() as session:
        assert replay_v1(session, audit['batch_id'])['matched']
        with pytest.raises(ValueError, match='unavailable'):
            replay_v1(session, 'unarchived')


def test_manual_live_refresh_does_not_publish(postgres_runtime, monkeypatch):
    from jobs import crawl_jobs
    from storage.models import potential_batches
    result = batch()
    monkeypatch.setattr(crawl_jobs, '_collect_round', lambda: {
        '_potential_result': result, 'potential_v2_snapshot': result.snapshot})
    monkeypatch.setattr('storage.cache.set_live_cache', lambda data: None)
    guard = postgres_runtime.collection_lock.try_acquire(trigger='manual')
    crawl_jobs._crawl_job_live(guard=guard)
    with postgres_runtime.sessions() as session:
        assert not session.scalar(select(func.count()).select_from(potential_batches))


def test_large_mixed_pool_degraded_online_and_real_rank_order(postgres_runtime):
    from storage.repositories.potential_archive import replay_v1
    from storage.models import potential_scores
    rows = [video(bvid=f'BV{i:010d}', pubdate=NOW-60*i,
                  stat=dict(raw_video()['stat'], view=1500+i*10, share=i))
            for i in range(400)]
    result, _ = run(rows[::-1], online=(17, 'exact', '17'))
    assert len(result.evaluated) == 400
    assert len({v['potential_score'] for v in result.evaluated}) > 100
    audit = publish(postgres_runtime, result)
    assert audit['eligible']
    with postgres_runtime.sessions() as session:
        parts = session.scalars(select(potential_scores.c.components)).all()
        assert len(parts) == 400 and all(not p['online_reliable'] for p in parts)
        assert all(p['online_factor'] == 1 for p in parts)
        assert replay_v1(session, audit['batch_id']) == dict(
            matched=True, count=400, public_count=30, public_match=True)
