import asyncio
import logging
from datetime import date
from types import SimpleNamespace
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from qqmusic_api.utils.credential import Credential

from desktop.account import Account, Failure
from desktop.service import Transfers, download, download_directory, page, publish, quality_order


class AdapterTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        old = logging.root.manager.disable
        logging.disable(logging.CRITICAL)
        self.addCleanup(logging.disable, old)
        temporary = tempfile.TemporaryDirectory(prefix="musicdown-unit-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.api = Account(self.root)
        self.api.credential = Credential.from_cookies_dict({"musicid": 123, "musickey": "fixture-value"})

    def test_directories_and_nearest_quality(self):
        args = dict(directory=str(self.root))
        self.assertEqual(download_directory(dict(args, source="favorites")), self.root.resolve() / "我喜欢")
        self.assertEqual(download_directory(dict(args, source="daily")),
                         self.root.resolve() / "每日推荐" / date.today().isoformat())
        for title in ("../bad", "D:\\escape", "CON", "..", "NUL.txt"):
            dest = download_directory(dict(args, source="playlist", playlistTitle=title))
            self.assertEqual(dest.parent, self.root.resolve())
        self.assertEqual(quality_order("flac")[:3], ["flac", "ATMOS_51", "320"])
        self.assertEqual(quality_order("128")[:3], ["128", "320", "m4a"])

    async def test_qr_survives_polls_and_transient_failure(self):
        self.api.pending = ("id", "QQ", object(), "data:image/png;base64,abc")
        for name in ("SCAN", "OTHER", "CONF", "TIMEOUT"):
            with patch("desktop.account.login.check_qrcode", AsyncMock(return_value=(SimpleNamespace(name=name), None))):
                call = self.api.auth("login_poll", dict(loginId="id"))
                if name == "OTHER":
                    with self.assertRaisesRegex(Failure, "NETWORK"):
                        await call
                else:
                    result = await call
                    self.assertEqual(bool(result["qrDataUrl"]), name != "TIMEOUT")
        self.assertIsNone(self.api.pending)

    async def test_concurrent_transfers_and_cancellation(self):
        self.api.session_id = "session"
        self.api.session = AsyncMock(return_value=dict(sessionId="session"))
        active = set()
        async def transfer(api, job, emit):
            active.add(job["index"])
            try:
                await asyncio.Event().wait()
            finally:
                active.remove(job["index"])
        pool = Transfers()
        with patch("desktop.service.download", transfer):
            await pool.tick(self.api, dict(sessionId="session", jobs=[dict(index=i) for i in range(3)]))
            self.assertEqual(active, {0, 1, 2})
            await pool.stop()
            self.assertFalse(active)

    def test_protected_session_and_logout(self):
        self.api.replace(self.api.credential)
        self.assertNotIn(b"fixture-value", self.api.store.read_bytes())
        self.assertEqual(Account(self.root).credential.musicid, 123)
        self.api.replace(None)
        self.assertIsNone(Account(self.root).credential)

    async def test_authenticated_homepage_supplies_favorites_id(self):
        data = {"Info":{"BaseInfo":{"IsHost":1, "EncryptedUin":"owner",
                "Name":"A &amp; B", "Avatar":"http://thirdqq.qlogo.cn/face"}}}
        with patch("desktop.account.user.get_homepage", AsyncMock(return_value=data)):
            await self.api.load_profile()
        self.assertEqual(self.api.euin, "owner")
        self.assertEqual(self.api.profile, ("A & B", "https://thirdqq.qlogo.cn/face"))
        self.api.replace(None)
        self.assertIsNone(self.api.profile)

    async def test_current_account_and_cover(self):
        data = dict(songlist=[dict(mid="1", title="track", album=dict(mid="AB23"))])
        with patch("desktop.service.user.get_euin", AsyncMock(return_value="owner")) as owner, \
                patch("desktop.service.user.get_fav_song", AsyncMock(return_value=data)) as read:
            result = await page(self.api, "favorites_page", {}, 3)
            owner.assert_awaited_once_with(123)
            read.assert_awaited_once_with("owner", page=3, num=100, credential=self.api.credential)
            self.assertIn("M000AB23.jpg", result["items"][0]["coverUrl"])
            read.return_value = {"songlist": [], "dirinfo": {"dirid": 201}}
            self.assertTrue((await page(self.api, "favorites_page", {}, 1))["end"])
            read.return_value = {"songlist": []}
            with self.assertRaisesRegex(Failure, "INCOMPLETE_PAGE"):
                await page(self.api, "favorites_page", {}, 1)

    async def test_daily_fallback(self):
        link = "https://y.qq.com/n/ryqq/playlist/123"
        data = dict(code=1, data=dict(songs=[dict(mid="song", title="name")], songs_count=1))
        self.api.daily_recommendations = AsyncMock(return_value=data)
        result = await page(self.api, "collection_page", dict(kind="daily", shareUrl=link), 1)
        self.api.daily_recommendations.assert_awaited_once_with(link)
        self.assertEqual(result["items"][0]["mid"], "song")
        self.assertIsNone(result["items"][0]["coverUrl"])
        with self.assertRaises(ValueError):
            self.api._check_share_url("https://y.qq.com.example.org/")

    async def test_transfer_fallback_after_unusable_audio(self):
        attempts = []
        async def attempt(info, folder, quality, **kwargs):
            attempts.append(quality)
            self.assertFalse(kwargs["allow_fallback"])
            if len(attempts) == 1:
                return None
            dest = folder / "song.flac"
            dest.write_bytes(b"audio")
            return dict(path=dest, quality_used=quality)
        args = dict(song=dict(mid="1", title="test", artists=[], albumMid=None),
                    directory=str(self.root), quality="flac")
        valid = SimpleNamespace(info=SimpleNamespace(length=60))
        with patch("desktop.service.MusicDownloader.download_song", side_effect=attempt), \
                patch("desktop.service.File", side_effect=[None, valid]):
            result = await download(self.api, args, lambda event: None)
        self.assertEqual(attempts, ["flac", "ATMOS_51", "320"])
        self.assertEqual(result["qualityUsed"], "320")
        self.assertEqual(len(list(self.root.iterdir())), 1)

    async def test_failed_transfer_cleans_staging_and_preserves_existing(self):
        original = self.root / "same.mp3"
        original.write_bytes(b"original")

        async def fail(info, folder, quality, **kwargs):
            (folder / original.name).write_bytes(b"partial")
            (folder / "cover.jpg").touch()

        args = dict(song=dict(mid="1", title="same", artists=[], albumMid=None),
                    directory=str(self.root), quality="128")
        with patch("desktop.service.MusicDownloader.download_song", side_effect=fail):
            with self.assertRaisesRegex(Failure, "UNAVAILABLE"):
                await download(self.api, args, lambda event: None)
        self.assertEqual(list(self.root.iterdir()), [original])
        with tempfile.TemporaryDirectory(dir=self.root) as folder:
            new = Path(folder) / original.name
            new.write_bytes(b"retry")
            self.assertEqual(publish(new, self.root).read_bytes(), b"retry")
        self.assertEqual(original.read_bytes(), b"original")
