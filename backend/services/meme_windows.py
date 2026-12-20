"""Rolling publication windows for the two meme boards, in Unix seconds."""

WINDOW_DAYS = {'hot_memes': 14, 'meme_materials': 30}


def video_expiry(board, video, now):
    published = video.get('pub_date')
    if type(published) is not int or not 0 < published <= now:
        return None
    # The exact cutoff second is still eligible.
    expiry = published + WINDOW_DAYS[board] * 86400 + 1
    return expiry if now < expiry else None


def recent_videos(board, videos, now):
    return [v for v in videos if video_expiry(board, v, now)]
