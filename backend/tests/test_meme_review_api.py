import pytest


@pytest.mark.parametrize('method,path', [('GET','overview'),('PUT','draft'),('POST','preview'),
    ('POST','publish'),('GET','dictionary'),('GET','adjustments'),('GET','cleanup-preview'),
    ('POST','undo-preview'),('POST','undo')])
def test_review_endpoints_require_admin(client, method, path):
    response = client.open('/api/admin/meme-review/'+path, method=method, json={})
    assert response.status_code in (401, 403)


def test_admin_can_preview_publish_and_save_empty_seeds_with_cas(client, monkeypatch):
    import app
    monkeypatch.setattr(app, 'WRITE_TOKEN', 'review-test')
    headers = {'X-Write-Token': 'review-test'}
    preview = client.post('/api/admin/meme-review/preview', headers=headers, json={'proposal': {}})
    assert preview.status_code == 200
    response = client.post('/api/admin/meme-review/publish', headers=headers,
        json={'proposal': {}, 'token': preview.json['data']['token'], 'request_id': 'api-test'})
    assert response.status_code == 200
    snapshot = client.get('/api/config/meme-seed-words', headers=headers).json['data']
    assert client.put('/api/config/meme-seed-words', headers=headers,
        json={'words': [], 'version': snapshot['version']}).status_code == 200
    assert client.get('/api/config/meme-seed-words', headers=headers).json['data']['words'] == []
    assert client.put('/api/config/meme-seed-words', headers=headers,
        json={'words': ['test'], 'version': snapshot['version']}).status_code == 409
    assert client.put('/api/config/meme-seed-words', headers=headers, json={'words': []}).status_code == 428


def test_vocabulary_dry_run_and_stale_editor(client, monkeypatch):
    import app
    monkeypatch.setattr(app, 'WRITE_TOKEN', 'review-test')
    headers = {'X-Write-Token': 'review-test'}
    url = '/api/admin/vocabulary'
    assert client.get(url).status_code in (401, 403)
    snapshot = client.get(url, headers=headers).json['data']
    value = snapshot['rules']['danmaku_filters']
    value['bad_exact'].append('测试样本一')
    trial = client.post(url, headers=headers, json={'words': ['测试样本一'],
                        'draft': {'danmaku_filters': value}}).json['data']
    assert trial['current'][0]['scopes']['danmaku']['accepted']
    assert not trial['draft'][0]['scopes']['danmaku']['accepted']
    assert snapshot['versions'] == client.get(url, headers=headers).json['data']['versions']
    payload = dict(name='danmaku_filters', value=value, version=snapshot['versions']['danmaku_filters'])
    assert client.put(url, json=payload, headers=headers).status_code == 200
    assert client.put(url, json=payload, headers=headers).status_code == 409
    stored = client.get(url, headers=headers).json['data']
    assert stored['history']['danmaku_filters'][0]['changes']['added'] == [['bad_exact', '测试样本一']]


def test_review_history_and_personal_baseline(client, monkeypatch):
    import app
    monkeypatch.setattr(app, 'WRITE_TOKEN', 'review-test')
    headers = {'X-Write-Token': 'review-test'}
    url = '/api/admin/meme-review/'
    assert client.get(url+'history').status_code in (401, 403)
    token = client.post(url+'preview', headers=headers, json={'proposal': {}}).json['data']['token']
    client.post(url+'publish', headers=headers, json=dict(proposal={}, token=token, request_id='mark'))
    assert client.get(url+'overview', headers=headers).json['data']['baseline'] == {
        'hot_memes': [], 'meme_materials': []}
    history = client.get(url+'history', headers=headers).json['data']
    assert history[0]['proposal'] == {} and 'owner' not in history[0]
