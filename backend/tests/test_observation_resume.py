from contextlib import ExitStack

import pytest

from collectors import bilibili
from jobs import crawl_jobs, observation_queue


@pytest.fixture
def targets(postgres_runtime, monkeypatch):
    monkeypatch.setattr(crawl_jobs, '_get_rank_bvids', lambda: ['r1', 'r2'])
    monkeypatch.setattr(crawl_jobs.tsdb, 'get_observation_targets', lambda **_: ['b1', 'b2'])
    monkeypatch.setattr('storage.repositories.radar.get_radar_repository', lambda: None)
    monkeypatch.setattr(bilibili, '_online_pacing', lambda: None)
    for bvid in ['r1', 'r2', 'b1', 'b2']:
        postgres_runtime.business.register_video_metadata({'bvid': bvid, 'first_seen': 1})
    return postgres_runtime


@pytest.mark.parametrize('interrupt', ['full', 'budget'])
def test_checkpoint_resumes_remaining_targets_after_interrupt(targets, monkeypatch, interrupt):
    calls = []
    with ExitStack() as requests:
        def detail(bvid):
            calls.append(bvid)
            if len(calls) == 1 and interrupt == 'full':
                requests.enter_context(observation_queue.full_request())
            return {'stat': {'view': 123}}

        monkeypatch.setattr(bilibili, 'fetch_video_detail', detail)
        if interrupt == 'budget':
            # Isolate the slice clock from SQLAlchemy and the rest of the process.
            from types import SimpleNamespace
            monkeypatch.setattr(crawl_jobs, 'time', SimpleNamespace(
                time=crawl_jobs.time.time, monotonic=lambda: 241 if calls else 0))
        crawl_jobs.run_observe_job()
        assert calls == ['r1']
        summary = targets.state.load_setting('collection.observation_summary')
        assert (summary['phase'], summary['observed'], summary['remaining']) == ('deferred', 1, 3)
        assert summary['reason'] == ('full_pending' if interrupt == 'full' else 'time_budget')
        assert targets.state.load_setting(observation_queue.OBSERVE_STATE_KEY)['queue'] == ['b1', 'r2', 'b2']
    crawl_jobs.run_observe_job()
    assert calls == ['r1', 'b1', 'r2', 'b2']


def test_failure_cools_down_without_blocking_other_videos(targets, monkeypatch):
    calls = []

    def detail(bvid):
        calls.append(bvid)
        return None if bvid == 'r1' else {'stat': {'view': 123}}

    monkeypatch.setattr(bilibili, 'fetch_video_detail', detail)
    crawl_jobs.run_observe_job()
    assert calls == ['r1', 'b1', 'r2', 'b2']
    state = targets.state.load_setting(observation_queue.OBSERVE_STATE_KEY)
    assert state['failures']['r1']['count'] == 1
    calls.clear()
    crawl_jobs.run_observe_job()
    assert 'r1' not in calls and set(calls) == {'r2', 'b1', 'b2'}
    state['failures']['r1']['next_retry_at'] = 0
    targets.state.save_setting(observation_queue.OBSERVE_STATE_KEY, state, 1)
    monkeypatch.setattr(bilibili, 'fetch_video_detail', lambda _: {'stat': {'view': 123}})
    crawl_jobs.run_observe_job()
    assert targets.state.load_setting(observation_queue.OBSERVE_STATE_KEY)['failures'] == {}


def test_manual_refresh_and_observation_share_database_lock(targets, monkeypatch):
    with targets.collection_lock.try_acquire(trigger='manual'):
        monkeypatch.setattr(bilibili, 'fetch_video_detail', lambda _: pytest.fail('concurrent observation'))
        assert crawl_jobs.try_acquire_lock('full') is None
        crawl_jobs.run_observe_job()
    assert targets.state.load_setting(observation_queue.OBSERVE_STATE_KEY) is None

def test_failed_checkpoint_rolls_back_observation(targets, monkeypatch):
    from sqlalchemy import func, select
    from storage.models import video_observations

    monkeypatch.setattr(bilibili, 'fetch_video_detail', lambda _: {'stat': {'view': 123}})

    def fail_checkpoint(*args):
        raise RuntimeError('checkpoint unavailable')

    monkeypatch.setattr(crawl_jobs.StateRepository, 'save_setting_on', fail_checkpoint)
    crawl_jobs.run_observe_job()
    with targets.sessions() as session:
        assert session.scalar(select(func.count()).select_from(video_observations)) == 0
    assert targets.state.load_setting(observation_queue.OBSERVE_STATE_KEY) is None
