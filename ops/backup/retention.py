"""Prune only recognized backups after checking a newly published archive."""

import hashlib
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

PATTERN = re.compile(r"kichu_postgres_(\d{8}T\d{6}Z)\.dump")


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def prune(directory, fresh, *, apply=False, now=None, budget=8 * 1024**3):
    now = now or datetime.now(timezone.utc)
    directory = Path(directory)
    archives, empty = [], []
    for path in sorted(directory.iterdir(), reverse=True):
        match = PATTERN.fullmatch(path.name)
        if not match or path.is_symlink() or not path.is_file():
            continue
        stamp = match[1]
        dt = datetime.strptime(stamp, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
        meta = path.with_name(path.name + ".manifest.json")
        size = path.stat().st_size
        if meta.is_symlink():
            continue
        if not size and not meta.exists() and now - dt > timedelta(days=1):
            empty.append(path)
            continue
        if not size or not meta.is_file():
            continue
        record = json.loads(meta.read_text(encoding="utf-8"))
        if (record.get("dump_file") != path.name or record.get("created_at") != stamp
                or not re.fullmatch("[a-f0-9]{64}", record.get("sha256", ""))):
            raise ValueError(f"Invalid backup manifest for {path.name}")
        archives.append((dt, path, meta, size, record["sha256"]))

    if not archives or archives[0][1].name != fresh or not (
            timedelta(0) <= now - archives[0][0] < timedelta(hours=2)):
        raise ValueError("No fresh complete backup, refusing cleanup")
    protected = {}
    for dt, path, _, _, digest in archives:
        if dt.date() not in protected:
            if checksum(path) != digest:
                raise ValueError(f"Backup checksum mismatch for {path.name}")
            protected[dt.date()] = path
            if len(protected) == 7:
                break

    total = sum(row[3] for row in archives)
    remove = []
    for dt, path, meta, size, _ in reversed(archives):
        if path in protected.values() or (now - dt <= timedelta(days=14) and total <= budget):
            continue
        remove.append((path, meta))
        total -= size
    print(f"apply={apply} expire={len(remove)} empty={len(empty)} retained_bytes={total}", flush=True)
    if apply:
        for path, meta in remove:
            path.unlink()
            meta.unlink()
        for path in empty:
            path.unlink()
    if total > budget:
        raise RuntimeError("Protected backup days exceed storage target")
    return len(remove), len(empty)
