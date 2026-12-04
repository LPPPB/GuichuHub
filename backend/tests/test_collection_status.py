import json
import os
from pathlib import Path
import subprocess
import sys



def test_status_from_new_api_processes(clean_postgres_data, tmp_path):
    database = tmp_path / 'database-url'
    database.write_text(clean_postgres_data, encoding='utf-8')
    env = {**os.environ, 'KICHU_DATABASE_URL_FILE': str(database), 'PYTHONIOENCODING': 'utf-8'}
    setup = "from storage.runtime import configure_postgres_runtime; configure_postgres_runtime('offline'); "
    def process(script):
        return subprocess.check_output([sys.executable, '-c', setup + script], env=env,
                                       cwd=Path(__file__).resolve().parents[1], encoding='utf-8')

    api = ("from app import app; import json; "
           "data=app.test_client().get('/api/status').get_json()['data']; "
           "print(json.dumps([data['collection_status'],data['observation_status']]))")
    def read():
        return json.loads(process(api).splitlines()[-1])
    assert read()[0]['phase'] == 'unknown'
    for phase in ('waiting', 'running', 'success'):
        process(f"from jobs.collection_status import full_phase; full_phase('{phase}', 'scheduled')")
        assert read()[0]['phase'] == phase
    timestamp = read()[0]['last_scheduled_success_at']
    process("from jobs.collection_status import *; full_phase('failed','startup','lock_timeout'); "
            "publish_observation(observation('deferred',3,1,5,1,'time_budget'))")
    full, obs = read()
    assert full['last_scheduled_success_at'] == timestamp
    assert full['error_code'] == 'lock_timeout'
    assert (obs['observed'],obs['failed'],obs['remaining'],obs['cooldown'],obs['reason']) == (3,1,5,1,'time_budget')
    assert read() == [full, obs]


def test_historical_summary_excludes_private_queue(postgres_runtime):
    from jobs.collection_status import public_status
    postgres_runtime.state.save_setting('collection.observe_state', {
        'queue': ['private-video'], 'failures': {'private-video': {}},
        'summary': {'status': 'deferred', 'deferred': 5, 'observed': 2, 'updated_at': 123},
    }, 123)
    assert public_status()['observation_status'] == {
        'phase': 'deferred', 'remaining': 5, 'observed': 2, 'updated_at': 123}
