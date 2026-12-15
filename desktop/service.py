import asyncio
import html
import os
from datetime import date
import re
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from mutagen import File, MutagenError
from qqmusic_api import album, songlist, user

from desktop.account import Failure
from downloader.music_downloader import MusicDownloader
from utils.quality import QUALITY_BEST_TO_WORST


def image(mid):
    if mid:
        return f"https://y.qq.com/music/photo_new/T002R800x800M000{mid}.jpg?max_age=2592000"


def song(row):
    album_info = row.get("album") or {}
    album_mid = album_info.get("mid") or None
    if album_mid and not re.fullmatch(r"[a-zA-Z0-9]+", album_mid):
        album_mid = None
    return dict(mid=row["mid"], title=row.get("title") or row["name"],
                artists=[artist["name"] for artist in row.get("singer") or []],
                albumMid=album_mid, albumTitle=album_info.get("name") or None,
                coverUrl=image(album_mid), qualities=None if row["mid"] else [])


def collection(row, kind):
    if kind == "album":
        mid = row.get("albummid") or row["mid"]
        return dict(id=mid, title=row["name"], coverUrl=image(mid))
    logo = row.get("logo") or ""
    host = urlsplit(logo).hostname or ""
    url = logo.replace("http://", "https://", 1)
    return dict(id=str(row.get("dissid") or row["disstid"]), title=row["dissname"],
                coverUrl=url if url.startswith("https://") and host.endswith((".qq.com", ".gtimg.cn")) else None)


async def page(api, command, args, number):
    kind = args.get("kind")
    share = args.get("shareUrl")
    if share:
        api._check_share_url(share)
    if command == "search":
        fn, key = {"song": (api.search, "songs"), "album": (api.search_album, "albums"),
                   "playlist": (api.search_playlist, "playlists")}[kind]
        result = await fn(args["keyword"], limit=20, page=number)
        if result["code"] != 0:
            raise Failure("NETWORK")
        rows = result[key]
        items = [song(r) if kind == "song" else collection(r, kind) for r in rows]
        return dict(items=items, total=None, end=len(rows) < 20)

    if command in ("favorites_page", "favorite_playlists"):
        if not api.euin:
            api.euin = await user.get_euin(api.credential.musicid)
        if not api.euin:
            raise Failure("NETWORK")
        if command == "favorite_playlists":
            data = await user.get_fav_songlist(api.euin, page=number, num=20, credential=api.credential)
            rows = data.get("v_list")
            if not isinstance(rows, list) or (not rows and data.get("hasmore")):
                raise Failure("INCOMPLETE_PAGE")
            items = []
            for row in rows:
                if not row.get("tid"):
                    continue
                item = collection(dict(dissid=row["tid"], dissname=html.unescape(row["name"]),
                    logo=row.get("logo") or row.get("albumPicUrl")), "playlist")
                item["songCount"] = row.get("songnum")
                items.append(item)
            # Disabled or deleted playlists may be counted but omitted by QQ.
            return dict(items=items, total=None if data.get("hasmore") else data.get("total"),
                        end=not data.get("hasmore"))
        data = await user.get_fav_song(api.euin, page=number, num=100, credential=api.credential)
        if not data.get("songlist") and not data.get("dirinfo") and not data.get("total_song_num"):
            raise Failure("INCOMPLETE_PAGE")
    elif kind == "daily":
        result = await api.daily_recommendations(share)
        if result["code"] != 1:
            raise Failure("UNAVAILABLE")
        daily = result["data"]
        data = dict(songlist=daily["songs"], total_song_num=daily["songs_count"])
        if number > 1:
            data = await songlist.get_detail(songlist_id=daily["id"], num=100, page=number,
                                             onlysong=True, credential=api.credential)
    elif kind == "album":
        rows = await album.get_song(args["id"], num=100, page=number)
        return dict(items=[song(row) for row in rows], total=None, end=len(rows) < 100)
    elif kind == "playlist":
        pid = args.get("id")
        if share:
            resolved = await api._resolve_share_url(share)
            pid = api._extract_playlist_id(resolved) or api._extract_playlist_id(share)
        if not pid:
            raise Failure("INVALID_SELECTION")
        data = await songlist.get_detail(songlist_id=int(pid), num=100, page=number,
                                         onlysong=True, tag=False, userinfo=False,
                                         credential=api.credential)
    else:
        raise Failure("INVALID_SELECTION")

    rows = data["songlist"]
    if not isinstance(rows, list) or data.get("songlist_size", 0) not in (0, len(rows)):
        raise Failure("INCOMPLETE_PAGE")
    total = data.get("total_song_num", 0)
    if type(total) is not int or total < 0:
        raise Failure("INCOMPLETE_PAGE")
    result = dict(items=[song(row) for row in rows], total=total, end=not rows)
    if kind == "playlist":
        result["playlistTitle"] = (data.get("dirinfo") or {}).get("title") or f"歌单-{pid}"
    return result


def download_directory(args):
    base = Path(args["directory"])
    if not base.is_dir():
        raise Failure("IO")
    source = args.get("source")
    parts = []
    if source == "daily":
        parts = ["每日推荐", date.today().isoformat()]
    elif source == "favorites":
        parts = ["我喜欢"]
    elif source == "playlist":
        title = html.unescape(args.get("playlistTitle") or "歌单")
        name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", title).strip()[:80].rstrip(" .") or "歌单"
        if re.fullmatch(r"(?i)(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])", name.split(".")[0].rstrip()):
            name = "_" + name
        parts = [name]
    directory = base.resolve()
    for part in parts:
        child = directory / part
        child.mkdir(exist_ok=True)
        if child.resolve().parent != directory or not child.is_dir():
            raise Failure("IO")
        directory = child.resolve()
    return directory


def publish(source, directory):
    target = directory / source.name
    index = 0
    while True:
        try:
            # Windows rename fails atomically if another download already owns this name.
            if os.name == "nt":
                source.rename(target)
            else:
                os.link(source, target)
                source.unlink()
            return target
        except FileExistsError:
            index += 1
            target = directory / f"{source.stem} ({index}){source.suffix}"


def quality_order(preferred):
    order = QUALITY_BEST_TO_WORST
    index = order.index(preferred)
    return sorted(order, key=lambda q: abs(order.index(q) - index))


async def download(api, args, emit, *, export=None):
    item = args["song"]
    info = dict(mid=item["mid"], name=item["title"],
                singer=[{"name": name} for name in item["artists"]],
                album={"mid": item["albumMid"]})
    directory = download_directory(args)
    downloader = MusicDownloader(api)
    for quality in quality_order(args["quality"]):
        with TemporaryDirectory(prefix=".musicdown-", dir=directory) as tmp:
            result = await downloader.download_song(
                info, Path(tmp), quality, return_info=True, allow_fallback=False,
                progress_callback=lambda done, total: emit(dict(bytesDone=done, bytesTotal=total or None)),
                processing_callback=lambda used: emit(dict(qualityUsed=used)))
            if not result:
                continue
            source = result["path"]
            if source.parent != Path(tmp):
                raise Failure("IO")
            try:
                audio = File(source)
                if audio is None or not audio.info.length:
                    continue
            except (ValueError, MutagenError):
                continue
            if export is None:
                output = publish(source, directory)
            else:
                relative = (directory / source.name).relative_to(Path(args["directory"]).resolve())
                output = await export(source, relative.as_posix())
            return dict(outputPath=str(output), qualityUsed=result["quality_used"])
    raise Failure("UNAVAILABLE")


class Transfers:
    """Run on the worker event loop; only Rust can admit jobs and choose paths."""

    def __init__(self):
        self.owner = None
        self.running = {}
        self.events = asyncio.Queue()

    async def stop(self):
        for task in self.running.values():
            task.cancel()
        await asyncio.gather(*self.running.values(), return_exceptions=True)
        self.running.clear()
        self.events = asyncio.Queue()
        self.owner = None

    async def _run(self, api, job):
        def emit(data):
            state = "processing" if "qualityUsed" in data else "downloading"
            self.events.put_nowait(dict(index=job["index"], state=state, **data))

        try:
            result = await download(api, job, emit)
            event = dict(state="succeeded", **result)
        except Failure as exc:
            event = dict(state="failed", errorCode=str(exc))
        except OSError:
            event = dict(state="failed", errorCode="IO")
        except Exception:
            event = dict(state="failed", errorCode="NETWORK")
        self.events.put_nowait(dict(index=job["index"], **event))

    async def tick(self, api, args):
        if not api.session_id or args["sessionId"] != api.session_id:
            raise Failure("AUTH_REQUIRED")
        jobs = args["jobs"]
        if jobs and not self.running:
            if (await api.session(include_profile=False))["sessionId"] != args["sessionId"]:
                raise Failure("AUTH_EXPIRED")
            self.owner = api.session_id
        for job in jobs:
            self.running[job["index"]] = asyncio.create_task(self._run(api, job))
        if not self.running:
            raise Failure("IO")
        try:
            events = [await asyncio.wait_for(self.events.get(), timeout=0.1)]
        except asyncio.TimeoutError:
            return []
        while not self.events.empty():
            events.append(self.events.get_nowait())
        for event in events:
            if event["state"] in ("failed", "succeeded"):
                self.running.pop(event["index"], None)
        return events


async def dispatch(api, command, args, emit):
    if command in ("session_get", "logout", "login_start", "login_poll", "login_verify", "login_cancel"):
        return await api.auth(command, args)
    if not api.session_id or args["sessionId"] != api.session_id:
        raise Failure("AUTH_REQUIRED")
    if args.get("page", 1) == 1 or command == "download":
        if (await api.session(include_profile=False))["sessionId"] != args["sessionId"]:
            raise Failure("AUTH_EXPIRED")
    if command == "lyrics_get":
        result = await api.get_lyrics(args["mid"])
        if result.get("code") != 0:
            raise Failure("NETWORK")
        return dict(lyric=result.get("lyric") or "", translation=result.get("trans") or "")
    if command == "play_resolve":
        # Keep the legacy order for clients without a separate playback preference.
        preferred = args.get("quality")
        if preferred is not None and preferred not in QUALITY_BEST_TO_WORST:
            raise Failure("INVALID_SELECTION")
        for quality in quality_order(preferred) if preferred else ("320", "128", "m4a", "flac"):
            result = await api.song_url(args["mid"], quality, allow_fallback=False)
            url = result.get("url") or ""
            parts = urlsplit(url)
            if parts.scheme in ("https", "http") and (parts.hostname or "").endswith((".qq.com", ".gtimg.cn")):
                return dict(url=parts._replace(scheme="https").geturl(), quality=quality)
        raise Failure("UNAVAILABLE")
    if command == "download":
        return await download(api, args, emit)
    if command in ("favorites_page", "favorite_playlists", "search", "collection_page"):
        try:
            return await page(api, command, args, args["page"])
        except (KeyError, AttributeError, TypeError, IndexError):
            raise Failure("INCOMPLETE_PAGE") from None
    raise Failure("INVALID_SELECTION")
