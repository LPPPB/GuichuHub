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
    assert data['exploration'] is None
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
        week = overview(db, later)
        assert week['summary']['top10'] == result['coverage']['top10']
        entry = next(s for s in week['slots'] if s.get('batch_id') == key)
        assert entry['trend'][48]['valid'] == 10 and 12 not in entry['trend']
        assert not next(s for s in overview(db, NOW)['slots'] if s.get('batch_id') == key)['trend']
        assert result['diagnostics'] is None
        assert result['exploration']['valid'] == 10
        assert result['exploration']['top_valid'] == 3
        assert result['exploration']['random'] == 5/12
        assert result['exploration']['growth']['bounds'] == [0, 0.4]
        assert result['exploration']['growth']['rho'] is None  # constant scores
        assert result['exploration']['eligible_for_release'] is False
        assert report(db, key, NOW, 48, 5)['exploration'] is None
        for r in rows:
            if r['plan']['rank'] <= 2:
                db.execute(labels.insert().values(task_id=r['task_id'], revision=2, finalized_at=later,
                           status='valid', result=dict(status='valid', growth=1, delta=1)))
        result = report(db, key, later, 48, 5)
        assert result['diagnostics']['random'] == 5/12
        assert result['exploration']['valid'] == 12
        assert result['diagnostics']['models']['v1']['growth_hit'] == 0
        assert report(db, key, later, 48, 20)['diagnostics']['random'] is None
        monkeypatch.setattr(potential_evidence, 'code_digest', lambda: 'new')
        assert report(db, key, later, 48, 5)['diagnostics'] is None
        assert report(db, key, later, 48, 5)['exploration'] is None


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
        assert entry['trend'][48]['valid'] == 400
        assert entry['trend'][48]['growth'] == data['exploration']['growth']['rho']
        assert [v['valid'] for v in entry['windows'].values()] == [400]*3


def test_exploration_handles_ties_missing_and_small_samples():
    from analytics.potential_quality import exploration
    rows = [dict(rank=i, score=20-i, status='valid', result=dict(growth=20-i, delta=i))
            for i in range(1, 13)]
    d = exploration(rows, 5)
    assert d['growth']['rho'] == 1 and d['delta']['rho'] == -1
    assert d['growth']['bounds'] == [1, 1] and d['delta']['bounds'] == [0, 0]
    assert sum(g['n'] for g in d['groups']) == 12
    assert all(g['n'] >= 5 for g in d['groups'])
    rows[5]['result']['growth'] = rows[4]['result']['growth']
    assert exploration(rows, 5)['growth']['bounds'] == [.9, .9]
    rows[-1].update(status='missing', result=None)
    assert exploration(rows, 5)['growth']['bounds'] == [.8, .9]
    assert exploration(rows, 20)['random'] is None
    assert exploration(rows, 20)['growth']['bounds'] is None
    assert exploration(rows[:4], 2)['growth']['rho'] is None
    assert not exploration(rows[:9], 5)['groups']
    for row in rows:
        row['score'] = 1
    assert not exploration(rows, 5)['groups']


def test_bounds_cover_every_completion_of_missing_ranks():
    from itertools import product
    from analytics.potential_quality import exploration
    from analytics.backtest import _hit_rate
    rows = [dict(rank=i+1, score=10-i, result=dict(growth=n, delta=n),
                 status='valid' if n is not None else 'missing')
            for i, n in enumerate([None, 1, 2, 2, 3, None, 4])]
    low, high = exploration(rows, 3)['growth']['bounds']
    possible = [_hit_rate([-r['rank'] for r in rows], [a, 1, 2, 2, 3, b, 4], 3)
                for a, b in product(range(6), repeat=2)]
    assert [low, high] == [min(possible), max(possible)]


def test_public_summary(client, postgres_runtime, monkeypatch):
    import app
    from analytics.potential_quality import overview, public_report

    monkeypatch.setattr(app, '_is_admin', lambda: False)
    monkeypatch.setitem(app.app.config, 'OVERVIEW_SESSIONS', postgres_runtime.sessions)
    with postgres_runtime.sessions.begin() as db:
        slot = max(s['slot'] for s in overview(db, NOW)['slots'] if s['slot'] < NOW)
    publish(postgres_runtime, batch(12), slot=slot)
    later = NOW + 60 * 3600
    with postgres_runtime.sessions.begin() as db:
        assert public_report(db, NOW) is None
        assert public_report(db, later + 7 * 86400) is None
        for r in db.execute(select(tasks).where(tasks.c.horizon == 48)).mappings():
            n = r['plan']['rank']
            status = 'missing' if n == 1 else 'valid'
            db.execute(labels.insert().values(task_id=r['task_id'], revision=1, finalized_at=later,
                       status=status, result=dict(status=status, growth=n, delta=n)))
    monkeypatch.setattr(app.time, 'time', lambda: later)
    response = client.get('/api/potential/report')
    assert response.json == dict(success=True, data=dict(
        slot=slot, total=12, valid=11, top_valid=9, growth_bounds=[0.8, 0.8], random=10/12))
