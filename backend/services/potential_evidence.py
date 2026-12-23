"""V1-only evidence. No current metadata, observations or network access on replay."""
import hashlib
import inspect
import json

from utils import scorer

ALGORITHM = 'legacy-batch-minmax-v1'
RULES = 'strict-real-stats-v1'
FEATURES = 'strict-pool-inputs-v1'
METRICS = ('views', 'likes', 'coins', 'favorites', 'shares', 'comments', 'danmaku')
INPUTS = (*METRICS, 'bvid', 'title', 'author', 'mid', 'pub_date', 'duration', 'tid',
          'category_v2', 'sources', 'observed_at', 'metrics_source', 'metrics_endpoint',
          'cid', 'online_count_raw', 'online_count', 'online_precision',
          'online_observed_at', 'online_circuit_skipped')


def digest(value):
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False,
                         separators=(',', ':'))
    return hashlib.sha256(encoded.encode('utf-8')).hexdigest()


def code_digest():
    # Refuse to substitute an edited implementation under the same version name.
    functions = (scorer.calc_trend_score, scorer.calc_engagement_quality,
                 scorer._online_weights, scorer.smooth_online_values,
                 scorer.calc_online_index, scorer._batch_minmax, scorer._minmax_bounds,
                 scorer._minmax_apply, scorer.score_potential_batch, scorer.get_potential_reason,
                 sort_key)
    return digest([inspect.getsource(f).replace('\r\n', '\n') for f in functions])


def sort_key(video):
    return [-video['potential_score'], -video['pub_date'], video['bvid']]


def projection(videos):
    return [dict(bvid=v['bvid'], rank=i, score=v['potential_score'], reason=v['potential_reason'])
            for i, v in enumerate(videos, 1)]


def scores(videos, components):
    return [dict(row, sort_key=sort_key(v), components=components[v['bvid']])
            for v, row in zip(videos, projection(videos))]


def freeze(video, history, published_at, batch_at, feature_cutoff):
    inputs = {k: video.get(k) for k in INPUTS}
    inputs['history'] = history
    inputs['online_source'] = ('current' if video['online_count_raw'] is not None
                               else 'history' if history else 'missing')
    t0 = video['observed_at']
    flags = []
    if not t0 <= batch_at <= published_at or t0 < video['pub_date']:
        flags.append('clock_anomaly')
    if published_at - t0 > 1800:
        flags.append('stale_start')
    for point in history:
        observed = point['online_observed_at']
        if observed is None:
            flags.append('missing_history_time')
        elif observed >= t0:
            flags.append('future_history')
    online = video.get('online_observed_at')
    if video.get('online_count_raw') is not None and (online is None or not t0 <= online <= feature_cutoff):
        flags.append('invalid_online_time')
    return dict(bvid=video['bvid'], observed_at=t0, inputs=inputs, flags=sorted(set(flags)))


def input_digest(candidates, batch_at):
    return digest([FEATURES, batch_at, sorted(candidates, key=lambda c: c['bvid'])])


def recompute(candidates, batch_at, parameters):
    videos, components = [], {}
    for candidate in candidates:
        v = dict(candidate['inputs'])
        v['trend_score'] = scorer.calc_trend_score(
            *(v[k] for k in METRICS), v['pub_date'], now=batch_at)
        v['online_count'] = scorer.smooth_online_values(v['history'], v['online_count_raw'])
        if v['online_count'] != candidate['inputs']['online_count']:
            raise ValueError('inconsistent frozen online inputs')
        videos.append(v)
    scorer.score_potential_batch(videos, batch_at, parameters=parameters, components=components)
    for v in videos:
        v['potential_reason'] = scorer.get_potential_reason(v, batch_at, parameters=parameters)
    return sorted(videos, key=sort_key), components
