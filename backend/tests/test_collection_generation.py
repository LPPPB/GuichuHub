from dataclasses import replace
import pytest
from collectors.collection_context import RoundContext
from services.collection_contracts import CollectionPolicy
from tests.collection_samples import raw_video,NOW


def context(rows=(),mode='shadow'):
    return RoundContext(replace(CollectionPolicy(),mode=mode),now=NOW,loaders={
        'popular_page':lambda page:list(rows) if page==1 else [],
        'search_page':lambda *args:[],'all_ranking':lambda:[],'newest':lambda:[],
        'seed_words':lambda:[],'tags':lambda _:[],'detail':lambda _:None,
        'online':lambda b,c:(None,None,None),
    })


@pytest.fixture
def derived_io(monkeypatch):
    import collectors.bilibili as bili
    samples={}
    monkeypatch.setattr(bili,'_smooth_online',lambda b,v:v)
    monkeypatch.setattr(bili,'get_hot_memes',lambda *a,**kw:[])
    monkeypatch.setattr(bili,'get_hot_songs',lambda *a:[])
    monkeypatch.setattr(bili,'get_meme_materials',lambda *a,**k:[])
    def capture(name,rows):
        samples[name]=[v['bvid'] for v in rows]
        return []
    monkeypatch.setattr(bili,'get_real_danmaku_words',lambda rows,**kwargs:capture('danmaku',rows))
    monkeypatch.setattr(bili,'get_golden_comments',lambda rows:capture('comments',rows))
    return samples


def test_shadow_keeps_legacy_results_separate_from_strict(derived_io):
    import collectors.bilibili as bili
    rows=[raw_video(f'BV{i:010d}',tid=22,stat={**raw_video()['stat'],'view':3000000}) for i in range(70)]
    rows[-1]['stat']['view']=2000
    result=bili.run_all_crawlers(context=context(rows),mode='shadow')
    assert result['hot_videos']==[]
    assert [v['bvid'] for v in result['potential_v2_snapshot']['items']]==[rows[-1]['bvid']]
    assert 'potential_score' not in next(v for v in result['_all_videos'] if v['bvid']==rows[-1]['bvid'])


def test_collection_generation_uses_video_tags_for_materials(monkeypatch):
    import collectors.bilibili as bili

    monkeypatch.setattr(bili, '_smooth_online', lambda bvid, views: views)
    monkeypatch.setattr(bili, 'get_real_danmaku_words', lambda *args, **kwargs: [])
    monkeypatch.setattr(bili, 'get_golden_comments', lambda *args: [])
    rows = [raw_video(f'BV{i:010d}', tid=22, title=f'第{i}集') for i in range(2)]
    round_context = context(rows)
    round_context.loaders['tags'] = lambda bvid: ['华强买瓜']

    result = bili.run_all_crawlers(context=round_context, mode='shadow')

    assert [row['name'] for row in result['meme_materials']] == ['华强买瓜']
    assert result['meme_materials'][0]['video_count'] == 2


def test_shadow_registers_old_legacy_rank_rows_outside_discovery_window(derived_io):
    import collectors.bilibili as bili
    old=raw_video(tid=22,pubdate=NOW-365*86400)
    result=bili.run_all_crawlers(context=context([old]),mode='shadow')
    assert [v['bvid'] for v in result['kichu_rank']]==[old['bvid']]
    assert result['potential_v2_snapshot']['items']==[]
    assert old['bvid'] in {v['bvid'] for v in result['_all_videos']}


def test_shadow_preserves_historical_over_cap_score(derived_io,monkeypatch):
    import collectors.bilibili as bili
    monkeypatch.setattr(bili,'_smooth_online',lambda b,v:500)
    rows=[raw_video(f'BV{i:010d}',tid=22) for i in range(12)]
    rows[0]['stat']['view']=3000000
    result=bili.run_all_crawlers(context=context(rows),mode='shadow')
    over_cap=rows[0]['bvid']
    assert over_cap not in {v['bvid'] for v in result['hot_videos']}
    projected=next(v for v in result['_all_videos'] if v['bvid']==over_cap)
    card=next(v for v in result['kichu_rank'] if v['bvid']==over_cap)
    assert projected['potential_score'] is not None
    assert card['potential_score']==projected['potential_score']
    assert card['online_count']==500
    assert card['online_count_raw'] is None


def test_danmaku_missing_cid_uses_bounded_detail_loader(monkeypatch):
    import collectors.bilibili as bili
    monkeypatch.setattr(bili.time,'sleep',lambda _:None)
    monkeypatch.setattr(bili,'fetch_video_detail',lambda _:pytest.fail('unbounded detail request'))
    monkeypatch.setattr(bili,'fetch_danmaku_xml',lambda _:[])
    monkeypatch.setattr(bili,'get_danmaku_hot_words',lambda rows:[])
    calls=[]
    row={'bvid':'BVtest','title':'test'}
    bili.get_real_danmaku_words([row],detail_loader=lambda b:calls.append(b) or {'cid':123})
    assert calls==['BVtest']
    assert row['cid']==123


def test_official_history_uses_strict_score_without_expanding_derived_samples(derived_io):
    import collectors.bilibili as bili
    from services.collection_contracts import video_from_api
    rows=[raw_video(f'BV{i:010d}',tid=22) for i in range(100)]
    snapshot={'source':'bilibili_official_ranking_v2','rid':1007,'type':'all',
              'items':[video_from_api(v,endpoint='ranking_v2',observed_at=NOW) for v in rows]}
    result=bili.run_all_crawlers(context=context(rows[:3],mode='official'),official_snapshot=snapshot,mode='official')
    assert len(result['kichu_rank'])==3
    assert len(result['potential_v2_snapshot']['items'])==30
    assert derived_io['comments']==[row['bvid'] for row in rows[:10]]
    assert len(derived_io['danmaku'])==len(set(derived_io['danmaku']))<=70
    assert len(result['_all_videos'])==100
    assert all(v.get('potential_score') is not None for v in result['_all_videos'])
    assert result['_collection_summary']['requests']['logical'].get('tags',0)<=64


def test_shadow_comments_do_not_sample_legacy_when_official_snapshot_is_missing(derived_io, monkeypatch):
    from collectors import bilibili
    monkeypatch.setenv('KICHU_PUBLIC_OFFICIAL_RANK', '1')
    data = bilibili.run_all_crawlers(context=context([raw_video(tid=22)]), mode='shadow')
    assert data['kichu_rank']
    assert derived_io['comments'] == []
    assert 'official_comments_gold' in data and 'comments_gold' not in data


def test_hot_meme_duplicate_cannot_cross_threshold(monkeypatch):
    import collectors.bilibili as bili
    monkeypatch.setattr(bili,'load_meme_stopwords',lambda:{})
    monkeypatch.setattr(bili,'load_meme_seed_words',lambda:[])
    monkeypatch.setattr(bili,'is_useless_tag',lambda _:False)
    row=dict(bvid='BVtest',title='测试热梗',tags=['测试热梗'],views=200000,
             likes=1000,coins=10,favorites=10,shares=10,trend_score=20,author='测试')
    assert bili.get_hot_memes([row],[],[],[row])==[]


def test_round_online_respects_existing_circuit_breaker(monkeypatch):
    import collectors.bilibili as bili
    monkeypatch.setattr(bili,'_online_breaker_open',lambda:True)
    def forbidden(*args):
        pytest.fail('open circuit still made an online request')
    monkeypatch.setattr(bili,'fetch_online_count',forbidden)
    ctx=bili.make_collection_context(CollectionPolicy(),NOW)
    assert ctx.call('online','BVtest',123,kind='online').outcome=='skipped'
