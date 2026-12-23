"""Historical recorded-score diagnostics. These records are not frozen public rankings."""
from statistics import median
import time

from storage import db


def _repository():
    repository = db.get_business_repository()
    if repository is None:
        raise RuntimeError('PostgreSQL business repository is not configured')
    return repository


def _rank(values):
    """平均秩（处理并列）：[10,20,20,30] -> [1.0, 2.5, 2.5, 4.0]"""
    order = sorted(range(len(values)), key=lambda i: values[i])
    ranks = [0.0] * len(values)
    i, n = 0, len(values)
    while i < n:
        j = i
        while j + 1 < n and values[order[j + 1]] == values[order[i]]:
            j += 1
        avg = (i + j) / 2.0 + 1.0  # 平均秩（1 基）
        for k in range(i, j + 1):
            ranks[order[k]] = avg
        i = j + 1
    return ranks


def spearman(x, y):
    """Spearman 秩相关系数（无 scipy 依赖）。n<2 或任一方差为零时返回 0.0"""
    n = len(x)
    if n < 2:
        return 0.0
    rx, ry = _rank(x), _rank(y)
    mx = sum(rx) / n
    my = sum(ry) / n
    cov = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    dx = sum((a - mx) ** 2 for a in rx)
    dy = sum((b - my) ** 2 for b in ry)
    if dx == 0 or dy == 0:
        return 0.0
    return cov / ((dx * dy) ** 0.5)


def list_scored_batches():
    """有 potential_score 的历史批次（时间倒序），供回测面板选择 T"""
    rows = _repository().scored_batches()
    return [{
        'ts': r['ts'],
        'count': r['count'],
        'time': time.strftime('%m-%d %H:%M', time.localtime(r['ts'])),
    } for r in rows]


def _hit_rate(scores, outcomes, k):
    """Fractional membership at either tied cutoff avoids score-ordered tie bias."""
    def weights(values):
        boundary = sorted(values, reverse=True)[k - 1]
        share = (k - sum(v > boundary for v in values)) / values.count(boundary)
        return [share if v == boundary else float(v > boundary) for v in values]

    return round(sum(a * b for a, b in zip(weights(scores), weights(outcomes))) / k, 4)


def _buckets(items):
    # No singleton bars or artificial differences caused by splitting a score tie.
    groups = []
    for row in reversed(items):
        if not groups or (len(groups) < 5 and len(groups[-1]) >= max(5, len(items) // 5)
                          and groups[-1][-1]['score'] != row['score']):
            groups.append([])
        groups[-1].append(row)
    if len(groups) > 1 and len(groups[-1]) < 5:
        tail = groups.pop()
        groups[-1].extend(tail)
    if len(groups) < 2:
        return []
    return [dict(name=f"{g[0]['score']:.1f}～{g[-1]['score']:.1f} 分", n=len(g),
                 avg_delta=round(sum(x['views_delta'] for x in g) / len(g)),
                 avg_growth=round(sum(x['growth_rate'] for x in g) / len(g), 4))
            for g in groups]


def _metrics(items, k, closed, missing):
    scores = [i['score'] for i in items]
    reasons = []
    metrics = dict(spearman=None, spearman_delta=None, hit_rate_delta=None,
                   hit_rate_growth=None, random_rate=None, rank_up=None,
                   rank_down=None, rank_same=None)
    if not closed:
        reasons.append('WINDOW_OPEN')
    if len(items) < 5:
        reasons.append('TOO_FEW')
    if scores and len(set(scores)) == 1:
        reasons.append('CONSTANT_SCORE')
    usable = not reasons
    if len(items) <= k:
        reasons.append('K_NOT_SMALLER_THAN_POOL')
    if missing:
        reasons.append('INCOMPLETE_POOL')
    if not usable:
        return metrics, reasons

    complete = not missing and k < len(items)
    if complete:
        metrics['random_rate'] = round(k / len(items), 4)
    for field, corr, hit in [('views_delta', 'spearman_delta', 'hit_rate_delta'),
                             ('growth_rate', 'spearman', 'hit_rate_growth')]:
        values = [i[field] for i in items]
        if len(set(values)) < 2:
            reasons.append('CONSTANT_' + field.upper())
            continue
        metrics[corr] = round(spearman(scores, values), 3)
        if complete:
            metrics[hit] = _hit_rate(scores, values, k)
    if complete and len(set(scores)) == len(scores) and metrics['hit_rate_delta'] is not None:
        changes = [i['rank_at_T'] - i['later_rank'] for i in items[:k]]
        metrics.update(rank_up=sum(v > 0 for v in changes), rank_down=sum(v < 0 for v in changes),
                       rank_same=changes.count(0))
    return metrics, reasons


def run_backtest(ts, window_hours=48, top_n=20, min_views=100, *, now=None):
    """Diagnose old scores separately from the old last-observation calculation."""
    now = int(time.time()) if now is None else now
    end_ts = ts + window_hours * 3600
    tolerance = 3600 if window_hours == 12 else 7200
    closes = end_ts + tolerance + 900
    closed = now >= closes
    state = 'closed' if closed else ('observing' if now < end_ts else 'waiting')
    dataset = _repository().backtest_rows(ts, end_ts, min_views, tolerance=tolerance, now=now)
    rows = dataset['rows']
    legacy = [r for r in rows if 'last_ts' in r]
    hours = [(r['last_ts'] - ts) / 3600 for r in legacy]
    items, missing = [], []
    ranks = _rank([-r['potential_score'] for r in rows])
    for row, rank in zip(rows, ranks):
        base = dict(bvid=row['bvid'], title=row['title'] or '', author=row['author'] or '',
                    score=row['potential_score'], rank_at_T=rank, views_at_T=row['views'],
                    last_hours=round((row['last_ts'] - ts) / 3600, 2) if 'last_ts' in row else None)
        reason = None
        if row['metrics_source'] != 'bilibili_stat':
            reason = 'UNVERIFIED_SOURCE'
        elif 'target_ts' not in row:
            reason = 'NO_ENDPOINT' if closed else 'PENDING'
        elif row['target_views'] < row['views']:
            reason = 'COUNTER_RESET'
        if reason:
            missing.append(dict(base, reason=reason))
            continue
        delta = row['target_views'] - row['views']
        items.append(dict(base, views_delta=delta, growth_rate=delta / row['views'],
                          tracked_hours=round((row['target_ts'] - ts) / 3600, 2)))
    for field, key in [('views_delta', 'later_rank'), ('growth_rate', 'growth_rank')]:
        for item, rank in zip(items, _rank([-i[field] for i in items])):
            item[key] = rank

    metrics, reasons = _metrics(items, top_n, closed, missing)
    return {
        'meta': dict(ts=ts, time=time.strftime('%m-%d %H:%M', time.localtime(ts)),
                     source='legacy_recorded', state=state, eligible_for_release=False,
                     window_hours=window_hours, tolerance_hours=tolerance // 3600,
                     closes_at=closes, top_n=top_n, n_scored=dataset['scored_count'],
                     n_eligible=len(rows), n_with_followup=len(legacy), n_in_target_window=len(items),
                     n_verified=len(items) if closed else 0, n_unverified=len(missing) if closed else len(rows),
                     min_hours=round(min(hours), 2) if hours else None,
                     median_hours=round(median(hours), 2) if hours else None,
                     max_hours=round(max(hours), 2) if hours else None,
                     over_cap=sum(r['views'] > 1000000 for r in rows), reasons=reasons),
        'legacy': {
            'spearman': round(spearman([r['potential_score'] for r in legacy],
                                       [(r['last_views'] - r['views']) / r['views'] for r in legacy]), 3)
            if len(legacy) >= 5 and len({r['potential_score'] for r in legacy}) > 1
            and len({r['last_views'] / r['views'] for r in legacy}) > 1 else None,
        },
        'metrics': metrics,
        'buckets': _buckets(items) if closed else [],
        'scatter': [{k: i[k] for k in ('bvid', 'score', 'growth_rate', 'views_delta')}
                    for i in items] if closed else [],
        'table': items,
        'missing': missing,
    }


def get_dev_stats():
    """数据体检：DB 健康概览（schema 版本、批次、抓取残留、行数）"""
    stats = _repository().development_stats()
    stats['stale_running'] = [{
        'id': row['id'],
        'started_at': time.strftime('%m-%d %H:%M', time.localtime(row['started_at'])),
        'trigger': row['trigger_source'],
    } for row in stats['stale_running']]
    return stats
