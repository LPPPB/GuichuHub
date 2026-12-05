def test_overview_keeps_zero_and_missing_separate(postgres_runtime):
    from datetime import datetime
    from services.admin_overview import ZONE, overview
    from storage.models import crawl_runs

    now = int(datetime(2026, 12, 5, 12, tzinfo=ZONE).timestamp())
    with postgres_runtime.sessions.begin() as session:
        session.execute(crawl_runs.insert().values(started_at=now-60, finished_at=now,
                        trigger_source='scheduled', status='success', stats={'videos_registered': 0}))
        result = overview(session, 'test-admin', now)
    assert result['days'][-1] == dict(day='2026-12-05', registered=0, observed=None, incomplete=False)
    assert len(result['days']) == 7 and result['days'][0]['registered'] is None
    assert result['unavailable'] == []
    assert result['latest']['status'] == 'success'
