"""Durable, public-safe diagnostics shared by the API and scheduled Worker."""
import time

from logger import get_logger
from storage.runtime_settings import load_runtime_setting, mutate_runtime_setting, save_runtime_setting

FULL = 'collection.full_status'
OBSERVE = 'collection.observation_summary'
logger = get_logger(__name__)


def full_phase(phase, trigger, error=None):
    now = int(time.time())

    def update(record):
        record.update(phase=phase, trigger=trigger, updated_at=now, error_code=error)
        if phase == 'success':
            record['last_success_at'] = now
            if trigger == 'scheduled':
                record['last_scheduled_success_at'] = now

    try:
        mutate_runtime_setting(FULL, {}, update)
    except Exception:
        logger.exception('Failed to persist full collection diagnostics')


def observation(phase, observed=0, failed=0, remaining=0, cooldown=0, reason=None):
    return dict(phase=phase, updated_at=int(time.time()), observed=observed,
                failed=failed, remaining=remaining, cooldown=cooldown, reason=reason)


def publish_observation(summary):
    try:
        save_runtime_setting(OBSERVE, summary)
    except Exception:
        logger.exception('Failed to persist observation diagnostics')


def public_status():
    full = load_runtime_setting(FULL, {})
    obs = load_runtime_setting(OBSERVE, {})
    if not obs:
        # Earlier production builds kept their public summary inside the private queue.
        state = load_runtime_setting('collection.observe_state', {})
        previous = state.get('summary') or {}
        if previous.get('status'):
            obs = {key: previous[key] for key in ('updated_at', 'observed', 'failed', 'cooldown', 'reason')
                   if key in previous}
            obs.update(phase=previous['status'], remaining=previous.get('deferred'))
    return {
        'collection_status': {k: full[k] for k in (
            'phase', 'trigger', 'updated_at', 'last_success_at', 'last_scheduled_success_at',
            'error_code') if k in full} or {'phase': 'unknown', 'updated_at': None},
        'observation_status': obs or {'phase': 'unknown', 'updated_at': None},
    }
