"""Only the status of model credentials may leave the API."""
import os
from unittest.mock import Mock

import pytest
from services.meme_assistant import key_for, capabilities, model_actions

URL = '/api/admin/meme-review/model-keys'
AUTH = {'X-Write-Token': 'test-admin-token'}
TOKEN = 'sk-placeholder-local-fixture-1234'


@pytest.fixture
def keys(client, monkeypatch, tmp_path):
    import app
    monkeypatch.setattr(app, 'WRITE_TOKEN', 'test-admin-token')
    for provider in ('DEEPSEEK', 'MIMO'):
        monkeypatch.delenv(provider+'_API_KEY', raising=False)
        monkeypatch.delenv(provider+'_API_KEY_FILE', raising=False)
    (tmp_path/'keys').mkdir(mode=0o700)
    monkeypatch.setenv('MEME_AI_KEY_DIR', str(tmp_path/'keys'))
    return client


@pytest.mark.parametrize('method', ['GET', 'PUT', 'POST', 'DELETE'])
def test_not_available_to_visitors(keys, method):
    assert keys.open(URL, method=method, json={}).status_code in (401,403)


def test_saved_keys_are_write_only_and_used_immediately(keys, tmp_path, monkeypatch):
    request = Mock()
    monkeypatch.setattr('services.meme_assistant.requests.post', request)
    response = keys.get(URL, headers=AUTH)
    assert response.status_code == 200
    assert response.json['data']['deepseek']['editable']
    for provider in ('deepseek','mimo'):
        response = keys.put(URL, headers=AUTH, json=dict(provider=provider,key=TOKEN))
        assert response.status_code == 200 and response.json['data'][provider]['configured']
        assert TOKEN not in response.text
        assert response.headers['Cache-Control']=='no-store'
    updated = TOKEN+'-new'
    keys.put(URL, headers=AUTH, json=dict(provider='deepseek', key=updated))
    assert key_for('deepseek')==updated and key_for('mimo')==TOKEN
    assert TOKEN not in keys.get(URL,headers=AUTH).text
    assert all(TOKEN not in f.name for f in (tmp_path/'keys').iterdir())
    if os.name=='posix':
        assert all(f.stat().st_mode & 0o077 == 0 for f in (tmp_path/'keys').iterdir())
    request.assert_not_called()
    reply = request.return_value
    reply.status_code=200
    reply.json.return_value={'choices':[{'message':{'content':'{"actions":[]}'}}]}
    assert model_actions('deepseek','test',[])==[]
    assert request.call_args.kwargs['headers']=={'Authorization':'Bearer '+updated}
    response = keys.delete(URL,headers=AUTH,json=dict(provider='deepseek'))
    assert response.status_code==200 and not capabilities()['deepseek']['configured']
    assert key_for('mimo')==TOKEN


def test_rejects_bad_updates_and_leaves_old_key_intact(keys, tmp_path, monkeypatch):
    good=dict(provider='deepseek',key=TOKEN)
    assert keys.put(URL,headers=AUTH,json=good).status_code==200
    for changes in [dict(key=''),dict(key=TOKEN+'\r\nX: abc'),dict(key='x'*1025),
                    dict(key=AUTH['X-Write-Token']),dict(provider='../bad'),dict(key=[TOKEN]),
                    dict(url='https://example.com')]:
        response=keys.put(URL, headers=AUTH, json={**good,**changes})
        assert response.status_code==400 and TOKEN not in response.text
    monkeypatch.setattr(os,'replace',Mock(side_effect=OSError(TOKEN)))
    response=keys.put(URL,headers=AUTH,json=dict(good,key=TOKEN+'-new'))
    assert response.status_code==503 and TOKEN not in response.text
    assert key_for('deepseek')==TOKEN and len(list((tmp_path/'keys').iterdir()))==1


def test_no_storage_and_external_keys_are_read_only(keys, monkeypatch, tmp_path):
    monkeypatch.setenv('DEEPSEEK_API_KEY',TOKEN)
    status=keys.get(URL,headers=AUTH).json['data']
    assert status['deepseek']['configured'] and not status['deepseek']['editable']
    assert keys.delete(URL,headers=AUTH,json=dict(provider='deepseek')).status_code==409
    assert keys.put(URL,headers=AUTH,json=dict(provider='deepseek',key=TOKEN)).status_code==409
    monkeypatch.delenv('MEME_AI_KEY_DIR')
    assert not keys.get(URL,headers=AUTH).json['data']['mimo']['editable']
    assert keys.put(URL,headers=AUTH,json=dict(provider='mimo',key=TOKEN)).status_code==409
    assert not list((tmp_path/'keys').iterdir())


def test_explicit_probe_uses_fixed_provider_and_never_returns_upstream_body(keys,monkeypatch):
    monkeypatch.setenv('MIMO_API_KEY',TOKEN)
    post=Mock()
    monkeypatch.setattr('services.meme_assistant.requests.post',post)
    post.return_value.status_code=401
    post.return_value.text=TOKEN
    response=keys.post(URL,headers=AUTH,json={'provider':'mimo'})
    assert response.status_code==400 and TOKEN not in response.text
    assert post.call_args.args[0]=='https://api.xiaomimimo.com/v1/chat/completions'
    assert post.call_args.kwargs['headers']=={'api-key':TOKEN}
    assert post.call_args.kwargs['allow_redirects'] is False
    post.return_value.status_code=200
    post.return_value.json.return_value={'choices':[{'message':{'content':TOKEN}}]}
    response=keys.post(URL,headers=AUTH,json={'provider':'mimo'})
    assert response.status_code==200 and TOKEN not in response.text



def test_draft_probe_and_binding_lifecycle(keys, monkeypatch):
    from services.meme_assistant import suggest
    post = Mock()
    post.return_value.status_code = 200
    post.return_value.json.return_value = {'choices':[{'message':{'content':'{"actions":[]}'}}]}
    monkeypatch.setattr('services.meme_assistant.requests.post', post)
    model = 'deepseek-flash'
    target = dict(provider='deepseek', model=model)

    def send(action, **fields):
        response = keys.post(URL, headers=AUTH, json=dict(target, action=action, **fields))
        assert TOKEN not in response.text
        assert response.headers['Cache-Control'] == 'no-store'
        return response

    assert send('probe', key=TOKEN).status_code == 200
    assert post.call_args.kwargs['json']['messages'] == [dict(role='user', content='Reply only OK')]
    assert not key_for('deepseek')
    post.reset_mock()
    assert send('probe', key=TOKEN, url='https://invalid.invalid').status_code == 400
    assert send('probe', key=TOKEN, model='unsupported').status_code == 400
    assert send('probe', key=AUTH['X-Write-Token']).status_code == 400
    assert send('add', key=TOKEN, revision='wrong').status_code == 409
    assert not key_for('deepseek')
    info = send('add', key=TOKEN, revision='legacy').json['data']['deepseek']
    assert info['models'][0]['enabled']
    assert send('add', revision=info['revision']).status_code == 409
    assert send('rename', alias='x'*65, revision=info['revision']).status_code == 400
    new = send('rename', alias='梗库初筛', revision=info['revision']).json['data']['deepseek']
    assert new['models'][0]['name'] == '梗库初筛'
    assert send('remove', revision=info['revision']).status_code == 409
    view = dict(dictionary=[], revision=1, preview=dict(candidates=dict(hot_memes=[
        dict(keyword='例子', meme_id='a')])))
    with pytest.raises(ValueError):
        suggest(dict(target, revision=info['revision'], instruction='筛选'), view)
    post.assert_not_called()
    suggest(dict(target, revision=new['revision'], instruction='筛选'), view)
    assert post.call_args.kwargs['json']['model'] == model
    post.reset_mock()
    off = send('enable', enabled=False, revision=new['revision']).json['data']['deepseek']
    with pytest.raises(ValueError):
        suggest(dict(provider='deepseek', instruction='筛选'), view)
    deleted = send('remove', revision=off['revision']).json['data']['deepseek']
    assert deleted['configured'] and not deleted['models'] and key_for('deepseek') == TOKEN
    assert not capabilities()['deepseek']['models']
    assert send('add', key=TOKEN+'-wrong', revision=deleted['revision']).status_code == 409
    assert send('add', revision=deleted['revision']).status_code == 200
    assert key_for('deepseek') == TOKEN
    post.assert_not_called()


def test_external_key_can_manage_bindings_but_cannot_replace_or_probe_another_key(keys, monkeypatch):
    monkeypatch.setenv('MIMO_API_KEY', TOKEN)
    info = keys.get(URL, headers=AUTH).json['data']['mimo']
    assert info['external'] and not info['editable'] and info['manageable']
    model = info['model']
    def send(action, **fields):
        return keys.post(URL, headers=AUTH, json=dict(provider='mimo', action=action, **fields))
    assert send('probe', model=model, key=TOKEN).status_code == 409
    assert send('replaceKey', key=TOKEN, revision='legacy').status_code == 409
    assert send('removeKey', revision='legacy').status_code == 409
    removed = send('remove', model=model, revision='legacy').json['data']['mimo']
    assert key_for('mimo') == TOKEN and not removed['models']
    assert send('add', model=model, revision=removed['revision']).status_code == 200


def test_key_removal_preserves_models_and_failed_write_rolls_back(keys, monkeypatch):
    def send(action, **fields):
        return keys.post(URL, headers=AUTH, json=dict(provider='deepseek', action=action, **fields))
    keys.put(URL, headers=AUTH, json=dict(provider='deepseek', key=TOKEN))
    missing = send('removeKey', revision='legacy').json['data']['deepseek']
    assert not missing['configured'] and missing['models']
    with monkeypatch.context() as scoped:
        scoped.setattr('services.model_keys.change_key', Mock(side_effect=OSError(TOKEN)))
        failed = send('replaceKey', key=TOKEN, revision=missing['revision'])
        assert failed.status_code == 503 and TOKEN not in failed.text
    assert capabilities()['deepseek']['revision'] == missing['revision']
    assert send('replaceKey', key=TOKEN, revision=missing['revision']).status_code == 200
    assert key_for('deepseek') == TOKEN



def test_corrupt_metadata_never_reactivates_a_default_or_breaks_other_providers(keys, tmp_path):
    keys.put(URL, headers=AUTH, json=dict(provider='mimo', key=TOKEN))
    keys.put(URL, headers=AUTH, json=dict(provider='deepseek', key=TOKEN))
    (tmp_path/'keys'/'mimo.models.json').write_text('{', encoding='utf-8')
    assert keys.get(URL, headers=AUTH).status_code == 503
    status = capabilities()
    assert not status['mimo']['configured'] and status['mimo']['models'] == []
    assert status['deepseek']['configured']


def test_filter_suggestions_are_scoped_and_validated(monkeypatch):
    import json
    from collectors import bilibili
    from services import meme_assistant as assistant

    monkeypatch.setattr(bilibili, 'load_meme_stopwords', lambda: {'栏目词': ['旧词']})
    monkeypatch.setattr(assistant, 'resolve_model', lambda *args: TOKEN)
    complete = Mock()
    monkeypatch.setattr(assistant, '_completion', complete)
    view = dict(dictionary=[dict(id='a', name='放映厅'), dict(id='b', name='AI影视')],
                revision=7, preview=dict(boards=dict(meme_materials=[dict(meme_id='a')]),
                                        candidates=dict(meme_materials=[dict(meme_id='b')])))
    body = dict(mode='classify_filters', ids=['a'], board='meme_materials',
                provider='deepseek', model='test', revision='rev')
    with pytest.raises(ValueError):
        assistant.suggest(dict(body, ids=['unknown']), view)
    complete.assert_not_called()
    action = dict(id=1, category='栏目词', reason='栏目名称')
    complete.return_value = json.dumps(dict(actions=[action]))
    assert assistant.suggest(body, view) == dict(revision=7, suggestions=[
        dict(meme_id='a', category='栏目词', reason='栏目名称')])
    payload = json.loads(complete.call_args.args[1][1]['content'])
    assert [r['term'] for r in payload['samples']] == ['放映厅']
    assert payload['categories'] == ['栏目词']
    for changes in [dict(id=True), dict(id=2), dict(category='新分类'), dict(reason='')]:
        complete.return_value = json.dumps(dict(actions=[dict(action, **changes)]))
        with pytest.raises(ValueError):
            assistant.suggest(body, view)
    complete.return_value = json.dumps(dict(actions=[action, action]))
    with pytest.raises(ValueError):
        assistant.suggest(dict(body, ids=['a', 'b']), view)
