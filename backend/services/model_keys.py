"""Write-only, API-private credentials. Operator-provided secrets take precedence."""
import json
import os
import re
import tempfile
import threading
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

PROVIDERS = {
    'deepseek': ('deepseek-flash', 'https://api.deepseek.com/chat/completions', 'DEEPSEEK_API_KEY'),
    'mimo': ('mimo-v2.6-flash', 'https://api.xiaomimimo.com/v1/chat/completions', 'MIMO_API_KEY'),
}


CATALOG = {
    'deepseek': {'deepseek-flash': 'DeepSeek V4.1 Flash'},
    'mimo': {'mimo-v2.6-flash': 'MiMo V2.6 Flash'},
}


def _private_root():
    root = Path(os.getenv('MEME_AI_KEY_DIR', ''))
    if not root.is_absolute() or not root.is_dir() or root.is_symlink():
        return None
    if os.name == 'posix' and root.stat().st_mode & 0o077:
        return None
    return root


def _managed_path(name):
    root = _private_root()
    var = PROVIDERS[name][2]
    if not root or os.getenv(var+'_FILE') or os.getenv(var):
        return None
    path = root / (name+'.key')
    if path.is_symlink():
        return None
    return path


def key_for(name):
    var = PROVIDERS[name][2]
    external = os.getenv(var+'_FILE')
    try:
        path = Path(external) if external else _managed_path(name)
        return (path.read_text(encoding='utf-8') if path else os.getenv(var,'')).strip()
    except (OSError, UnicodeError):
        return ''


def validate_key(value):
    if not isinstance(value, str) or not re.fullmatch(r'[!-~]{12,1024}', value):
        raise ValueError('请输入完整的 API Key，不能包含空格或换行')
    return value


def _publish(path, value):
    stream = tempfile.NamedTemporaryFile(dir=path.parent, delete=False)
    pending = Path(stream.name)
    try:
        with stream:
            stream.write(value.encode('ascii'))
        os.replace(pending, path)
    finally:
        pending.unlink(missing_ok=True)



def change_key(name, value):
    path = _managed_path(name)
    if not path or not os.access(path.parent, os.W_OK):
        raise PermissionError('managed key storage unavailable')
    if value is None:
        path.unlink(missing_ok=True)
    else:
        _publish(path, validate_key(value))


# Metadata is separate from credentials. An absent file means the legacy default;
# an explicitly empty list is retained even after a restart.
def _state(name, configured):
    root = _private_root()
    path = root / (name+'.models.json') if root else None
    if path and path.is_symlink():
        raise OSError('invalid metadata path')
    if path and path.exists():
        try:
            data = json.loads(path.read_text(encoding='utf-8'))
            if not isinstance(data['revision'], str) or not isinstance(data['bindings'], dict):
                raise ValueError
            for mid, row in data['bindings'].items():
                if mid not in CATALOG[name] or type(row['enabled']) is not bool or not isinstance(row['alias'], str):
                    raise ValueError
            return data
        except (ValueError, KeyError, TypeError):
            raise OSError('invalid model configuration') from None
    default = PROVIDERS[name][0]
    return dict(revision='legacy', bindings={default:dict(alias='', enabled=True)} if configured else {})


def provider_info(name):
    configured = bool(key_for(name))
    state = _state(name, configured)
    default = PROVIDERS[name][0]
    models = [dict(id=mid, name=row['alias'] or CATALOG[name][mid], enabled=row['enabled'])
              for mid, row in state['bindings'].items()]
    return dict(model=default, configured=configured, models=models, revision=state['revision'])


def capabilities():
    # A damaged cloud configuration must not take local review offline.
    result = {}
    for name in PROVIDERS:
        try:
            result[name] = provider_info(name)
        except OSError:
            result[name] = dict(model=PROVIDERS[name][0], configured=False, models=[],
                                revision=None, unavailable=True)
    return result


def settings():
    result = {name:provider_info(name) for name in PROVIDERS}
    root = _private_root()
    for name, item in result.items():
        path = _managed_path(name)
        var = PROVIDERS[name][2]
        item.update(editable=bool(path and os.access(path.parent, os.W_OK)),
                    external=bool(os.getenv(var+'_FILE') or os.getenv(var)),
                    manageable=bool(root and os.access(root, os.W_OK)), catalog=CATALOG[name])
    return result


_lock = threading.RLock()


@contextmanager
def serialized():
    # API workers share the private bind mount on Linux.
    with _lock:
        root = _private_root()
        if os.name != 'posix' or not root:
            yield
            return
        import fcntl
        fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX)
            yield
        finally:
            os.close(fd)


class StaleModel(ValueError):
    pass


def check_revision(state, revision):
    if revision != state['revision']:
        raise StaleModel('模型设置已变化，请刷新后重新选择')


def update(name, action, body):
    root = _private_root()
    if not root:
        raise PermissionError
    configured = bool(key_for(name))
    state = _state(name, configured)
    check_revision(state, body['revision'])
    models = state['bindings']
    mid = body.get('model')
    if action in ('replaceKey', 'removeKey'):
        # Preserve bindings when removing even a legacy key.
        if action == 'replaceKey':
            validate_key(body['key'])
        if not _managed_path(name):
            raise PermissionError
    else:
        if not isinstance(mid, str) or mid not in CATALOG[name]:
            raise ValueError('请选择支持的模型')
        if action == 'add':
            if mid in models:
                raise StaleModel('此模型已经添加，请刷新列表')
            if configured and 'key' in body:
                raise StaleModel('密钥状态已变化，请刷新后重试')
            if not configured:
                if 'key' not in body:
                    raise StaleModel('请先填写密钥')
                validate_key(body['key'])
                if not _managed_path(name):
                    raise PermissionError
            models[mid] = dict(alias='', enabled=True)
        elif mid not in models:
            raise StaleModel('模型已移除，请刷新列表')
        elif action == 'remove':
            del models[mid]
        elif action == 'rename':
            alias = body['alias']
            if not isinstance(alias, str) or len(alias) > 64 or not alias.isprintable():
                raise ValueError('显示名称最多 64 个字符')
            models[mid]['alias'] = alias.strip()
        elif action == 'enable' and type(body['enabled']) is bool:
            models[mid]['enabled'] = body['enabled']
        else:
            raise ValueError('请检查操作参数')
    path = root / (name+'.models.json')
    previous = path.read_text(encoding='utf-8') if path.exists() else None
    state['revision'] = uuid4().hex
    _publish(path, json.dumps(state))
    try:
        if action == 'removeKey' or 'key' in body:
            change_key(name, body.get('key'))
    except (OSError, ValueError):
        if previous is None:
            path.unlink(missing_ok=True)
        else:
            _publish(path, previous)
        raise


def resolve_model(name, mid, revision):
    with serialized():
        info = provider_info(name)
        if revision is not None:
            check_revision(info, revision)
        if not any(row['id'] == mid and row['enabled'] for row in info['models']):
            raise ValueError('模型已停用或移除，请重新选择')
        token = key_for(name)
        if not token:
            raise ValueError('此模型尚未配置密钥')
        return token
