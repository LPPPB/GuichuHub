"""Curated Bilibili topics. Only reviewed snapshots are public."""
import base64
import html
import re
import time
import uuid
from copy import deepcopy

from logger import get_logger
from storage.runtime_settings import load_runtime_setting, mutate_runtime_setting

logger = get_logger(__name__)

KEY = 'topic_rankings_v1'
BV = re.compile(r'BV[0-9A-Za-z]{10}')
SIX_HOURS = 21600


def seed():
    rows = [
        ('BV1faak6AEzm', '雨爱（司凤版）', '随安SuiAan', 10184000),
        ('BV117HW6eE9Z', '雨爱（司凤版）', '音乐老友', 2842000),
        ('BV1XTad6oE8F', '春日影｜司凤版', '咕咕嘎嘎！', 730000),
    ]
    topic = new_topic('司凤版音乐', 'sifeng-music')
    topic.update(keywords=['司凤版', '司凤の小曲'], subtitle='邦吧邦吧邦吧', color='#874555',
                 include=[row[0] for row in rows], updated=0, dirty=False)
    topic['works'] = {bv: dict(bvid=bv, title=t, author=a, views=v, reason='首期收录')
                      for bv, t, a, v in rows}
    topic['public'] = snapshot(topic)
    return {topic['id']: topic}


def new_topic(name, slug):
    return dict(id=slug, name=name, keywords=[name], blocked_words=[], subtitle='', color='#375579', cover='',
                focus=50, include=[], exclude=[], works={}, updated=0, public=None,
                due=0, lease='', leased_at=0, paused=False, error='', revision=0, dirty=True)


def snapshot(t):
    rows = [dict(row) for bv, row in t['works'].items()
            if bv not in t['exclude'] and (bv in t['include'] or (
                any(k.casefold() in row['title'].casefold() for k in t['keywords']) and
                not any(k.casefold() in row['title'].casefold() for k in t.get('blocked_words', []))))]
    rows.sort(key=lambda row: (-row['views'], row['bvid']))
    return {**{k: t[k] for k in ('id','name','subtitle','color','focus','cover','updated')},
            'works': rows, 'count': len(rows)}


def catalog():
    return load_runtime_setting(KEY, seed())


def summary(p):
    return {**{k: p[k] for k in ('id','name','subtitle','color','focus','count','updated')},
            'cover': '/api/topics/'+p['id']+'/cover?v='+str(p.get('cover_version', 0)) if p['cover'] else ''}


def public_topics():
    return [summary(t['public']) for t in catalog().values() if t['public']]


def change(fn):
    return mutate_runtime_setting(KEY, seed(), fn)


def strings(value, limit, length):
    if not isinstance(value, list) or len(value)>limit or any(not isinstance(x,str) or len(x)>length for x in value):
        raise ValueError('列表格式或长度无效')
    return list(dict.fromkeys(x.strip() for x in value if x.strip()))


def edit(slug, body):
    name = body.get('name','')
    if not isinstance(name,str) or not 1 <= len(name.strip()) <= 60:
        raise ValueError('请输入 1–60 字专题名')
    def apply(doc):
        t = doc[slug] if slug else new_topic(name.strip(), uuid.uuid4().hex[:12])
        if slug and body.get('revision') != t['revision']:
            raise ValueError('专题已更新，请重新载入')
        keys = strings(body.get('keywords',[name]),8,60) or [name.strip()]
        include = strings(body.get('include',[]),300,12)
        exclude = strings(body.get('exclude',[]),300,12)
        if any(not BV.fullmatch(bv) for bv in include+exclude):
            raise ValueError('收录和排除列表需要有效 BV 号')
        color = body.get('color','#375579')
        cover = body.get('cover','')
        if not re.fullmatch(r'#[0-9a-fA-F]{6}',color) or not isinstance(cover,str) or len(cover)>350000:
            raise ValueError('封面或主题色无效')
        if cover:
            raw = base64.b64decode(cover, validate=True)
            if not raw.startswith(b'\xff\xd8\xff') or not raw.endswith(b'\xff\xd9'):
                raise ValueError('封面需要 JPEG 图片')
        focus = int(body.get('focus',50))
        if not 0 <= focus <= 100:
            raise ValueError('封面焦点超出范围')
        t.update(name=name.strip(),keywords=keys,blocked_words=strings(body.get('blocked_words',[]),30,60),include=include,exclude=exclude,color=color,
                 focus=focus,cover=cover,subtitle=str(body.get('subtitle',''))[:120],due=0,
                 dirty=True,paused=False,lease='',error='',revision=t['revision']+1)
        doc[t['id']]=t
        return t['id']
    return change(apply)


def action(slug, op, revision):
    def apply(doc):
        t=doc[slug]
        if revision != t['revision']:
            raise ValueError('内容已变化，请刷新预览')
        if op=='publish':
            p=snapshot(t)
            if not p['works'] or t['lease'] or t['due']==0 or t['error']:
                raise ValueError('请等待成功采集后再发布')
            t.update(public=dict(p,cover_version=t['revision']+1),dirty=False)
        elif op=='refresh':
            t.update(due=0,paused=False)
        elif op=='pause':
            t.update(paused=True,lease='')
        elif op=='resume':
            t.update(paused=False,due=0)
        elif op=='archive':
            t.update(public=None,paused=True,lease='',dirty=True)
        else:
            raise ValueError('未知操作')
        t['revision']+=1
    change(apply)


def collect(t, search, detail, now):
    rows=deepcopy(t['works'])
    hits={}
    for word in t['keywords']:
        try:
            results = search(word, tid=0, pages=2, order='click')
        except Exception:
            logger.warning('专题 %s 搜索关键词 %r 失败', t['id'], word, exc_info=True)
            continue
        for item in results:
            bv=item.get('bvid','')
            if BV.fullmatch(bv):
                hits[bv]=word
    successes=0
    for bv in dict.fromkeys([*t['include'], *hits, *rows]):
        if bv in t['exclude']:
            continue
        try:
            info = detail(bv) or {}
        except Exception:
            logger.warning('专题 %s 获取视频 %s 详情失败', t['id'], bv, exc_info=True)
            continue
        views=(info.get('stat') or {}).get('view')
        if not info.get('title') or type(views) is not int or views<0:
            continue
        rows[bv]=dict(bvid=bv,title=html.unescape(info['title']),author=(info.get('owner') or {}).get('name',''),
                      views=views,published=info.get('pubdate'),observed=now,
                      reason='人工收录' if bv in t['include'] else hits.get(bv,'历史收录'))
        successes+=1
    if not successes:
        raise ValueError('未取得有效播放量，保留上次榜单')
    return rows


def run_scheduled_topics():
    now = int(time.time())
    if not any(not t['paused'] and t['due'] <= now for t in catalog().values()):
        return
    try:
        from jobs.collection_lock import get_collection_lock
    except ModuleNotFoundError as exc:
        if exc.name != 'jobs.collection_lock':
            raise
        from jobs.crawl_jobs import _crawl_lock, try_acquire_lock
        if try_acquire_lock():
            try:
                run_due_topics()
            finally:
                _crawl_lock.release()
        return
    guard = get_collection_lock().try_acquire(trigger='topic-rankings')
    if guard is not None:
        with guard:
            run_due_topics(check_lock=guard.assert_held)


def run_due_topics(check_lock=lambda: None):
    from collectors.bilibili import fetch_search_videos_by_keyword, fetch_video_detail
    now=int(time.time())
    for slug,t in catalog().items():
        if t['paused'] or t['due']>now or (t['lease'] and now-t['leased_at']<7200):
            continue
        token=uuid.uuid4().hex
        def claim(doc):
            item=doc[slug]
            if item['revision']!=t['revision'] or item['paused'] or item['due']>now or (
                    item['lease'] and now-item['leased_at']<7200):
                return None
            item.update(lease=token,leased_at=now)
            return deepcopy(item)
        job=change(claim)
        if not job:
            continue
        try:
            rows=collect(job,fetch_search_videos_by_keyword,fetch_video_detail,now)
            error=''
        except Exception as exc:
            rows=None
            error=str(exc) if isinstance(exc,ValueError) else '采集失败，请稍后重试'
        def finish(doc):
            item=doc[slug]
            if item['lease']!=token:
                return
            item.update(lease='',due=int(time.time())+(900 if error else SIX_HOURS),
                        error=error,revision=item['revision']+1)
            if rows is not None:
                item.update(works=rows,updated=now)
                if item['public'] and not item['dirty']:
                    item['public']=dict(snapshot(item),cover_version=item['revision'])
        check_lock()
        change(finish)
