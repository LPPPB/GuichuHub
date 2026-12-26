from unittest.mock import Mock

import pytest

from services.meme_tags import tag_snapshot, rank_tags, DAY, midnight
from services.meme_assistant import suggest
from storage.repositories.business import BusinessRepository
from tests.test_meme_publication import service, board

NOW = 1798100000


def row(i, word='甲热梗', age=100, mid=None):
    return dict(bvid=f'BV{i:010}', tag=word, mid=mid or i, title='作品'+str(i),
                pub_date=NOW-age, pic='', views=100*i, metrics_source='bilibili_stat')


def snapshot(rows):
    return tag_snapshot(rows,NOW,lambda w: w=='过滤')


def test_public_trend_deduplicates_creators_per_day_and_excludes_unmeasured_plays():
    from services.public_pages import _meme
    rows = [dict(row(1), author='甲'), row(2, mid=1), row(3, age=DAY, mid=1),
            row(4), row(5), dict(row(6), metrics_source='unknown')]
    _, candidates, _ = rank_tags(snapshot(rows + [rows[0]]), [], [], [], NOW)
    item = _meme(candidates[0])
    assert item['daily_series'] == [0, 0, 0, 0, 0, 1, 5]
    assert item['daily_creators'] == [0, 0, 0, 0, 0, 1, 4]
    assert item['creators'][0] == dict(mid=1, name='甲', video_count=3)
    assert item['total_views'] == 1500 and item['measured_count'] == 5
    assert item['related_videos'][0]['mid'] == 5


def test_creator_order_concentration_overlap_midnight():
    rows = [row(i) for i in range(1,7)]+[row(i,'乙热梗') for i in range(1,6)]
    rows += [row(i,'批量创作',mid=1) for i in range(7,20)]
    rows += [row(i,'另一个话题',mid=(i%4)+1) for i in range(20,28)]
    rows += [row(40,None), row(41,'过滤')]
    source = snapshot(rows)
    active, all_rows, extra = rank_tags(source, [], [], [], NOW)
    assert [r['keyword'] for r in active]==['甲热梗','另一个话题']
    assert active[0]['creator_count']==6 and active[0]['related_tags'][0]['shared']==5
    assert len(all_rows)==4
    assert extra['meta']['observed']==29 and extra['meta']['tagged']==28
    assert not extra['meta']['trend_available']
    assert rank_tags(source, [], [], [], midnight(NOW)+7*DAY)[1]==[]
    assert rank_tags(source, [], ['甲热梗'], [], NOW)[0][0]['keyword']=='乙热梗'


def test_trend_requires_adequate_windows_and_respects_hide():
    rows = [row(i, '独立词'+str(i), age=DAY if i<=60 else 3*DAY) for i in range(1,121)]
    rows += [row(i,age=DAY) for i in range(1,4)]
    source = snapshot(rows)
    active,_,info = rank_tags(source, [], [], [], NOW)
    assert not active
    item, = info['rising']
    assert item['joined_creators']==3 and item['previous_creators']==0
    hide = dict(board='hot_memes',action='hide',expires_at=NOW+DAY,meme_id=item['meme_id'])
    assert not rank_tags(source, [], [], [hide], NOW)[2]['rising']
    assert not rank_tags(source, [], [], [], NOW+15*3600)[2]['rising']


def test_database_to_instruction_preview_publish_and_undo(postgres_runtime):
    repo = BusinessRepository(postgres_runtime.sessions)
    for i in range(1,8):
        v = row(i)
        v.update(tid=22,author=f'作者{i}',first_seen=NOW-60,_tag_ts=NOW-60,
                 tags=(['甲热梗'] if i<=4 else [])+(['乙热梗'] if i>=4 else []))
        repo.register_video_metadata(v)
        repo.record_observation(v['bvid'],NOW-1,dict(views=100,metrics_source='bilibili_stat'))
    source = snapshot(repo.meme_tag_rows([22],NOW-DAY,NOW))
    assert len(source['evidence'])==8
    assert source['evidence'][0]['video']['author']=='作者1'
    svc = service(postgres_runtime)
    svc.ingest('t1',dict(hot_memes=source,meme_materials=board()),NOW)
    view = svc.overview('admin',NOW)
    assert len(view['current']['boards']['hot_memes'])==2
    result = suggest(dict(provider='local',instruction='关键词甲热梗和乙热梗其实是一个梗'),view)
    assert result == suggest(dict(provider='local',instruction='把乙热梗合并到甲热梗'),view)
    proposal = dict(dictionary=[result['suggestions'][0]['edit']])
    preview = svc.preview(proposal,NOW)
    merged, = preview['boards']['hot_memes']
    assert merged['keyword']=='甲热梗'
    assert merged['creator_count']==merged['video_count']==7
    assert len(svc.read_current(NOW)['boards']['hot_memes'])==2
    svc.publish('admin','merge-tag-test',proposal,preview['token'],NOW)
    assert len(svc.read_current(NOW)['boards']['hot_memes'])==1
    op = svc.overview('admin',NOW)['last_dictionary']
    undo = svc.undo_preview(op,NOW,board='dictionary')
    svc.undo('admin','undo-tag-test',op,undo['token'],NOW,board='dictionary')
    assert len(svc.read_current(NOW)['boards']['hot_memes'])==2


@pytest.mark.parametrize('provider,model',[('deepseek','deepseek-flash'),('mimo','mimo-v2.6-flash')])
def test_ai_can_only_propose_known_actions(monkeypatch,provider,model):
    monkeypatch.setenv(provider.upper()+'_API_KEY','fixture')
    monkeypatch.delenv(provider.upper()+'_API_KEY_FILE',raising=False)
    response=Mock(status_code=200)
    post=Mock(return_value=response)
    monkeypatch.setattr('services.meme_assistant.requests.post',post)
    view=dict(dictionary=[dict(name='甲热梗',id='m1',aliases=[])],revision=5,
              preview=dict(candidates=dict(hot_memes=[dict(keyword='甲热梗',meme_id='m1')])))
    def call(content):
        response.json.return_value=dict(choices=[dict(message=dict(content=content))])
        return suggest(dict(provider=provider,instruction='筛选'),view)
    assert call('{"actions":[{"action":"hide","id":1,"reason":"泛词"}]}')['suggestions'][0]['edit']['meme_id']=='m1'
    assert post.call_args.kwargs['json']['model']==model
    assert post.call_args.kwargs['headers']==({'api-key':'fixture'} if provider=='mimo'
                                             else {'Authorization':'Bearer fixture'})
    for bad in ('{"actions":[{"action":"publish","reason":"直接发布"}]}',
                '{"actions":[{"action":"hide","id":5,"reason":"未知词"}]}','bad'):
        with pytest.raises(ValueError):
            call(bad)


def test_assistant_requires_admin(client):
    assert client.post('/api/admin/meme-review/assistant',json={}).status_code in (401,403)



def test_shadow_is_private_and_does_not_extend_shared_dictionary(postgres_runtime):
    svc = service(postgres_runtime)
    trial = snapshot([row(i) for i in range(1,6)])
    svc.ingest('shadow',dict(hot_memes=board(),meme_materials=board()),NOW,dict(shadow_tags=trial))
    overview = svc.overview('admin',NOW)
    assert overview['preview']['shadow_tags']['active'][0]['creator_count']==5
    assert 'tag_board' not in overview['current']
    assert not any(r['name']=='甲热梗' for r in overview['dictionary'])
