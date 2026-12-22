"""Send a minimal backup failure notice independently of Docker."""

import os
import shutil
import smtplib
import ssl
from datetime import datetime
from email.message import EmailMessage
from email.utils import formatdate


def send(env):
    recipient = env["BACKUP_ALERT_TO"].strip()
    if not recipient or any(c in recipient for c in ",;\r\n "):
        raise ValueError("Expected one backup alert address")
    user = env["ALERT_SMTP_USER"]
    msg = EmailMessage()
    msg["From"] = user
    msg["To"] = recipient
    msg["Date"] = formatdate(localtime=True)
    prefix = "【测试演练】" if env.get("BACKUP_ALERT_TEST") == "1" else "【告警】"
    msg["Subject"] = prefix + "GuichuHub 数据库备份或清理失败"
    msg.set_content(
        f"{datetime.now().astimezone():%Y-%m-%d %H:%M:%S %z}，备份任务未成功完成。\n"
        f"系统盘剩余 {shutil.disk_usage('/').free / 1024**3:.1f} GiB。\n"
        "请核对最新备份和校验清单，查看 journalctl -u kichiku-backup.service -n 50。\n"
        "修复后执行 systemctl start kichiku-backup.service 并核实结果。"
    )
    with smtplib.SMTP_SSL(env["ALERT_SMTP_HOST"], int(env["ALERT_SMTP_PORT"]),
                          context=ssl.create_default_context(), timeout=25) as smtp:
        smtp.login(user, env["ALERT_SMTP_PASS"])
        smtp.send_message(msg)
    print("Backup notice accepted by SMTP")


if __name__ == "__main__":
    try:
        send(os.environ)
    except Exception as error:
        raise SystemExit(f"Backup alert failed: {type(error).__name__}") from None
