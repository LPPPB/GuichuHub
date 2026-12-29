"""All review endpoints require the existing administrator identity."""
import os
import time
from flask import jsonify, request
from services.meme_publication import get_meme_review_service, ReviewConflict, ReviewUnavailable


def register_meme_review_routes(app, require_admin, request_actor):
    @app.route('/api/admin/meme-review/model-keys', methods=['GET','PUT','POST','DELETE'])
    def model_keys():
        from services.model_keys import PROVIDERS, change_key, settings
        from services.meme_assistant import probe

        denied = require_admin()
        if denied:
            return denied

        def reply(status, **fields):
            response = jsonify(success=status==200, **fields)
            response.headers['Cache-Control'] = 'no-store'
            return response, status

        try:
            if request.method in ('PUT','POST','DELETE'):
                body = request.get_json(silent=True)
                expected = {'provider','key'} if request.method == 'PUT' else {'provider'}
                if not isinstance(body,dict) or set(body) != expected:
                    return reply(400, message='请检查请求字段')
                provider = body['provider']
                if not isinstance(provider,str) or provider not in PROVIDERS:
                    return reply(400, message='请选择支持的模型')
                if request.method == 'POST':
                    probe(provider)
                elif request.method == 'DELETE':
                    change_key(provider, None)
                else:
                    key = body['key']
                    if not isinstance(key,str) or key == request.headers.get('X-Write-Token'):
                        return reply(400, message='请使用模型供应商提供的 API Key')
                    change_key(provider, key)
            return reply(200, data=settings())
        except PermissionError:
            return reply(409, message='该密钥由服务器管理或未启用写入')
        except OSError:
            return reply(503, message='密钥存储不可用，请检查服务器配置')
        except ValueError as error:
            return reply(400, message=str(error))

    @app.errorhandler(ReviewUnavailable)
    def unavailable(error):
        return jsonify(success=False, code='meme_publication_unavailable', message='梗库数据暂不可用，请稍后重试'), 503
    def endpoint(action):
        def route():
            denied = require_admin()
            if denied:
                return denied
            svc, now, owner = get_meme_review_service(), int(time.time()), request_actor()
            body = request.get_json(silent=True) or {}
            if not isinstance(body, dict):
                return jsonify(success=False, message='参数必须是对象'), 400
            try:
                if action == 'assistant':
                    from services.meme_assistant import suggest
                    result = suggest(body, svc.overview(owner, now))
                elif action == 'history':
                    result = svc.history()
                elif action == 'alias-decision':
                    result = svc.classify_pair(owner, body['source'], body['target'],
                                               body['decision'], body['run_id'], now)
                elif action == 'overview':
                    from services.meme_assistant import capabilities
                    result = dict(svc.overview(owner, now), mode=os.environ.get('MEME_REVIEW_MODE', 'shadow'))
                    result['assistant'] = capabilities()
                elif action in ('dictionary', 'adjustments'):
                    result = svc.overview(owner, now)[action]
                elif action == 'evidence':
                    result = svc.evidence(request.args.get('board'), request.args.get('meme_id'), int(request.args.get('offset', 0)))
                elif action == 'draft':
                    result = svc.save_draft(owner, body['proposal'], body['revision'], now)
                elif action == 'preview':
                    result = svc.preview(body['proposal'], now)
                elif action == 'publish':
                    result = svc.publish(owner, body['request_id'], body['proposal'], body['token'], now)
                elif action == 'undo-preview':
                    result = svc.undo_preview(body['operation'], now, board=body.get('board'))
                elif action == 'undo':
                    result = svc.undo(owner, body['request_id'], body['operation'], body['token'], now, board=body.get('board'))
                else:
                    result = svc.cleanup_preview(now)
                response = jsonify(success=True, data=result)
                response.headers['Cache-Control'] = 'no-store'
                return response
            except ReviewConflict as error:
                return jsonify(success=False, conflict=True, message=str(error)), 409
            except (ValueError, KeyError, TypeError) as error:
                return jsonify(success=False, message=str(error)), 400
        return route

    for action, method in [('history','GET'), ('alias-decision','POST'), ('assistant','POST'), ('overview', 'GET'), ('dictionary', 'GET'), ('adjustments', 'GET'), ('evidence', 'GET'),
                           ('cleanup-preview', 'GET'), ('draft', 'PUT'), ('preview', 'POST'),
                           ('publish', 'POST'), ('undo-preview', 'POST'), ('undo', 'POST')]:
        app.add_url_rule('/api/admin/meme-review/'+action, 'meme-review-'+action, endpoint(action), methods=[method])
