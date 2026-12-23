"""Single-version dashboard against real archive tables."""
from sqlalchemy import select

from storage.models import crawl_runs, potential_labels as labels, potential_followups as tasks
from tests.test_potential_archive import batch, publish, frozen_clock, NOW


def test_admin_contract(client, postgres_runtime, monkeypatch):
    import app
    path = '/api/admin/potential/batches'
    monkeypatch.setattr(app, '_is_admin', lambda: False)
    assert client.get(path).status_code == 403
    monkeypatch.setattr(app, '_is_admin', lambda: True)
    monkeypatch.setitem(app.app.config, 'OVERVIEW_SESSIONS', postgres_runtime.sessions)
    assert client.get(path + '?offset=-1').status_code == 400
    assert client.get(path + '/unknown/items?horizon=13').status_code == 400
    assert client.get(path + '/unknown/items').status_code == 404
    audit = publish(postgres_runtime, batch(12), trigger='startup')
    result = client.get(path + '/' + audit['batch_id'] + '/items')
    assert 'no-store' in result.headers['Cache-Control']
    data = result.json['data']
    assert data['state'] == 'unavailable' and data['diagnostics'] is None
    assert data['replay']['matched'] and len(data['items']) == 12


def test_retry_does_not_erase_gap(postgres_runtime):
    from analytics.potential_quality import overview
    with postgres_runtime.sessions.begin() as db:
        slot = next(s['slot'] for s in overview(db, NOW)['slots'] if s['slot'] < NOW)
        for status in ('missing', 'no_snapshot', 'no_snapshot'):
            db.execute(crawl_runs.insert().values(started_at=slot, status='success',
                       stats={'potential_archive': {'slot_id': slot, 'status': status}}))
        result = overview(db, NOW)
        assert len(result['slots']) == 14
        row, = [s for s in result['slots'] if s['slot'] == slot]
        assert row['gap'] and len(row['attempts']) == 3


def test_missing_seats_revisions_and_replay(postgres_runtime, monkeypatch):
    from analytics.potential_quality import report
    from services import potential_evidence
    from analytics.potential_quality import overview
    with postgres_runtime.sessions.begin() as db:
        slot = next(s['slot'] for s in overview(db, NOW)['slots'] if s['slot'] < NOW)
    key = publish(postgres_runtime, batch(12), slot=slot)['batch_id']
    later = NOW + 60 * 3600
    with postgres_runtime.sessions.begin() as db:
        rows = db.execute(select(tasks).where(tasks.c.horizon == 48)).mappings().all()
        assert report(db, key, NOW, 48, 5)['state'] == 'observing'
        for r in rows:
            n = r['plan']['rank']
            status = 'missing' if n <= 2 else 'valid'
            db.execute(labels.insert().values(task_id=r['task_id'], revision=1, finalized_at=later,
                       status=status, result=dict(status=status, growth=n, delta=n)))
        result = report(db, key, later, 48, 5)
        assert result['coverage']['top10'] == dict(total=10, valid=8, unknown=2, pending=0)
        assert overview(db, later)['summary']['top10'] == result['coverage']['top10']
        assert result['diagnostics'] is None
        for r in rows:
            if r['plan']['rank'] <= 2:
                db.execute(labels.insert().values(task_id=r['task_id'], revision=2, finalized_at=later,
                           status='valid', result=dict(status='valid', growth=1, delta=1)))
        result = report(db, key, later, 48, 5)
        assert result['diagnostics']['random'] == 5/12
        assert result['diagnostics']['models']['v1']['growth_hit'] == 0
        assert report(db, key, later, 48, 20)['diagnostics']['random'] is None
        monkeypatch.setattr(potential_evidence, 'code_digest', lambda: 'new')
        assert report(db, key, later, 48, 5)['diagnostics'] is None


def test_400_candidates_constant_query_count(postgres_runtime):
    from sqlalchemy import event
    from analytics.potential_quality import overview, report
    from storage.repositories.followups import settle
    from storage.models import potential_followup_observations as samples
    with postgres_runtime.sessions.begin() as db:
        slot = next(s['slot'] for s in overview(db, NOW)['slots'] if s['slot'] < NOW)
    result = batch(400)
    key = publish(postgres_runtime, result, slot=slot)['batch_id']
    later = NOW + 55*3600
    with postgres_runtime.sessions.begin() as db:
        db.execute(samples.insert(), [
            dict(bvid=v['bvid'], observed_at=NOW+h*3600, recorded_at=NOW+h*3600, run_id=h,
                 metrics=dict(views=v['views']+n*h, likes=1, coins=1, comments=1,
                              shares=1, favorites=1, danmaku=0))
            for n, v in enumerate(result.evaluated) for h in (12, 24, 48)])
        assert settle(db, later) == 1200
        statements = []
        event.listen(db.connection(), 'before_cursor_execute', lambda *args: statements.append(args[2]))
        data = report(db, key, later, 48, 10)
        assert len(statements) <= 9
        assert data['replay']['matched'] and data['coverage']['pool']['valid'] == 400
        assert data['diagnostics']['random'] == 0.025
        assert data['diagnostics']['models']['views']['growth_rho'] is None
        statements.clear()
        week = overview(db, later)
        assert len(statements) <= 5
        entry, = [s for s in week['slots'] if s.get('batch_id') == key]
        assert [v['valid'] for v in entry['windows'].values()] == [400]*3
