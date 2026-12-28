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
