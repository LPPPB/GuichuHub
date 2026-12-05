"""Read-only operational summary for signed-in administrators."""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import text

from config import CRAWL_HOURS
from jobs.collection_status import public_status

ZONE = ZoneInfo("Asia/Shanghai")


def overview(session, actor, now):
    today = datetime.fromtimestamp(now, ZONE).replace(hour=0, minute=0, second=0, microsecond=0)
    start = today - timedelta(days=6)
    days = {(start + timedelta(days=i)).date().isoformat():
            dict(registered=None, observed=None, incomplete=False) for i in range(7)}
    full = "trigger_source in ('startup','manual','scheduled')"
    latest = session.execute(text(f"""
        select started_at, finished_at, trigger_source, status, stats->>'videos_registered' as registered
        from app.crawl_runs where {full} order by started_at desc, id desc limit 1
    """)).mappings().first()
    daily = session.execute(text(f"""
        select (to_timestamp(started_at) at time zone 'Asia/Shanghai')::date as day,
        sum((stats->>'videos_registered')::bigint) as registered,
        bool_or(not (stats ? 'videos_registered')) as incomplete
        from app.crawl_runs where {full} and finished_at is not null and started_at >= :start
        group by 1
    """), dict(start=int(start.timestamp())))
    for day, count, incomplete in daily:
        if str(day) in days:
            days[str(day)].update(registered=count, incomplete=incomplete)
    for day, count in session.execute(text("""
        select (to_timestamp(ts) at time zone 'Asia/Shanghai')::date, count(*)
        from app.video_observations where ts >= :start group by 1
    """), dict(start=int(start.timestamp()))):
        if str(day) in days:
            days[str(day)]['observed'] = count
    heartbeat = session.scalar(text("select heartbeat_at from app.worker_heartbeats where worker_id='worker'"))
    pending = session.scalar(text("select count(*) from app.tracking_requests where status='pending'"))
    review = session.scalar(text("""
        select (payload->>'last_run') is distinct from (payload->'reviewed'->>:actor)
        from app.meme_review_state where id=1
    """), dict(actor=actor))
    status = public_status()
    # A scheduled run belongs to its starting window even if it finishes after midnight.
    due = max(int((today + timedelta(days=offset, hours=int(hour))).timestamp())
              for offset in (-1, 0) for hour in CRAWL_HOURS.split(',')
              if (today + timedelta(days=offset, hours=int(hour))).timestamp() <= now)
    return dict(**status, now=now, heartbeat=heartbeat, scheduled_due=due,
                latest=dict(latest) if latest else None, pending=pending, review=bool(review),
                days=[dict(day=day, **values) for day, values in days.items()])
