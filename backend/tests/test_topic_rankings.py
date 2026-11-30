from copy import deepcopy

from flask import Flask

from routes.topic_rankings import register_topic_routes
from services import topic_rankings as topics


def test_review_publish_refresh_and_archive(monkeypatch):
    from collectors import bilibili
    db = topics.seed()
    monkeypatch.setattr(topics, 'catalog', lambda: deepcopy(db))

    def change(fn):
        draft = deepcopy(db)
        result = fn(draft)
        db.update(draft)
        return result

    monkeypatch.setattr(topics, 'change', change)
    seed = db['sifeng-music']
    seed['paused'] = True
    published = deepcopy(seed['public'])
    ids = list(seed['works'])
    app = Flask(__name__)
    register_topic_routes(app, lambda: None)
    client = app.test_client()
    slug = client.post('/api/admin/topics', json={'name':'测试梗','keywords':['雨爱','春日影'],
                       'exclude':[ids[1]]}).json['data']
    url = '/api/admin/topics/' + slug
    assert client.get('/api/topics/' + slug).status_code == 404
    def search(*args, **kwargs):
        return [{'bvid':bv} for bv in ids] * 2

    monkeypatch.setattr(bilibili,'fetch_search_videos_by_keyword',search)
    def detail(bv):
        row = seed['works'][bv]
        return {'title':row['title'],'owner':{'name':row['author']},'stat':{'view':row['views']}}
    monkeypatch.setattr(bilibili,'fetch_video_detail',detail)
    topics.run_due_topics()
    assert topics.snapshot(db[slug])['count'] == 2
    def act(op):
        return client.post(url,json={'action':op,'revision':db[slug]['revision']})
    assert act('publish').status_code == 200
    result = client.get('/api/topics/' + slug).json['data']
    assert [r['bvid'] for r in result['works']] == [ids[0], ids[2]]
    assert act('refresh').status_code == 200
    monkeypatch.setattr(bilibili,'fetch_search_videos_by_keyword',lambda *a,**kw: [])
    topics.run_due_topics()
    assert db[slug]['error']
    assert client.get('/api/topics/' + slug).json['data'] == result
    assert db['sifeng-music']['public'] == published
    assert client.put(url,json={'name':'新草稿','revision':db[slug]['revision']}).status_code == 200
    assert client.get('/api/topics/' + slug).json['data']['name'] == '测试梗'
    assert act('archive').status_code == 200
    assert client.get('/api/topics/' + slug).status_code == 404


def test_private_routes_require_admin():
    app = Flask(__name__)
    register_topic_routes(app,lambda: ('forbidden',403))
    client = app.test_client()
    assert client.get('/api/admin/topics').status_code == 403
    assert client.post('/api/admin/topics',json={'name':'x'}).status_code == 403
