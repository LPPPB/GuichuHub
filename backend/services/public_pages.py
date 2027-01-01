"""Read-only, identity-independent projections for public HTML publication.

Never serialize whole business records. A new public field needs an explicit
projection here; this module does not import collectors or write repositories.
"""
import hashlib
import json
import math
import re
import time
from urllib.parse import urlsplit

TABS = ('dashboard', 'kichu-rank', 'memes', 'videos', 'meme-materials', 'songs', 'materials', 'danmaku', 'up-trends')
MAX_BYTES = 2 * 1024 * 1024
_BVID = re.compile(r'BV[A-Za-z0-9]{10}\Z')


def _text(value, limit=1000):
    return value[:limit] if isinstance(value, str) else None


def _number(value):
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) else None


def _image(value):
    if not isinstance(value, str) or len(value) > 1000:
        return None
    try:
        url = urlsplit(value)
        host = url.hostname or ''
        return value if (url.scheme == 'https' and not url.username and not url.password and url.port in (None, 443)
                         and any(host == domain or host.endswith('.' + domain) for domain in ('hdslb.com', 'bilibili.com'))) else None
    except ValueError:
        return None


def _video(value):
    if not isinstance(value, dict) or not isinstance(value.get('bvid'), str) or not _BVID.fullmatch(value['bvid']):
        return None
    title = _text(value.get('title'), 500)
    if not title:
        return None
    cover = value.get('cover')
    if isinstance(cover, str) and cover.startswith('http://'):
        cover = 'https://' + cover.removeprefix('http://')
    row = {'bvid': value['bvid'], 'title': title, 'cover': _image(cover)}
    for key in ('author', 'tname', 'trend_label', 'potential_reason', 'material_reason', 'up_name'):
        row[key] = _text(value.get(key))
    row['description'] = _text(value.get('description'), 4000)
    if _number(value.get('official_rank')) is not None:
        row['official_rank'] = value['official_rank']
    for key in ('views', 'likes', 'shares', 'coins', 'favorites', 'danmaku', 'comments', 'potential_score', 'material_score', 'trend_score', 'online_count', 'duration', 'pub_date', 'up_mid', 'observed_at'):
        row[key] = _number(value.get(key))
    # Persisted observations are historical by the time cached HTML is served.
    row['online_circuit_skipped'] = row['online_count'] is not None
    return row


def _rows(value, project, limit=200):
    if not isinstance(value, list):
        return []
    result = []
    for item in value[:limit]:
        projected = project(item)
        if projected is not None:
            result.append(projected)
    return result


def _meme_strings(value):
    return [word[:500] for word in value[:20] if isinstance(word, str)] if isinstance(value, list) else []


def _meme_video(value):
    row = _video(value)
    if row is not None and 'mid' in value:
        row['mid'] = _number(value['mid'])
    if row is not None and isinstance(value.get('matched_keywords'), list):
        row['matched_keywords'] = _meme_strings(value['matched_keywords'])
    return row


def _creator(value):
    if isinstance(value, dict) and (_number(value.get('mid')) or 0) > 0:
        return dict(mid=value['mid'], name=_text(value.get('name'), 100),
                    video_count=_number(value.get('video_count')))


def _submission_activity(value):
    return {
        'daily_series': [_number(n) for n in value.get('daily_series', [])[:7]],
        'daily_creators': [_number(n) for n in value.get('daily_creators', [])[:7]],
        'creators': _rows(value.get('creators'), _creator),
        **{key: _number(value[key]) for key in ('creator_count', 'median_views', 'measured_count')
           if key in value},
    }


def _meme(value):
    if not isinstance(value, dict) or not _text(value.get('keyword'), 500):
        return None
    row = {'keyword': _text(value['keyword'], 500), 'heat': _number(value.get('heat')),
           'trend_label': _text(value.get('trend_label')),
           'related_videos': _rows(value.get('related_videos'), _meme_video, 20)}
    if _text(value.get('meme_id'), 120):
        row['meme_id'] = _text(value['meme_id'], 120)
    if isinstance(value.get('aliases'), list):
        row['aliases'] = _meme_strings(value['aliases'])
    row['manual'] = value.get('manual') is True
    for key in ('video_count', 'total_views'):
        if key in value:
            row[key] = _number(value[key])
    trend = value.get('submission_trend')
    if isinstance(trend, dict):
        row['submission_trend'] = dict(_submission_activity(trend), window_start=_number(trend.get('window_start')),
                                       data_as_of=_number(trend.get('data_as_of')))
    if 'creator_count' in value:
        row.update(_submission_activity(value))
        for key in ('effective_video_count', 'recent_creators', 'previous_creators', 'joined_creators'):
            row[key] = _number(value.get(key))
        row['related_tags'] = value.get('related_tags', [])
        row['latest_videos'] = _rows(value.get('latest_videos'), _meme_video, 5)
    row['manual_position'] = _number(value.get('manual_position'))
    return row


def _material(value):
    if not isinstance(value, dict) or not _text(value.get('name'), 500):
        return None
    return {'name': _text(value['name'], 500), 'description': _text(value.get('description'), 4000),
            'meme_id': _text(value.get('meme_id'), 200), 'manual': value.get('manual') is True,
            'manual_position': _number(value.get('manual_position')),
            'aliases': [s[:500] for s in (value.get('aliases') or [])[:20] if isinstance(s, str)] if isinstance(value.get('aliases'), list) else [],
            'video_count': _number(value.get('video_count')), 'total_views': _number(value.get('total_views')),
            'related_videos': _rows(value.get('related_videos'), _meme_video, 20),
            'related_songs': _rows(value.get('related_songs'), _song, 20)}


def _song(value):
    if not isinstance(value, dict) or not _text(value.get('name'), 500):
        return None
    row = _video({**value, 'title': value['name']})
    if row is None:
        return None
    return {**row, 'name': _text(value['name'], 500), 'plays': _number(value.get('plays')),
            'heat': _number(value.get('heat'))}


def _word(value):
    if not isinstance(value, dict) or not _text(value.get('word'), 500):
        return None
    return {'word': _text(value['word'], 500), 'count': _number(value.get('count')),
            'weight': _number(value.get('weight'))}


def _comment(value):
    if not isinstance(value, dict) or not _text(value.get('content'), 4000):
        return None
    return {'content': _text(value['content'], 4000), 'author': _text(value.get('author'), 500),
            'source_video': _text(value.get('source_video'), 500),
            'source_bvid': value.get('source_bvid') if isinstance(value.get('source_bvid'), str) and _BVID.fullmatch(value['source_bvid']) else None,
            'source_cover': _image(value.get('source_cover')), 'author_avatar': _image(value.get('author_avatar')),
            **{key: _number(value.get(key)) for key in ('likes', 'replies', 'author_level')}}


def _up(value):
    if not isinstance(value, dict) or not _text(value.get('name'), 500):
        return None
    row = {'name': _text(value['name'], 500), 'face': _image(value.get('face')), 'sign': _text(value.get('sign')),
           'latest_videos': _rows(value.get('latest_videos'), _video, 20)}
    for key in ('mid', 'total_recent_views', 'avg_views', 'video_count', 'recent_video_count', 'follower_count',
                'following_count', 'kichu_video_count', 'latest_pub_date'):
        row[key] = _number(value.get(key))
    return row


def _up_analysis(value):
    if not isinstance(value, dict) or not isinstance(value.get('analysis'), dict):
        return None
    created = _number(value.get('created_at'))
    if not created or created <= 0:
        return None
    analysis = value['analysis']
    source_summary = analysis.get('summary') if isinstance(analysis.get('summary'), dict) else {}
    summary = {key: _number(source_summary.get(key)) for key in ('total_ups', 'total_views', 'total_videos',
               'avg_views_per_video', 'kichu_up_count', 'kichu_video_count', 'active_up_count', 'pool_total_views',
               'pool_total_videos', 'pool_avg_views_per_video')}
    return {'created_at': created, 'tracked_up_count': _number(value.get('tracked_up_count')),
            'up_details': _rows(value.get('up_details'), _up),
            'analysis': {'summary': summary, 'hot_videos': _rows(analysis.get('hot_videos'), _video),
                         'play_ranking': _rows(analysis.get('play_ranking'), _up),
                         'creator_ranking': _rows(analysis.get('creator_ranking'), _up),
                         'keyword_cloud': _rows(analysis.get('keyword_cloud'), _up_keyword),
                         'content_types': _rows(analysis.get('content_types'), _content_type),
                         'timeline': _rows(analysis.get('timeline'), _timeline, 60)}}


def _timeline(value):
    if not isinstance(value, dict) or not isinstance(value.get('date'), str) or not re.fullmatch(r'(?:\d{4}-)?\d{2}-\d{2}', value['date']):
        return None
    return {'date': value['date'], 'count': _number(value.get('count')), 'views': _number(value.get('views'))}


def _content_type(value):
    if not isinstance(value, dict) or not _text(value.get('type'), 500):
        return None
    return {'type': _text(value['type'], 500), 'count': _number(value.get('count'))}


def _up_keyword(value):
    if not isinstance(value, dict) or not _text(value.get('text'), 500):
        return None
    return {'text': _text(value['text'], 500), 'value': _number(value.get('value'))}


def _unavailable():
    return {'status': 'unavailable', 'content_version': None, 'source_updated_at': None, 'data': {}}


def _section(data, source_updated_at=None):
    encoded = json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')
    return {'status': 'ready', 'content_version': hashlib.sha256(encoded).hexdigest(),
            'source_updated_at': source_updated_at, 'data': data}


def _ranking_section(field, rows, meta_key, meta):
    # Never embed the complete collector snapshot or failure diagnostics in HTML.
    public = {key: _text(meta.get(key), 64) for key in ('source', 'status')}
    public.update(stale=meta.get('stale') is True, historical=meta.get('historical') is True)
    fetched = _number(meta.get('fetched_at'))
    public['fetched_at'] = fetched if fetched is not None and fetched >= 0 else None
    if isinstance(meta.get('last_attempt'), dict):
        public['last_attempt'] = {'outcome': _text(meta['last_attempt'].get('outcome'), 32)}
    section = _section({field: rows, meta_key: public}, public['fetched_at'])
    # A confirmed empty selection must replace cached legacy HTML. Read errors
    # stay unavailable so the publisher keeps the last successful document.
    if not rows:
        section['status'] = 'empty'
    return section


def build_public_sections(dashboard: dict, up_analysis: dict | None) -> dict:
    from services.meme_visibility import filter_meme_sections
    sections = {tab: _unavailable() for tab in TABS}
    dashboard = filter_meme_sections(dashboard if isinstance(dashboard, dict) else {})
    for tab, field, project in (('kichu-rank', 'kichu_rank', _video), ('videos', 'hot_videos', _video), ('memes', 'hot_memes', _meme),
                                ('meme-materials', 'meme_materials', _material), ('songs', 'hot_songs', _song),
                                ('materials', 'material_candidates', _video)):
        rows = _rows(dashboard.get(field), project)
        meta_key = {'kichu_rank': 'kichu_rank_meta', 'hot_videos': 'potential_meta'}.get(field)
        if meta_key and isinstance(dashboard.get(meta_key), dict):
            meta = dashboard[meta_key]
            if rows or (dashboard.get(field) == [] and meta.get('status') in ('available', 'unavailable')):
                sections[tab] = _ranking_section(field, rows, meta_key, meta)
            continue
        if rows:
            sections[tab] = _section({field: rows})
        elif field in ('hot_memes', 'meme_materials') and isinstance(dashboard.get(field), list):
            sections[tab] = {**_section({field: []}), 'status': 'empty'}
        if field in ('hot_memes', 'meme_materials') and dashboard.get('meme_publication'):
            meta = dashboard['meme_publication']
            sections[tab]['publication_id'] = meta['id']
            sections[tab]['expires_at'] = meta['expires_at']
            sections[tab]['source_updated_at'] = meta['source_times'].get(field)
            meta = dict(meta)
            if tab != 'memes':
                meta.pop('tag_board',None)
            elif meta.get('tag_board'):
                tag_board = meta['tag_board']
                meta['tag_board'] = dict(meta=tag_board['meta'], rising=_rows(tag_board['rising'], _meme, 30))
            sections[tab]['data']['meme_publication'] = meta
            sections[tab]['content_version'] = hashlib.sha256(json.dumps(sections[tab]['data'], sort_keys=True).encode()).hexdigest()
    words = _rows(dashboard.get('danmaku_words'), _word)
    comments = _rows(dashboard.get('comments_gold'), _comment)
    if words or comments:
        sections['danmaku'] = _section({'danmaku_words': words, 'comments_gold': comments})
    public_up = _up_analysis(up_analysis)
    if public_up:
        sections['up-trends'] = _section({'up_analysis': public_up}, public_up['created_at'])
    result = {'schema_version': 1, 'sections': sections}
    if len(json.dumps(result, ensure_ascii=False, allow_nan=False).encode('utf-8')) > MAX_BYTES:
        raise ValueError('Public page export exceeds byte limit')
    return result


def _with_public_observed_statistics(dashboard):
    """Share the API's persisted-count semantics without LIVE or radar exports."""
    from services.video_statistics import with_observed_statistics
    from storage.repositories.radar import get_radar_repository
    source = dict(dashboard) if isinstance(dashboard, dict) else {}
    fields = ('kichu_rank', 'hot_videos', 'material_candidates')
    rows = [row for field in fields for row in (source.get(field) or [])[:200] if isinstance(row, dict)]
    ids = list(dict.fromkeys(row['bvid'] for row in rows if isinstance(row.get('bvid'), str) and _BVID.fullmatch(row['bvid'])))
    if not ids:
        return source
    now = int(time.time())
    contexts = get_radar_repository().video_contexts(ids, now)
    for field in fields:
        if isinstance(source.get(field), list):
            source[field] = [with_observed_statistics(row, contexts.get(row.get('bvid'), {}).get('latest'), now)
                             if isinstance(row, dict) else row for row in source[field][:200]]
    return source


def load_public_pages() -> dict:
    import os
    from config import load_collection_policy
    from services.collection_views import select_collection_views, select_golden_comments
    from storage.cache import get_data
    from storage.up_trends_reader import load_analysis
    try:
        dashboard = get_data()
    except Exception:
        dashboard = None
    if isinstance(dashboard, dict):
        mode = load_collection_policy(os.environ).mode
        try:
            views = select_collection_views(dashboard, live=None, mode=mode, now=int(time.time()))
        except (ValueError, TypeError, AttributeError, KeyError):
            # A malformed snapshot must never expose the raw legacy lists.
            views = {'kichu_rank': None, 'hot_videos': None}
        comments = select_golden_comments(dashboard, mode=mode)
        dashboard = {**dashboard, **views, 'comments_gold': comments}
    try:
        dashboard = _with_public_observed_statistics(dashboard)
    except Exception:
        # A temporary observation read failure must not publish older counts over
        # an already successful public document. Other sources remain independent.
        dashboard = {**(dashboard if isinstance(dashboard, dict) else {}),
                     'kichu_rank': None, 'hot_videos': None, 'material_candidates': None}
    try:
        up_analysis = load_analysis()
    except Exception:
        up_analysis = None
    result = build_public_sections(dashboard, up_analysis)
    from services.topic_rankings import public_topics
    try:
        result['sections']['topics'] = _section({'topics': public_topics()})
    except Exception:
        result['sections']['topics'] = _unavailable()
    return result
