import asyncio
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from desktop.service import dispatch

with patch.object(sys, "path", [str(Path(__file__).resolve().parents[1] / "android/src/main/python"), *sys.path]):
    import mobile
    from desktop.library_cache import LibraryCache


def fake_account():
    return SimpleNamespace(session_id="session", credential=SimpleNamespace(musicid=123),
                           protect=lambda data, **kw: data[::-1],
                           auth=AsyncMock(return_value={}),
                           session=AsyncMock(return_value={"sessionId": "session"}))


class MobileLibrary(unittest.TestCase):
    def test_clear_only_finished_downloads(self):
        states = ("queued", "downloading", "processing", "succeeded", "failed")
        tasks = {s: dict(taskId=s, state=s) for s in states}
        requests = {"one": ({"quality": "320"}, dict(batchId="batch", tasks=list(tasks.values())))}
        self.assertEqual(mobile.clear_history(tasks, requests)["removedIds"], list(states[3:]))
        self.assertEqual(list(tasks), list(states[:3]))
        self.assertEqual(requests["one"][1]["tasks"], list(tasks.values()))
        self.assertEqual(mobile.clear_history(tasks, requests)["removedIds"], [])
        for task in tasks.values():
            task["state"] = "succeeded"
        mobile.clear_history(tasks, requests)
        self.assertEqual(requests["one"], (None, dict(batchId=None, tasks=[])))
        self.assertFalse(tasks)

    def test_cache_lifetime(self):
        account = fake_account()
        with tempfile.TemporaryDirectory() as directory:
            cache = LibraryCache(directory, account)
            page = dict(items=[dict(mid="example")])
            with patch("desktop.library_cache.date") as clock:
                clock.today.return_value.isoformat.return_value = "2000-01-01"
                for kind in cache.kinds:
                    cache.save(kind, page)
                    self.assertEqual(cache.load(kind), page)
            self.assertIsNone(cache.load("daily"))
            self.assertEqual(cache.load("favorites"), page)
            account.credential.musicid += 1
            self.assertIsNone(cache.load("favorites"))
            cache.path("daily").write_bytes(b"broken")
            self.assertIsNone(cache.load("daily"))
            cache.clear()
            self.assertFalse(list(Path(directory).iterdir()))

    def test_refresh_does_not_block_playback(self):
        from qqmusic_api.utils import device
        account = fake_account()
        old = dict(items=[dict(mid="old")], total=1, end=True)
        new = dict(items=[dict(mid="new"), *old["items"]], total=2, end=True)
        gate = asyncio.Event()
        calls, replies = [], {}

        async def service(api, command, args, emit):
            calls.append(command)
            if command == "play_resolve":
                gate.set()
                return args["mid"]
            await asyncio.wait_for(gate.wait(), 2)
            return new

        def commands():
            yield "session_get", {}
            yield "favorites_page", {}
            yield "favorites_page", {}
            yield "library_cached", dict(kind="favorites")
            yield "play_resolve", dict(listId=replies[4]["result"]["listId"], mid="old")
            for _ in range(5):
                yield "download_list", {}

        def requests():
            for i, (cmd, args) in enumerate(commands(), 1):
                yield json.dumps(dict(id=i, command=cmd, args=dict(sessionId="session", **args)))
            yield ""

        host = Mock()
        host.take.side_effect = requests()
        host.receive.side_effect = lambda raw: replies.update({json.loads(raw)["id"]: json.loads(raw)})
        cwd = os.getcwd()
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ), \
                patch.object(device, "device_path", None, create=True), patch("logging.disable"), \
                patch.dict(sys.modules, {"android.util": Mock()}), \
                patch("desktop.account.Account", return_value=account), patch("desktop.service.dispatch", service):
            host.getFilesDir.return_value.getAbsolutePath.return_value = directory
            cache = LibraryCache(directory, account)
            cache.save("favorites", old)
            try:
                mobile.start(host)
            finally:
                os.chdir(cwd)
            self.assertEqual(calls, ["favorites_page", "play_resolve"])
            self.assertEqual(replies[5]["result"], "old")
            self.assertEqual(replies[2]["result"], replies[3]["result"])
            self.assertEqual(replies[2]["result"]["items"], new["items"])
            self.assertEqual(cache.load("favorites"), new)


class MobilePlayback(unittest.IsolatedAsyncioTestCase):
    async def test_concurrent_session_check(self):
        account = fake_account()
        check = account.session
        mobile.reuse_session(account)
        await asyncio.gather(*(account.session(include_profile=False) for _ in range(3)))
        self.assertEqual(check.await_count, 1)
        account.session_id = None
        await account.session(include_profile=False)
        self.assertEqual(check.await_count, 2)

    async def test_quality_fallback_and_lrc(self):
        account = fake_account()
        account.song_url = AsyncMock(side_effect=[{}, dict(url="https://music.qq.com/example")])
        account.get_lyrics = AsyncMock(return_value=dict(code=0, lyric="[00:01]song", trans="译"))
        args = dict(sessionId="session", mid="test", quality="320")
        result = await dispatch(account, "play_resolve", args, None)
        self.assertEqual(account.song_url.await_args_list[0].args[1], "320")
        self.assertEqual(result["quality"], account.song_url.await_args.args[1])
        self.assertEqual(await dispatch(account, "lyrics_get", args, None),
                         dict(lyric="[00:01]song", translation="译"))

    async def test_saved_playlists(self):
        account = fake_account()
        account.euin = "user"
        data = dict(v_list=[dict(tid=42, name="A &amp; B", songnum=3)], hasmore=False)
        with patch("desktop.service.user.get_fav_songlist", AsyncMock(return_value=data)):
            page = await dispatch(account, "favorite_playlists", dict(sessionId="session", page=1), None)
        self.assertEqual(page["items"], [dict(id="42", title="A & B", songCount=3, coverUrl=None)])
        self.assertTrue(page["end"])
