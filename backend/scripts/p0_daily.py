"""Read-only P0 daily audit. Executed on stdin in the API container."""
from collections import Counter, defaultdict
from datetime import datetime
import json
import os
import time

from sqlalchemy import func, select, text

from analytics.potential_quality import CN, overview
from services.followups import VERSION
from storage.models import (potential_followups as tasks, potential_labels as labels,
                            potential_followup_budgets as budgets,
                            potential_followup_attempts as attempts,
                            potential_followup_observations as samples)
from storage.postgres import create_session_factory
from storage.repositories.potential_archive import replay_v1
from storage.settings import DatabaseSettings

DAY = 86400


def stamp(ts):
    return datetime.fromtimestamp(ts, CN).strftime('%Y-%m-%d %H:%M:%S') if ts else '—'


def day_string(ts):
    return stamp(ts)[:10]


def summarize_budget(logs):
    keys = ('occupied', 'budget', 'simulated', 'requested', 'saved', 'due_bvs')
    totals = {k: sum(r.get(k) or 0 for r in logs) for k in keys}
    return dict(totals, rounds=len(logs), room_rounds=sum((r.get('budget') or 0) > 0 for r in logs),
                unused=totals['budget']-totals['simulated']-totals['requested'],
                stops=dict(Counter(r['stop'] for r in logs if r.get('stop'))),
                breach=any(r['mode'] != 'dry_run' or r.get('requested') or r.get('saved')
                           for r in logs),
                inconsistent=any((r.get('simulated') or 0) > (r.get('budget') or 0)
                                 or r.get('budget') is None for r in logs))


def window_details(db, keys, now):
    t, l = tasks.c, labels.c
    query = (select(t.batch_id, t.horizon, t.lock_at, t.reasons, l.status, l.revision)
             .outerjoin(labels, (l.task_id == t.task_id) & (l.finalized_at <= now))
             .where(t.batch_id.in_(keys), t.label_version == VERSION)
             .distinct(t.task_id).order_by(t.task_id, l.revision.desc()))
    result = defaultdict(Counter)
    for key, h, lock, reasons, status, revision in db.execute(query):
        row = result[key, h]
        row['tasks'] += 1
        row['last_lock'] = max(row['last_lock'], lock)
        for group in ('top10', 'low5'):
            if group in reasons:
                row[group] += 1
                row[group+'_valid'] += int(status == 'valid' and lock <= now)
        if lock > now:
            row['early'] += int(status is not None)
        elif not status:
            row['overdue'] += int(now >= lock+600)
        else:
            row['revised'] += int(revision > 1)
            if status != 'valid':
                row['reason_'+status] += 1
    return result


def collect(db, now, offset, mode='dry_run'):
    week = overview(db, now, offset)
    stop = week['stop']
    start = stop-DAY
    slots = [s for s in week['slots'] if s['slot'] >= start]
    day = [b for b in week['batches'] if (b['slot_id'] or b['published_at']) >= start]
    first = db.scalar(select(func.min(budgets.c.at)).where(budgets.c.mode == 'dry_run'))
    days = []
    if first:
        stamps = db.scalars(select(budgets.c.at).where(budgets.c.mode == 'dry_run',
            budgets.c.at >= first, budgets.c.at < first+7*DAY, budgets.c.at <= now))
        segments = Counter((at-first)//DAY for at in stamps)
        days = [segments[i] for i in range(7)]
    logs = [r for r in week['budgets'] if start <= r['at'] <= now]
    budget = summarize_budget(logs)
    alerts = []
    if first and any(not n and now >= first+(i+1)*DAY for i, n in enumerate(days)):
        alerts.append('首周存在完整 24 小时无日志的时段，不能按原定时间确认连续演练')
    if not logs:
        alerts.append('当日尚无预算日志')
    for reason, label in [('ordinary_failure', '普通观测部分失败'), ('rate_limited', '触发限流')]:
        affected = [f"#{r['run_id']}" for r in logs if r.get('stop') == reason
                    or (reason == 'rate_limited' and r.get('rate_limited'))]
        if affected:
            alerts.append(f"{label} {len(affected)} 轮 · {'、'.join(affected)}")
    if budget['inconsistent']:
        alerts.append('预算记录缺少额度或模拟数超额')
    # Inspect actual writes independently of the scheduler's reported success.
    def count(column):
        return db.scalar(select(func.count()).where(column >= start, column < stop, column <= now))
    budget.update(attempt_events=count(attempts.c.at), validation_rows=count(samples.c.recorded_at))
    if mode != 'dry_run' or budget['breach'] or budget['attempt_events'] or budget['validation_rows']:
        alerts.append('补采隔离异常，请核对 Worker 模式、尝试记录及验证写入')
    if first:
        times = sorted(r['at'] for r in logs)
        edges = [max(first, start), *times, min(now, stop)]
        if any(b-a > 5400 for a, b in zip(edges, edges[1:])):
            alerts.append('预算日志间隔超过 90 分钟，请检查停机、全量采集或锁等待')
    for slot in slots:
        when = stamp(slot['slot'])
        if slot['gap']:
            alerts.append(f'{when} 发布缺档，保留所有重试记录')
        if (first and first <= slot['slot'] <= now-3600 and not slot.get('batch_id')
                and not slot['gap']):
            alerts.append(f"{when} 未形成正式留档（{slot['state']}）")

    official = {b['batch_id']: b for b in week['batches'] if b['official_slot'] is not None}
    checks = window_details(db, list(official), now)
    closed = {k: dict(valid=0, total=0, pending=0) for k in ('top10', 'low5')}
    batches = []
    for slot in week['slots']:
        key = slot.get('batch_id')
        if not key:
            continue
        batch = official[key]
        expected = batch['qualified_count']
        when = stamp(slot['slot'])
        try:
            replay = replay_v1(db, key)
            matched = bool(replay['matched'] and replay['public_match'] and replay['count'] == expected)
        except (ValueError, KeyError, TypeError, OSError):
            matched = None
        if not matched:
            alerts.append(f'{when} 冻结重放或公开投影不一致，或版本不可用')
        windows = {}
        for h, coverage in slot['windows'].items():
            extra = checks[key, h]
            missing = expected-extra['tasks']
            window = dict(coverage, tasks=extra['tasks'], untracked=missing,
                          overdue=extra['overdue'], revised=extra['revised'],
                          lock_at=extra.get('last_lock'), early=extra['early'],
                          reasons={k[7:]: v for k, v in extra.items() if k.startswith('reason_')})
            windows[str(h)] = window
            if h == 48 and not missing and not coverage['pending']:
                for group in closed:
                    closed[group]['total'] += extra[group]
                    closed[group]['valid'] += extra[group+'_valid']
            if extra['top10'] != min(expected, 10) or extra['low5'] != min(slot['low']['total'], 5):
                alerts.append(f'{when} {h}h 固定追踪席位数量异常')
            if missing or extra['early'] or extra['overdue']:
                alerts.append(f"{when} {h}h 任务缺口 {missing}，提前结算 {extra['early']}，逾期 {extra['overdue']}")
            if window['reasons']:
                alerts.append(f"{when} {h}h 无有效终点 · {counts(window['reasons'])}")
        batches.append(dict(batch_id=key, slot=slot['slot'], run_id=batch['crawl_run_id'],
                            expected=expected, full=slot['full'], matched=matched, windows=windows,
                            low=slot['low'], outside=slot['outside']))
    fixed = {k: week['summary'][k] for k in ('top10', 'low5')}
    for name, group in closed.items():
        if group['total'] and not group['pending'] and group['valid']/group['total'] < .95:
            alerts.append(f'{name} 已结算覆盖低于 95% 参考线')
    return dict(date=day_string(start), generated_at=stamp(now), preview=offset == 0,
                trial_segments=days, first_log=stamp(first), earliest_end=stamp(first+7*DAY if first else None),
                worker_mode=mode, slots=slots, eligible=sum(bool(s.get('batch_id')) for s in slots),
                gaps=sum(s['gap'] for s in slots), excluded=sum(b['official_slot'] is None for b in day),
                candidates=sum(b['qualified_count'] for b in day if b['official_slot'] is not None),
                budget=budget, budget_logs=logs, week_start=day_string(week['start']),
                fixed=fixed, closed=closed, batches=batches, alerts=alerts)


def counts(values):
    return '、'.join(f'{k} × {v}' for k, v in sorted(values.items())) or '无'


def coverage(row):
    if not row['total'] or row['pending']:
        return '待验证'
    return f"{100*row['valid']/row['total']:.1f}%"


def render(data):
    b = data['budget']
    title = '当日预览' if data['preview'] else '日报'
    lines = [
        f"# GuichuHub · P0 {title} · {data['date']}",
        f"北京时间 {data['generated_at']} 生成。Worker 模式 `{data['worker_mode']}`。演练数据仅供排查，不计入正式实采验收。",
        '## 异常与待核对项',
        '\n'.join('- '+a for a in data['alerts']) or '截至生成时间，未发现已定义的异常。',
        '## 当日留档',
        f"正式 {data['eligible']} 批，共 {data['candidates']} 条候选。排除 {data['excluded']} 批，已知发布缺档 {data['gaps']} 个时段。",
        '| 计划时间 | 状态 | 采集编号及尝试结果 |\n|---|---|---|']
    for s in reversed(data['slots']):
        records = '、'.join(f"#{a['id']} {a['state']}" for a in s['attempts']) or '—'
        status = {'eligible': '正式', 'unrecorded': '无记录', 'future': '未到时',
                  'excluded': '已排除'}.get(s['state'], s['state'])
        lines[-1] += f"\n| {stamp(s['slot'])[11:16]} | {status} | {records} |"
    lines.extend(['## 当日预算',
        f"共 {b['rounds']} 轮，有余量 {b['room_rounds']} 轮。普通占用 {b['occupied']}，可用额度合计 {b['budget']}，模拟 {b['simulated']}，未用 {b['unused']}。额度仅当轮有效。",
        f"真实补采请求 {b['requested']}，成功保存 {b['saved']}，尝试事件 {b['attempt_events']}，验证表新增 {b['validation_rows']}。停止原因 · {counts(b['stops'])}。",
        f"截至生成时，演练首周各 24 小时段的日志数为 {' / '.join(map(str, data['trial_segments'])) or '暂无'}。未开始的时段也显示 0。",
        f"首条演练日志 {data['first_log']}。最早满 168 小时为 {data['earliest_end']}，仍需核对日志连续性，不自动开启实采。",
        f"## 近七天批次 · {data['week_start']} 至 {data['date']}",
        '按生成时可见的最新修订统计。未锁定及待结算不算失访，超过锁定时间 10 分钟仍无标签才计逾期。'])
    for k, label in [('top10', '原始前十'), ('low5', '低播放前五')]:
        row = data['fixed'][k]
        done = data['closed'][k]
        ratio = f"{coverage(done)}（{done['valid']}/{done['total']}）" if done['total'] else '待验证'
        lines.append(f"48h {label} · 应验 {row['total']}，有效 {row['valid']}，未知 {row['unknown']}，"
                     f"待结算 {row['pending']}，已结算批次覆盖率 {ratio}。")
    if not data['batches']:
        lines.append('本期尚无正式批次。')
    for item in data['batches']:
        match = {True: '一致', False: '不一致', None: '无法核验'}[item['matched']]
        lines.extend([f"### {stamp(item['slot'])} · 采集 #{item['run_id']} · {item['expected']} 条",
                      f"批次 `{item['batch_id']}` · 全池重放与公开投影{match} · {'预选全池' if item['full'] else '常规追踪'}",
                      '| 窗口 | 任务 | 有效 | 未知 | 待结算 | 逾期 | 已修订 | 覆盖率 | 最晚锁定 |\n|---|---|---|---|---|---|---|---|---|'])
        for h, w in item['windows'].items():
            lines[-1] += (f"\n| {h}h | {w['tasks']} | {w['valid']} | {w['unknown']} | {w['pending']} "
                          f"| {w['overdue']} | {w['revised']} | {coverage(w)} | {stamp(w['lock_at'])} |")
    return '\n\n'.join(lines)+'\n'


if __name__ == '__main__':
    sessions = create_session_factory(DatabaseSettings.from_environment(os.environ, 'api'))
    with sessions() as session:
        session.execute(text('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY'))
        session.execute(text("SET LOCAL statement_timeout='15s'"))
        result = collect(session, int(time.time()), int(os.environ['P0_OFFSET']), os.environ['P0_MODE'])
    print(json.dumps({'report': result, 'markdown': render(result)}, ensure_ascii=False))
