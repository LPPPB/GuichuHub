from sqlalchemy import select

from tests.test_potential_archive import batch, publish, frozen_clock, NOW
from storage.models import (potential_followups as tasks, potential_labels as labels,
                            potential_followup_budgets as budgets, crawl_runs)
from scripts.p0_daily import collect, render, summarize_budget, day_string


def test_daily_budget():
    logs = [dict(mode='dry_run', budget=5, simulated=3, requested=0, saved=0, occupied=195,
                 stop=None, due_bvs=7), dict(mode='dry_run', budget=0, simulated=0,
                 requested=0, saved=0, occupied=200, stop='time_budget', due_bvs=0)]
    result = summarize_budget(logs)
    assert result['room_rounds'] == 1 and result['unused'] == 2
    assert result['stops'] == {'time_budget': 1}
    assert not result['breach']
    assert summarize_budget([dict(logs[0], requested=1)])['breach']
    assert summarize_budget([dict(logs[0], mode='collect')])['breach']
    assert day_string(1798036440) == '2026-12-23'


def test_daily_archive_and_late_corrections(postgres_runtime):
    with postgres_runtime.sessions.begin() as db:
        db.execute(budgets.insert().values(run_id=1, at=NOW-86400, mode='dry_run', stats={}))
        first = collect(db, NOW, 0)
        slot = next(s['slot'] for s in first['slots'] if s['slot'] <= NOW)
        for rid in (1, 2):
            db.execute(crawl_runs.insert().values(started_at=slot, status='success',
                stats={'potential_archive': {'slot_id': slot, 'status': 'missing'}}))
    key = publish(postgres_runtime, batch(12), slot=slot)['batch_id']
    with postgres_runtime.sessions.begin() as db:
        report = collect(db, NOW, 0)
        assert report['eligible'] == 1 and report['gaps'] == 1
        assert report['batches'][0]['matched']
        assert report['batches'][0]['windows']['48']['pending'] == 12
        assert '缺档' in render(report)
        later = NOW + 55*3600
        rows = db.execute(select(tasks).where(tasks.c.horizon == 48)).mappings().all()
        for task in rows:
            status = 'missing' if task['plan']['rank'] <= 2 else 'valid'
            db.execute(labels.insert().values(task_id=task['task_id'], revision=1, finalized_at=later,
                       status=status, result=dict(status=status)))
        report = collect(db, later, 1)
        assert report['eligible'] == 0
        assert report['fixed']['top10']['valid'] == 8
        assert report['fixed']['top10']['total'] == 10
        assert report['batches'][0]['windows']['12']['overdue'] == 12
        assert '80.0%' in render(report)
        item = next(t for t in rows if t['plan']['rank'] == 1)
        db.execute(labels.insert().values(task_id=item['task_id'], revision=2,
                   finalized_at=later+1, status='valid', result={}))
        assert collect(db, later, 1)['fixed']['top10']['valid'] == 8
        assert collect(db, later+1, 1)['fixed']['top10']['valid'] == 9


def test_startup_is_not_an_official_batch(postgres_runtime):
    publish(postgres_runtime, batch(8), trigger='startup')
    with postgres_runtime.sessions.begin() as db:
        result = collect(db, NOW, 0)
        assert not result['batches'] and result['excluded'] == 1
        assert result['fixed']['low5']['total'] == 0
        assert '100.0%' not in render(result)
        assert any('预算日志' in alert for alert in result['alerts'])


def test_trial_gap_and_real_request_are_alerted(postgres_runtime):
    with postgres_runtime.sessions.begin() as db:
        for i, at in enumerate([NOW-3*86400, NOW]):
            db.execute(budgets.insert().values(run_id=i, at=at, mode='dry_run',
                       stats={'budget': 1, 'simulated': 0, 'requested': i, 'saved': 0,
                              'stop': 'ordinary_failure', 'rate_limited': True}))
        report = collect(db, NOW, 0)
        assert any('普通观测部分失败' in a and '#1' in a for a in report['alerts'])
        assert any('触发限流' in a for a in report['alerts'])
        assert report['trial_segments'] == [1, 0, 0, 1, 0, 0, 0]
        assert any('24 小时无日志' in a for a in report['alerts'])
        assert any('补采隔离异常' in a for a in report['alerts'])
