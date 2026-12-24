"""Host-side runner for private P0 reports. No access to database credentials."""
import argparse
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import subprocess
import tempfile

CN = timezone(timedelta(hours=8))
ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / 'backend/scripts/p0_daily.py'


def docker(*args, stdin=None):
    return subprocess.run(['docker', 'exec', *args], input=stdin, capture_output=True,
                          timeout=120, check=True).stdout.decode('utf-8').strip()


def generate(offset):
    mode = docker('kichiku-v3-worker-1', 'printenv', 'KICHU_POTENTIAL_FOLLOWUP_MODE')
    if mode not in ('dry_run', 'off', 'collect'):
        mode = 'unknown'
    output = docker('-i', '-e', 'PGOPTIONS=-c default_transaction_read_only=on',
                    '-e', f'P0_OFFSET={offset}', '-e', f'P0_MODE={mode}',
                    'kichiku-v3-api-1', 'python', '-', stdin=SCRIPT.read_bytes())
    return json.loads(output)


def publish(directory, day, offset, *, generate_report=generate):
    target = directory / (day if offset else 'preview-'+day)
    if target.exists():
        if not all((target/f).is_file() for f in ('report.json', 'report.md')):
            raise RuntimeError('Incomplete existing report')
        return False
    bundle = generate_report(offset)
    report = bundle['report']
    if report['date'] != day or report['preview'] != (offset == 0):
        raise ValueError('Report date mismatch')
    with tempfile.TemporaryDirectory(dir=directory) as temp:
        staged = Path(temp) / 'complete'
        staged.mkdir(mode=0o700)
        (staged/'report.md').write_text(bundle['markdown'], encoding='utf-8')
        (staged/'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2),
                                          encoding='utf-8')
        staged.rename(target)
    print(day, 'preview' if not offset else 'daily', 'alerts', len(report['alerts']))
    return True


def main():
    import fcntl
    parser = argparse.ArgumentParser()
    parser.add_argument('directory', type=Path)
    parser.add_argument('--preview', action='store_true')
    parser.add_argument('--since', type=datetime.fromisoformat)
    args = parser.parse_args()
    os.umask(0o077)
    args.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (args.directory/'.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        today = datetime.now(CN).date()
        count = min(7, (today-args.since.date()).days) if args.since else 1
        offsets = [0] if args.preview else range(1, count+1)
        for offset in offsets:
            publish(args.directory, (today-timedelta(days=offset)).isoformat(), offset)


if __name__ == '__main__':
    main()
