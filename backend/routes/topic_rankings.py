import base64
from flask import Response, jsonify, request
from services import topic_rankings as topics


def register_topic_routes(app, require_admin):
    @app.get('/api/topics')
    def topic_list():
        return jsonify(success=True,data=topics.public_topics())

    @app.get('/api/topics/<slug>')
    def topic_detail(slug):
        p=(topics.catalog().get(slug) or {}).get('public')
        if not p:
            return jsonify(success=False,message='专题尚未公开'),404
        return jsonify(success=True,data={**topics.summary(p),'works':p['works']})

    @app.get('/api/topics/<slug>/cover')
    def topic_cover(slug):
        p=(topics.catalog().get(slug) or {}).get('public')
        if not p or not p['cover']:
            return Response(status=404)
        return Response(base64.b64decode(p['cover']), mimetype='image/jpeg',
                        headers={'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'})

    @app.route('/api/admin/topics', methods=['GET','POST'])
    @app.route('/api/admin/topics/<slug>', methods=['PUT','POST'])
    def topic_admin(slug=None):
        denied=require_admin()
        if denied:
            return denied
        body=request.get_json(silent=True) or {}
        if not isinstance(body,dict):
            return jsonify(success=False,message='参数必须是对象'),400
        try:
            if request.method=='GET':
                result=[]
                for t in topics.catalog().values():
                    result.append({**{k:v for k,v in t.items() if k not in ('works','public')},
                                   'published':bool(t['public']), 'works':list(t['works'].values()),
                                   'ranking': [r['bvid'] for r in topics.snapshot(t)['works']]})
            elif slug and request.method=='POST':
                topics.action(slug,body.get('action'),body.get('revision'))
                result=slug
            else:
                result=topics.edit(slug,body)
            return jsonify(success=True,data=result)
        except KeyError:
            return jsonify(success=False,message='专题不存在'),404
        except (ValueError,TypeError) as exc:
            return jsonify(success=False,message=str(exc)),400
