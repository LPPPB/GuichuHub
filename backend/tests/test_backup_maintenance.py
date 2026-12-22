"""Backup retention and failure alert contracts."""

import hashlib
import json
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest

from ops.backup import notify_failure, retention

NOW = datetime(2026, 12, 22, 12, tzinfo=timezone.utc)


def archive(directory, age):
    stamp = (NOW - timedelta(days=age)).strftime("%Y%m%dT%H%M%SZ")
    path = directory / f"kichu_postgres_{stamp}.dump"
    path.write_bytes(b"dump")
    path.with_suffix(".dump.manifest.json").write_text(json.dumps({
        "dump_file": path.name, "created_at": stamp,
        "sha256": hashlib.sha256(b"dump").hexdigest(),
    }))
    return path


def test_retention_only_removes_expired_pairs_and_stale_empty_files(tmp_path):
    files = [archive(tmp_path, day) for day in range(17)]
    manual = tmp_path / "kichu_postgres_20260101T000000Z_manual.dump"
    manual.write_bytes(b"keep")
    incomplete = tmp_path / "kichu_postgres_20260101T010000Z.dump"
    incomplete.write_bytes(b"keep")
    empty = tmp_path / "kichu_postgres_20260101T000000Z.dump"
    empty.touch()
    assert retention.prune(tmp_path, files[0].name, now=NOW) == (2, 1)
    assert empty.exists() and files[-1].exists()
    retention.prune(tmp_path, files[0].name, now=NOW, apply=True)
    assert not empty.exists() and not files[-1].exists()
    assert not files[-1].with_suffix(".dump.manifest.json").exists()
    assert manual.exists() and incomplete.exists() and files[14].exists()


def test_capacity_preserves_distinct_backup_days_across_gap(tmp_path):
    files = [archive(tmp_path, day) for day in [0, 40, 41, 42, 43, 44, 45, 46]]
    with pytest.raises(RuntimeError, match="Protected"):
        retention.prune(tmp_path, files[0].name, now=NOW, apply=True, budget=20)
    assert all(p.exists() for p in files[:7]) and not files[-1].exists()


@pytest.mark.parametrize("problem", ["checksum", "stale", "missing"])
def test_no_cleanup_if_backup_unverified(tmp_path, problem):
    files = [archive(tmp_path, day) for day in range(18)]
    if problem == "checksum":
        files[0].write_bytes(b"broken")
    now = NOW + timedelta(hours=4) if problem == "stale" else NOW
    with pytest.raises(ValueError):
        retention.prune(tmp_path, "wrong" if problem == "missing" else files[0].name,
                        now=now, apply=True)
    assert all(p.exists() for p in files)


def test_alert_uses_only_dedicated_recipient(monkeypatch):
    smtp = MagicMock()
    monkeypatch.setattr(notify_failure.smtplib, "SMTP_SSL", smtp)
    env = dict(BACKUP_ALERT_TO="target@example.org", ALERT_SMTP_HOST="smtp.example.org",
               ALERT_SMTP_PORT="465", ALERT_SMTP_USER="sender@example.org",
               ALERT_SMTP_PASS="do-not-include", UP_OBSERVATION_MAIL_TO="other@example.org")
    notify_failure.send(env)
    msg = smtp.return_value.__enter__.return_value.send_message.call_args.args[0]
    assert msg["To"] == env["BACKUP_ALERT_TO"]
    assert "do-not-include" not in msg.get_content()
    assert "告警" in msg["Subject"]


def test_budget_removes_oldest_first_even_within_window(tmp_path):
    files = [archive(tmp_path, day) for day in range(10)]
    assert retention.prune(tmp_path, files[0].name, now=NOW, apply=True, budget=32) == (2, 0)
    assert all(p.exists() for p in files[:8])
    assert not any(p.exists() for p in files[8:])
