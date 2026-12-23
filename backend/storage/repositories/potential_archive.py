"""Insert-only V1 archive, called under the dashboard publication lock."""
import os
from uuid import uuid4

from sqlalchemy import select

from services import potential_evidence as evidence
from storage.repositories.followups import freeze_tasks
from services.collection_views import select_collection_views
from storage.models import (potential_batches as batches, potential_candidates as candidates,
                            potential_runs as runs, potential_scores as scores)

SOURCE = 'independent_discovery'


def _insert_scores(connection, rows):
    if rows:
        connection.execute(scores.insert(), rows)


def archive_v1(connection, result, dashboard, *, mode, trigger, slot_id, crawl_run_id, published_at):
    meta = result.snapshot['meta']
    batch_id = meta['snapshot_id']
    sidecar = result.evidence
    if meta['rules_version'] != evidence.RULES or meta['algorithm_version'] != evidence.ALGORITHM:
        raise ValueError('unregistered V1 version')
    pool = result.evaluated
    if len(pool) != meta['qualified_count'] or len({v['bvid'] for v in pool}) != len(pool):
        raise ValueError('incomplete candidate list')
    view = select_collection_views({'potential_v2_snapshot': dashboard.get('potential_v2_snapshot')},
                                    live=None, mode=mode, now=published_at)
    visible = view['potential_meta'].get('snapshot_id') == batch_id
    public = evidence.projection(view['hot_videos']) if visible else None
    expected = evidence.projection(pool[:30])
    if expected != evidence.projection(result.snapshot['items']) or (visible and expected != public):
        raise ValueError('inconsistent publication')
    details = {k: meta.get(k) for k in (
        'started_at', 'started_at_ns', 'finished_at', 'thresholds', 'candidate_count',
        'rejected', 'pending_count', 'sources', 'partial', 'failed_sources', 'requests')}
    details.update(feature_version=evidence.FEATURES, strict_visible=visible, projection='persisted')
    cutoff = sidecar['feature_cutoff']
    details.update(feature_cutoff=cutoff, ranked_at=sidecar['ranked_at'])
    prior = connection.execute(select(batches).where(
        (batches.c.batch_id == batch_id) | (batches.c.attempt_id == meta['attempt_id']))).mappings().first()
    if prior:
        # A late delivery of the same publication retains its original timing flags.
        published_at = prior['published_at']
    frozen = [evidence.freeze(v, sidecar['history'][v['bvid']], published_at, meta['batch_at'], cutoff)
              for v in pool]
    inputs = evidence.input_digest(frozen, meta['batch_at'])
    results = evidence.scores(pool, sidecar['components'])
    parameters = sidecar['parameters']
    code = evidence.code_digest()
    fingerprint = evidence.digest([batch_id, meta['attempt_id'], slot_id, trigger, mode, details,
                                   inputs, parameters, results, public, code])
    if prior:
        if fingerprint != prior['evidence_digest']:
            raise ValueError('conflicting archive identity')
        return dict(status='existing', published_at=published_at, flags=prior['flags'],
                    eligible=prior['official_slot'] is not None)

    flags = sorted({flag for c in frozen for flag in c['flags']})
    if not meta['started_at'] <= meta['batch_at'] <= cutoff <= sidecar['ranked_at'] <= published_at:
        flags.append('invalid_batch_clock')
    if trigger != 'scheduled':
        flags.append(trigger)
    elif slot_id is None:
        flags.append('unassigned_slot')
    if meta['partial']:
        flags.append('partial')
    if not pool:
        flags.append('empty')
    if not visible:
        flags.append('shadow_only')
    if not flags and connection.scalar(select(batches.c.batch_id).where(
            batches.c.source == SOURCE, batches.c.official_slot == slot_id)):
        flags.append('duplicate_slot')

    connection.execute(batches.insert().values(
        batch_id=batch_id, attempt_id=meta['attempt_id'], crawl_run_id=crawl_run_id,
        source=SOURCE, trigger=trigger, slot_id=slot_id, official_slot=None if flags else slot_id,
        mode=mode, rules_version=meta['rules_version'], batch_at=meta['batch_at'],
        published_at=published_at, qualified_count=len(pool), input_digest=inputs,
        evidence_digest=fingerprint, details=details, flags=flags, public_projection=public))
    if frozen:
        connection.execute(candidates.insert(), [dict(c, batch_id=batch_id) for c in frozen])
    rank_run_id = uuid4().hex
    connection.execute(runs.insert().values(
        rank_run_id=rank_run_id, batch_id=batch_id, algo_version=meta['algorithm_version'],
        config_id=evidence.digest(parameters), parameters=parameters, code_digest=code,
        build_revision=os.getenv('KICHU_BUILD_REVISION') or None, input_digest=inputs,
        elapsed_ms=sidecar['elapsed_ms'], status='success', row_count=len(pool)))
    _insert_scores(connection, [dict(r, batch_id=batch_id, rank_run_id=rank_run_id) for r in results])
    scheduled = 0 if flags else freeze_tasks(connection, batch_id, slot_id, published_at, pool)
    return dict(status='archived', flags=flags, eligible=not flags, followup_tasks=scheduled)


def replay_v1(session, batch_id, *, differences=False):
    """Read-only reconciliation. Never fall back to a current score or observation."""
    batch = session.execute(select(batches).where(batches.c.batch_id == batch_id)).mappings().one_or_none()
    run = session.execute(select(runs).where(
        runs.c.batch_id == batch_id, runs.c.algo_version == evidence.ALGORITHM)).mappings().one_or_none()
    if (not batch or not run or batch['rules_version'] != evidence.RULES
            or batch['details']['feature_version'] != evidence.FEATURES
            or run['code_digest'] != evidence.code_digest()):
        raise ValueError('frozen V1 implementation unavailable')
    rows = session.execute(select(candidates.c.bvid, candidates.c.observed_at,
                                  candidates.c.inputs, candidates.c.flags)
                           .where(candidates.c.batch_id == batch_id)).mappings()
    frozen = [dict(row) for row in rows]
    if (len(frozen) != batch['qualified_count'] or len(frozen) != run['row_count']
            or not evidence.input_digest(frozen, batch['batch_at']) == batch['input_digest'] == run['input_digest']
            or evidence.digest(run['parameters']) != run['config_id']):
        raise ValueError('incomplete or inconsistent frozen inputs')
    videos, components = evidence.recompute(frozen, batch['batch_at'], run['parameters'])
    actual = evidence.scores(videos, components)
    saved = session.execute(select(scores.c.bvid, scores.c.rank, scores.c.score, scores.c.reason,
                                   scores.c.sort_key, scores.c.components)
                            .where(scores.c.rank_run_id == run['rank_run_id'])
                            .order_by(scores.c.rank)).mappings().all()
    public = batch['public_projection']
    public_match = evidence.projection(videos[:30]) == public if batch['details']['strict_visible'] else None
    result = dict(matched=actual == saved and public_match is not False, count=len(actual),
                public_count=len(public or []), public_match=public_match)
    if differences:
        from itertools import zip_longest
        result['differences'] = [dict(rank=i, saved=before, recomputed=after)
            for i, (before, after) in enumerate(zip_longest(map(dict, saved), actual), 1)
            if before != after]
        result['recomputed_public'] = evidence.projection(videos[:30])
    return result
