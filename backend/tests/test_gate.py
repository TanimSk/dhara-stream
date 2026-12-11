import re
import time

import pytest
from django.test import Client as HttpClient

from datetime import timedelta

from django.utils import timezone

from library.models import Category, ShareLink, Video
from utils.tokens import sign_playback

pytestmark = pytest.mark.django_db


def embed(video, referer="https://acme.com/course", **params):
    headers = {"HTTP_REFERER": referer} if referer else {}
    return HttpClient().get(f"/embed/{video.id}", params, **headers)


def session_from(resp):
    return re.search(r'"hls": "/v/([^/]+)/master\.m3u8"', resp.content.decode()).group(1)


def test_embed_on_allowed_domain(ready_video):
    r = embed(ready_video)
    assert r.status_code == 200
    assert "frame-ancestors 'self' https://dash.test app://dhara https://acme.com" in r["Content-Security-Policy"]
    assert "X-Frame-Options" not in r
    assert r["Referrer-Policy"] == "same-origin"
    assert "/static/hls.min.js" in r.content.decode()
    assert "dhara-key" not in r.content.decode()


@pytest.mark.parametrize("referer", ["https://evil.com/", "https://acme.com.evil.com/", None])
def test_embed_blocked_elsewhere(ready_video, referer):
    assert embed(ready_video, referer).status_code == 403


def test_embed_wildcard_and_dashboard(ready_video):
    assert embed(ready_video, "https://physics.school.org/").status_code == 200
    assert embed(ready_video, "https://dash.test/app/videos").status_code == 200


def test_direct_access_when_allowed(ready_video):
    ready_video.client.allow_direct = True
    ready_video.client.save()
    assert embed(ready_video, None).status_code == 200


def test_private_needs_valid_token(ready_video):
    ready_video.visibility = "private"
    ready_video.save()
    assert embed(ready_video).status_code == 403
    secret = ready_video.client.api_secret
    exp = int(time.time()) + 600
    assert embed(ready_video, token=sign_playback(secret, ready_video.id, exp), exp=exp).status_code == 200
    assert embed(ready_video, token=sign_playback("guess", ready_video.id, exp), exp=exp).status_code == 403
    past = int(time.time()) - 5
    assert embed(ready_video, token=sign_playback(secret, ready_video.id, past), exp=past).status_code == 403


def test_private_category_makes_video_private(ready_video):
    ready_video.category = Category.objects.create(client=ready_video.client, name="Paid", visibility="private")
    ready_video.save()
    assert embed(ready_video).status_code == 403


def test_playlists_and_key(ready_video):
    sess = session_from(embed(ready_video))
    http = HttpClient()
    ref = {"HTTP_REFERER": f"https://play.test/embed/{ready_video.id}"}

    master = http.get(f"/v/{sess}/master.m3u8", **ref)
    assert master.status_code == 200 and master["Content-Type"] == "application/vnd.apple.mpegurl"
    assert "RESOLUTION=1280x720" in master.content.decode() and "\n720.m3u8\n" in master.content.decode()

    variant = http.get(f"/v/{sess}/720.m3u8", **ref).content.decode()
    assert 'URI="key"' in variant
    segs = [l for l in variant.split("\n") if l and not l.startswith("#")]
    assert len(segs) == 2
    assert all(s.startswith(f"https://{'a' * 32}.r2.cloudflarestorage.com/dhara-acme/{ready_video.id}/720p/seg_0000") for s in segs)
    assert all("X-Amz-Signature=" in s for s in segs)

    key = http.get(f"/v/{sess}/key", **ref)
    assert key.status_code == 200 and key.content == bytes.fromhex(ready_video.aes_key)
    assert key["Cache-Control"] == "private, no-store"

    assert http.get(f"/v/{sess}/1080.m3u8", **ref).status_code == 404


def test_gate_rejects_foreign_or_forged_sessions(ready_video):
    sess = session_from(embed(ready_video))
    http = HttpClient()
    assert http.get(f"/v/{sess}/key", HTTP_ORIGIN="https://evil.com").status_code == 403
    assert http.get(f"/v/{sess}/master.m3u8", HTTP_REFERER="https://acme.com/").status_code == 403
    assert http.get(f"/v/{sess[:-3]}abc/key").status_code == 403
    # copied URL without headers still needs a live session (works only until it expires)
    assert http.get(f"/v/{sess}/key").status_code == 200


def test_suspended_client_stops_playback_immediately(ready_video):
    sess = session_from(embed(ready_video))
    ready_video.client.status = "suspended"
    ready_video.client.save()
    assert embed(ready_video).status_code == 403
    assert HttpClient().get(f"/v/{sess}/key").status_code == 403


def test_not_ready_video_is_not_found(ready_video):
    ready_video.status = Video.Status.UPLOADING
    ready_video.save()
    assert embed(ready_video).status_code == 404


def test_portrait_master_uses_pixel_size(ready_video):
    ready_video.renditions = [{"height": 720, "width": 720, "pixel_height": 1280, "bandwidth": 2000000, "codecs": "", "segments": 2}]
    ready_video.save()
    sess = session_from(embed(ready_video))
    body = HttpClient().get(f"/v/{sess}/master.m3u8").content.decode()
    assert "RESOLUTION=720x1280" in body and "CODECS" not in body


def test_mp4_redirects_to_presigned_url(ready_video):
    ready_video.source = Video.Source.MP4
    ready_video.save()
    r = embed(ready_video)
    sess = re.search(r'"hls": "/v/([^/]+)/video\.mp4"', r.content.decode()).group(1)
    red = HttpClient().get(f"/v/{sess}/video.mp4")
    assert red.status_code == 302 and f"/{ready_video.id}/video.mp4?" in red["Location"]


# ---------------- share links ----------------


def shared(video, hours=1):
    video.share_enabled = True
    video.save()
    return ShareLink.objects.create(video=video, expires_at=timezone.now() + timedelta(hours=hours))


def open_share(link, referer=None):
    headers = {"HTTP_REFERER": referer} if referer else {}
    return HttpClient().get(f"/embed/share/{link.code}", **headers)


def test_share_link_plays_anywhere(ready_video):
    link = shared(ready_video)
    for referer in (None, "https://random-blog.example/post"):  # typed into the address bar, or embedded elsewhere
        r = open_share(link, referer)
        assert r.status_code == 200, referer
        assert "frame-ancestors" not in r.get("Content-Security-Policy", "")
        s = session_from(r)
        assert HttpClient().get(f"/v/{s}/master.m3u8", HTTP_REFERER="https://play.test/").status_code == 200
    # The regular embed URL is still domain-locked.
    assert embed(ready_video, referer="https://random-blog.example/post").status_code == 403


def test_share_link_states(ready_video):
    link = shared(ready_video)
    assert HttpClient().get("/embed/share/doesnotexist123").status_code == 404
    link.expires_at = timezone.now() - timedelta(minutes=1)
    link.save()
    assert open_share(link).status_code == 410

    link = shared(ready_video)
    ready_video.visibility = "private"
    ready_video.save()
    assert open_share(link).status_code == 403  # private pauses share links
    ready_video.visibility = "public"
    ready_video.share_enabled = False
    ready_video.save()
    assert open_share(link).status_code == 403


def test_share_session_ends_with_the_link(ready_video):
    link = shared(ready_video)
    s = session_from(open_share(link))
    ok_ref = {"HTTP_REFERER": "https://play.test/"}
    assert HttpClient().get(f"/v/{s}/key", **ok_ref).status_code == 200
    link.delete()  # revoked mid-playback
    assert HttpClient().get(f"/v/{s}/key", **ok_ref).status_code == 403
    assert HttpClient().get(f"/v/{s}/720.m3u8", **ok_ref).status_code == 403


def test_share_session_expires_with_the_link(ready_video):
    from utils.tokens import make_session, read_session

    s = make_session(ready_video.id, None, share_id=1, until=time.time() - 1)
    assert read_session(s) is None
    s = make_session(ready_video.id, None, share_id=1, until=time.time() + 60)
    assert read_session(s)["s"] == 1


def test_unlimited_share_link_plays(ready_video):
    ready_video.share_enabled = True
    ready_video.save()
    link = ShareLink.objects.create(video=ready_video, expires_at=None)
    r = open_share(link)
    assert r.status_code == 200
    s = session_from(r)
    assert HttpClient().get(f"/v/{s}/key", HTTP_REFERER="https://play.test/").status_code == 200
