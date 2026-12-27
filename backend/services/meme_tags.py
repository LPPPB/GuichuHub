"""Tag-board evidence and deterministic creator rankings. No network calls."""
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from statistics import median

from services.meme_review import blocked_ids, dictionary_index, resolve

CN = timezone(timedelta(hours=8))
DAY = 86400
VERSION = 'tag-creators-v2'


def midnight(now):
    return int(datetime.fromtimestamp(now, CN).replace(hour=0, minute=0, second=0, microsecond=0).timestamp())


def tag_snapshot(rows, now, reject):
    """Rows include observed videos with no tag, for coverage denominators."""
    catalog, tags = {}, defaultdict(set)
    for row in rows:
        bv = row['bvid']
        catalog[bv] = dict(bvid=bv, mid=row['mid'], title=row['title'] or '', pub_date=row['pub_date'],
                           author=row.get('author') or '',
                           cover=row['pic'], views=row['views'] if row['metrics_source'] == 'bilibili_stat' else None,
                           url='https://www.bilibili.com/video/' + bv)
        if row['tag'] and row['tag'].strip():
            tags[bv].add(row['tag'])
    allowed = {t for words in tags.values() for t in words if len(t) <= 200 and t.strip()}
    from utils.meme_aliases import normalize_meme_key
    allowed = {t for t in sorted(allowed) if normalize_meme_key(t) and not reject(t)}
    hits = [dict(raw_term=t, source='tag', bvid=bv, video=catalog[bv])
            for bv in sorted(tags) for t in sorted(tags[bv] & allowed)]
    windows = []
    for end in (now, now-2*DAY):
        group = [v for v in catalog.values() if end-2*DAY <= v['pub_date'] < end]
        tagged = [v for v in group if v['bvid'] in tags]
        windows.append(dict(observed=len(group), tagged=len(tagged),
                            authors=len({v['mid'] for v in tagged if (v['mid'] or 0) > 0})))
    # A positive tag is proof of coverage. Empty or unknown is conservatively unverified.
    rates = [w['tagged']/max(1,w['observed']) for w in windows]
    ready = min(rates) >= .70 and max(rates)-min(rates) <= .100001 and min(w['authors'] for w in windows) >= 50
    daily = Counter(midnight(v['pub_date']) for v in catalog.values())
    covered = Counter(midnight(catalog[bv]['pub_date']) for bv in tags)
    meta = dict(version=VERSION, data_as_of=now, windows=windows, trend_available=ready,
                coverage_days=[[day, daily[day], covered[day]] for day in sorted(daily)])
    return dict(algorithm=VERSION, meta=meta, evidence=hits, evidence_complete=True,
                complete=bool(catalog and tags and hits), cards=[],
                source_status='complete' if hits else 'missing_tag_evidence')


def counts(videos):
    creators = Counter(v['mid'] for v in videos if (v.get('mid') or 0) > 0)
    n = sum(creators.values())
    valid = n > 0 and n >= .9*len(videos) and 2*max(creators.values()) <= n
    return creators, valid


def submission_activity(videos, authors, start, end):
    """Count distinct uploads per Shanghai date. The last day can still be pending."""
    daily = [0 if start + i*DAY <= end else None for i in range(7)]
    contributors = [set() for _ in daily]
    names = {}
    for video in videos:
        mid = video.get('mid')
        if mid in authors and video.get('author'):
            names[mid] = video['author']
        day = (video['pub_date'] - start) // DAY
        if 0 <= day < 7 and video['pub_date'] <= end:
            daily[day] += 1
            if mid in authors:
                contributors[day].add(mid)
    creators = [dict(mid=mid, name=names.get(mid, ''), video_count=n)
                for mid, n in authors.most_common()]
    return dict(daily_series=daily, creators=creators,
                daily_creators=[len(group) if n is not None else None
                                for group, n in zip(contributors, daily)])


def attach_submission_trends(rows, evidence, lookup, now, end):
    """Enrich only the published hot list from its own evidence, never the trial."""
    start = midnight(now) - 6*DAY
    groups = {r['meme_id']: {} for r in rows if r.get('video_count')}
    for hit in evidence:
        key, _ = resolve(hit['raw_term'], lookup)
        if key not in groups:
            continue
        v = hit['video']
        bv = hit['bvid']
        previous = groups[key].get(bv)
        if previous is None or (v.get('observed_at') or 0) > (previous.get('observed_at') or 0):
            groups[key][bv] = v
    for row in rows:
        videos = list(groups.get(row['meme_id'], {}).values())
        if not videos or len(videos) != row.get('video_count') or any(v['pub_date'] > end for v in videos):
            continue
        authors = Counter(v['mid'] for v in videos if type(v.get('mid')) is int and v['mid'] > 0)
        stats = submission_activity(videos, authors, start, end)
        if sum(authors.values()) != len(videos):
            # Unknown UIDs cannot be counted as zero participating creators.
            stats['daily_creators'] = []
        else:
            stats['creator_count'] = len(authors)
        measured = [v['views'] for v in videos
                    if v.get('metrics_source') == 'bilibili_stat' and v.get('views') is not None]
        row['submission_trend'] = dict(stats, window_start=start, data_as_of=end,
                                       measured_count=len(measured),
                                       median_views=median(measured) if measured else None)


def fold(rows, groups, protected):
    """Only fold directly overlapping sets. Co-occurrence never changes identity."""
    result = []
    for row in rows:
        bv = groups[row['meme_id']]
        matches = []
        for index, parent in enumerate(result):
            other = groups[parent['meme_id']]
            shared = bv.keys() & other.keys()
            ratio = len(shared)/min(len(bv),len(other))
            if len(shared) >= 5 and ratio >= .7 and len({bv[k]['mid'] for k in shared if (bv[k]['mid'] or 0)>0}) >= 3:
                matches.append((ratio,len(shared),-index))
        if matches:
            ratio, size, neg = max(matches)
            folded = ratio >= .9 and row['meme_id'] not in protected
            result[-neg]['related_tags'].append(dict(keyword=row['keyword'], shared=size, folded=folded,
                                                      video_count=row['video_count'], creator_count=row['creator_count']))
            if folded:
                continue
        result.append(dict(row, related_tags=[]))
        if len(result) >= 60:
            break
    return result


def rank_tags(source, records, blocked, adjustments, now):
    end = source['meta']['data_as_of']
    start = midnight(now)-6*DAY
    meta = dict(source['meta'])
    days = [d for d in meta.pop('coverage_days') if d[0] >= start]
    meta.update(observed=sum(d[1] for d in days), tagged=sum(d[2] for d in days),
                window_start=start, stale=now-end >= 14*3600)
    meta['trend_available'] = meta['trend_available'] and not meta['stale']
    lookup = dictionary_index(records)
    banned = blocked_ids(blocked,lookup)
    ops = {a['meme_id']:a['action'] for a in adjustments
           if a['board']=='hot_memes' and a['expires_at']>now}
    groups, names, aliases = defaultdict(dict), {}, defaultdict(set)
    for hit in source['evidence']:
        video = hit['video']
        if not start <= video['pub_date'] <= end:
            continue
        key, name = resolve(hit['raw_term'], lookup)
        if key in banned:
            continue
        groups[key][hit['bvid']] = video
        names[key] = name
        aliases[key].add(hit['raw_term'])
    for record in records:
        if record['id'] in groups:
            aliases[record['id']].update(record['aliases'])
    candidates, active, rising = [], [], []
    for key, by_id in groups.items():
        videos = list(by_id.values())
        authors, valid = counts(videos)
        effective = sum(min(n,2) for n in authors.values())
        views = [v['views'] for v in videos if v.get('views') is not None]
        recent = [v for v in videos if end-2*DAY <= v['pub_date'] < end]
        current, recent_valid = counts(recent)
        previous, _ = counts([v for v in videos if end-4*DAY <= v['pub_date'] < end-2*DAY])
        r, p, joined = len(current), len(previous), len(current.keys()-previous.keys())
        first, second = meta['windows']
        growth = (r+1)*(second['authors']+2)/((p+1)*(first['authors']+2))
        sample, seen = [], set()
        for v in sorted(videos, key=lambda v: (-(v.get('views') or 0),-v['pub_date'],v['bvid'])):
            if v['mid'] not in seen:
                sample.append(v)
                seen.add(v['mid'])
        row = dict(meme_id=key, keyword=names[key], aliases=sorted(aliases[key]-{names[key]}),
                   video_count=len(videos), creator_count=len(authors), effective_video_count=effective,
                   heat=len(authors), total_views=sum(views) if views else None, measured_count=len(views),
                   median_views=median(views) if views else None,
                   **submission_activity(videos, authors, start, end),
                   related_videos=sample[:5], latest_videos=sorted(videos,key=lambda v:-v['pub_date'])[:5],
                   recent_creators=r, previous_creators=p, joined_creators=joined, growth=growth)
        candidates.append(row)
        if ops.get(key)=='hide':
            continue
        if valid and len(videos)>=4 and len(authors)>=3:
            active.append(row)
        if meta['trend_available'] and recent_valid and r>=3 and joined>=2 and r-p>=2 and growth>=1.5:
            rising.append(row)
    def order(row):
        return (-row['creator_count'],-row['effective_video_count'],-row['video_count'],row['meme_id'])
    rising.sort(key=lambda x:(-x['joined_creators'],x['previous_creators']-x['recent_creators'],-x['growth'],order(x)))
    return (fold(sorted(active,key=order),groups,ops), sorted(candidates,key=order),
            dict(meta=meta, rising=fold(rising,groups,ops)[:30]))
