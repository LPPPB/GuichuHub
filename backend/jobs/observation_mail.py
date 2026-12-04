"""Send review notices from the UP observation request queue."""

import time
from datetime import datetime
from textwrap import indent
from zoneinfo import ZoneInfo

import config
from logger import get_logger
from storage.repositories.state import StateRepository
from utils.alerter import send_observation_mail

logger = get_logger(__name__)
BEIJING_TIME = ZoneInfo('Asia/Shanghai')
RETRY_DELAYS = (60, 300, 900)
BATCH_SIZE = 10


def _deliver(request: dict) -> bool:
    payload = request['payload']
    kind = '停止观测' if payload['request_type'] == 'remove' else '添加观测'
    raw_name = payload['up'].get('name')
    name = ' '.join(raw_name.split()) if isinstance(raw_name, str) else ''
    reason = indent(payload['reason'] or '未填写', '  ')
    submitted = datetime.fromtimestamp(request['created_at'], BEIJING_TIME)
    subject = f'【GuichuHub】{kind}申请待审核'
    body = (
        f'收到一条新的{kind}申请。\n\n'
        f'UP 主：{name or "未知"}\n'
        f'MID：{request["mid"]}\n'
        f'提交时间（北京时间）：{submitted:%Y-%m-%d %H:%M:%S}\n'
        f'申请原因：\n{reason}\n\n'
        '请在「开发者后台 → UP主观测 → 申请审核」查看。'
    )
    return send_observation_mail(subject, body)


def run_observation_mail_queue(repository: StateRepository, *, now: int | None = None) -> None:
    if not config.UP_OBSERVATION_MAIL_TO:
        return
    now = int(time.time()) if now is None else now
    for _ in range(BATCH_SIZE):
        result = repository.process_due_observation_mail(_deliver, now, RETRY_DELAYS)
        if result is None:
            return
        request_id, status = result
        if status == 'failed':
            logger.warning('UP主观测申请提醒重试耗尽：%s', request_id)
