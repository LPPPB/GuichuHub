"""Admin rule snapshots, isolated draft diagnostics and conditional updates."""
from flask import jsonify, request

from storage.runtime_settings import load_runtime_setting, runtime_setting_version, save_rule_version

FIELDS = {
    'meme_stopwords': {'categories'},
    'tag_filters': {'categories', 'ad_keywords', 'activity_keywords', 'allowed_two_char'},
    'danmaku_filters': {'allowed_exact', 'bad_exact', 'bad_substr'},
}


def clean_rule(name, value):
    if name not in FIELDS or not isinstance(value, dict) or set(value) != FIELDS[name]:
        raise ValueError('规则字段不完整')

    def words(items):
        if not isinstance(items, list) or any(not isinstance(w, str) or not w.strip() for w in items):
            raise ValueError('词条应为非空文本')
        return list(dict.fromkeys(w.strip() for w in items))

    result = {k: words(v) for k, v in value.items() if k != 'categories'}
    if 'categories' in value:
        cats = value['categories']
        if not isinstance(cats, dict) or any(not key.strip() for key in cats):
            raise ValueError('请提供有效分类')
        if any(not isinstance(v, list) for v in cats.values()):
            raise ValueError('分类必须为列表')
        result['categories'] = {k: words(v) for k, v in cats.items() if v}
        if name == 'meme_stopwords' and not result['categories']:
            raise ValueError('清空会触发内置停用词回退，请至少保留一个词')
    return result


def flatten(value):
    for key, words in value.items():
        if key == 'categories':
            yield from ((group, word) for group, entries in words.items() for word in entries)
        else:
            yield from ((key, word) for word in words)


class ReviewAliases:
    """Use the same identity map as the publication stage, including operator aliases."""
    def __init__(self):
        from services.meme_publication import get_meme_review_service
        from services.meme_review import dictionary_index
        self.index = dictionary_index(get_meme_review_service().dictionary_snapshot()['dictionary'])

    def resolve(self, term):
        from services.meme_review import resolve
        return resolve(term, self.index)


def evaluate(words, rules, aliases):
    from collectors.bilibili import _hot_meme_rule_context, explain_hot_meme_rule, explain_tag_rule
    from analytics.filters import explain_danmaku_word
    raw = rules['tag_filters']
    tags = dict(raw, stop_set={w.lower() for group in raw['categories'].values() for w in group},
                allowed_two_char=set(raw['allowed_two_char']))
    danmaku = {k: [w.lower() for w in v] for k, v in rules['danmaku_filters'].items()}
    for key in ('allowed_exact', 'bad_exact'):
        danmaku[key] = set(danmaku[key])
    context = _hot_meme_rule_context(aliases=aliases, tags=tags, stopwords=rules['meme_stopwords']['categories'])
    return [dict(word=w, scopes=dict(meme=explain_hot_meme_rule(w, context=context),
                                      tag=explain_tag_rule(w, filters=tags),
                                      danmaku=explain_danmaku_word(w, filters=danmaku))) for w in words]


def register_vocabulary(app, require_admin, invalidate):
    @app.route('/api/admin/vocabulary', methods=['GET', 'PUT', 'POST'])
    def vocabulary():
        denied = require_admin()
        if denied:
            return denied
        from collectors import bilibili
        from analytics import filters
        versions = {name: runtime_setting_version(name) for name in FIELDS}
        rules = dict(meme_stopwords={'categories': bilibili.load_meme_stopwords()},
                     tag_filters=bilibili.load_tag_filters(), danmaku_filters=filters.load_danmaku_filters())
        history = {name: load_runtime_setting('rule_history.'+name, []) for name in FIELDS}
        if any(runtime_setting_version(k) != v for k, v in versions.items()):
            return jsonify(success=False, message='规则正在更新，请重新加载'), 409
        if request.method == 'GET':
            response = jsonify(success=True, data=dict(rules=rules, versions=versions, history=history))
            response.headers['Cache-Control'] = 'no-store'
            return response
        body = request.get_json(silent=True)
        if not isinstance(body, dict):
            return jsonify(success=False, message='请求格式无效'), 400
        try:
            if request.method == 'POST':
                words = body.get('words')
                if (not isinstance(words, list) or not 1 <= len(words) <= 50
                        or any(not isinstance(w, str) or not w.strip() or len(w) > 200 for w in words)):
                    raise ValueError('一次可测 1–50 个词，每词最多 200 字')
                edits = body.get('draft', {})
                if not isinstance(edits, dict):
                    raise ValueError('草稿格式无效')
                draft = {k: clean_rule(k, v) for k, v in edits.items()}
                aliases = ReviewAliases()
                return jsonify(success=True, data=dict(current=evaluate(words, rules, aliases),
                    draft=evaluate(words, {**rules, **draft}, aliases) if draft else None, versions=versions))
            name = body.get('name')
            if not isinstance(name, str) or name not in FIELDS:
                raise ValueError('未知规则场景')
            value = clean_rule(name, body.get('value'))
            expected = body.get('version')
            if type(expected) is not int or expected != versions[name]:
                return jsonify(success=False, message='规则版本冲突，请重新加载后核对'), 409
            before, after = set(flatten(rules[name])), set(flatten(value))
            changes = dict(added=sorted(after-before), removed=sorted(before-after))
            try:
                version = save_rule_version(name, value.get('categories') if name == 'meme_stopwords'
                                            else value, expected, changes)
            except ValueError as exc:
                return jsonify(success=False, message=str(exc)), 409
            if name == 'tag_filters':
                bilibili._invalidate_tag_filters()
            if name == 'danmaku_filters':
                filters._invalidate_danmaku_filters()
            invalidate()
            return jsonify(success=True, data=dict(version=version, value=value))
        except ValueError as exc:
            return jsonify(success=False, message=str(exc)), 400
