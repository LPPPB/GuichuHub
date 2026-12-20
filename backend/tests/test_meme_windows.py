from unittest.mock import Mock

import pytest

from services.meme_publication import MemePublicationService
from services.meme_windows import recent_videos
from tests.collection_samples import NOW, raw_video
from tests.test_discovery_budget import setup
from tests.test_meme_review_domain import hit


@pytest.mark.parametrize('board,days', [('hot_memes', 14), ('meme_materials', 30)])
def test_boundary_and_bad_dates(board, days):
    cutoff = NOW - days * 86400
    rows = [dict(pub_date=t) for t in (cutoff, NOW, cutoff-1, NOW+1, 0, None, 'bad')]
    assert recent_videos(board, rows + [{}], NOW) == rows[:2]


def test_old_high_views_do_not_consume_meme_slots():
    old = [raw_video(str(i), tid=22, pubdate=NOW-40*86400) for i in range(30)]
    fresh = raw_video('fresh', tid=22)
    recent = raw_video('recent', tid=22, pubdate=NOW-20*86400)
    context, discovery, _ = setup(old + [fresh, recent])
    result = discovery.discover_candidates(context=context, official_snapshot=None, pending=[], now=NOW)
    assert [v['bvid'] for v in result.derived['kichu']] == [str(i) for i in range(30)]
    assert [v['bvid'] for v in result.derived['hot_memes_kichu']] == ['fresh']
    assert [v['bvid'] for v in result.derived['meme_materials_kichu']] == ['fresh', 'recent']


def test_retained_run_drops_expired_evidence_and_recalculates():
    hits = [hit('测试梗', str(i)) for i in range(3)]
    for h, age in zip(hits, [14, 1, 20]):
        h['video']['pub_date'] = NOW - age * 86400
    source = dict(evidence=hits, evidence_complete=True, cards=[])
    session = Mock()
    session.execute.return_value.mappings.return_value.first.return_value = dict(
        finished_at=NOW, boards={'hot_memes': source})
    state = dict(latest={'hot_memes': 'old'}, dictionary=[], dictionary_version=0,
                 adjustments=[], redirects={})
    service = MemePublicationService(None)
    result = service._render(session, state, NOW, [])
    assert result['expires_at'] == NOW + 1
    assert result['boards']['hot_memes'][0]['total_views'] == 1000000
    assert service._render(session, state, NOW+1, [])['boards']['hot_memes'] == []
    assert len(source['evidence']) == 3


def test_old_seed_and_hot_tag_are_removed_before_counting():
    from collectors.bilibili import get_hot_memes, get_meme_materials
    from tests.test_meme_review_evidence import video

    word = '华强买瓜'
    old = dict(video('old', [word]), title=word, pub_date=NOW-31*86400,
               seed_search_ranks={word: 1})
    middle = dict(video('middle', [word]), title=word, pub_date=NOW-20*86400)
    fresh = dict(video('fresh', [word]), title=word, pub_date=NOW-86400)
    evidence = []
    assert not get_hot_memes([old, middle, fresh], [], [], [], now=NOW, evidence=evidence)
    assert all(h['bvid'] == 'fresh' for h in evidence)
    evidence = []
    cards = get_meme_materials([old, middle, fresh], [], [word], now=NOW, evidence=evidence)
    assert {v['bvid'] for v in cards[0]['related_videos']} == {'fresh', 'middle'}
    assert all(h['bvid'] != 'old' for h in evidence)
