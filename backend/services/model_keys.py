"""Write-only, API-private credentials. Operator-provided secrets take precedence."""
import os
import re
import tempfile
from pathlib import Path

PROVIDERS = {
    'deepseek': ('deepseek-flash', 'https://api.deepseek.com/chat/completions', 'DEEPSEEK_API_KEY'),
    'mimo': ('mimo-v2.6-flash', 'https://api.xiaomimimo.com/v1/chat/completions', 'MIMO_API_KEY'),
}


def _managed_path(name):
    var = PROVIDERS[name][2]
    if os.getenv(var+'_FILE') or os.getenv(var):
        return None
    root = Path(os.getenv('MEME_AI_KEY_DIR', ''))
    if not root.is_absolute() or not root.is_dir() or root.is_symlink():
        return None
    if os.name == 'posix' and root.stat().st_mode & 0o077:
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


def capabilities():
    return {name:dict(model=model, configured=bool(key_for(name)))
            for name,(model,_,_) in PROVIDERS.items()}


def settings():
    result = capabilities()
    for name, item in result.items():
        path = _managed_path(name)
        var = PROVIDERS[name][2]
        item.update(editable=bool(path and os.access(path.parent, os.W_OK)),
                    external=bool(os.getenv(var+'_FILE') or os.getenv(var)))
    return result


def change_key(name, value):
    """Use a fixed destination per provider and publish only complete files."""
    path = _managed_path(name)
    if not path or not os.access(path.parent, os.W_OK):
        raise PermissionError('managed key storage unavailable')
    if value is None:
        path.unlink(missing_ok=True)
        return
    if not isinstance(value, str) or not re.fullmatch(r'[!-~]{12,1024}', value):
        raise ValueError('请输入完整的 API Key，不能包含空格或换行')
    stream = tempfile.NamedTemporaryFile(dir=path.parent, delete=False)
    pending = Path(stream.name)
    try:
        with stream:
            stream.write(value.encode('ascii'))
        os.replace(pending, path)
    finally:
        pending.unlink(missing_ok=True)
