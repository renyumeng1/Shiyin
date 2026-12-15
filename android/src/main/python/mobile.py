"""Android host for the shared QQ account, library and audio services."""
import asyncio
import json
import logging
import os
import secrets
import tempfile
import time
from datetime import date
from desktop.library_cache import LibraryCache
from pathlib import Path

def uid():
    return secrets.token_hex(12)


def clear_history(tasks, requests):
    removed = [tid for tid, task in tasks.items() if task["state"] in ("succeeded", "failed")]
    if removed:
        for tid in removed:
            del tasks[tid]
        for request_id, (args, response) in requests.items():
            response["tasks"] = [t for t in response["tasks"] if t["taskId"] in tasks]
            if not response["tasks"]:
                # Retain only an idempotency marker so retries cannot download cleared songs again.
                requests[request_id] = (None, dict(batchId=None, tasks=[]))
    return dict(removedIds=removed)


def reuse_session(account):
    """Share a recent credential check across foreground refresh, lyrics and playback."""
    check = account.session
    lock = asyncio.Lock()
    checked = None
    expires = 0

    async def session(*, include_profile=True):
        nonlocal checked, expires
        async with lock:
            if (not include_profile and checked and checked == account.session_id
                    and time.monotonic() < expires):
                return dict(state="signedIn", sessionId=checked)
            result = await check(include_profile=include_profile)
            checked = result["sessionId"]
            expires = time.monotonic() + 60
            return result

    account.session = session


def start(host):
    root = Path(str(host.getFilesDir().getAbsolutePath()))
    os.environ["MUSICDOWN_HOME"] = str(root)
    os.environ["HOME"] = str(root)
    os.chdir(root)
    logging.disable(logging.CRITICAL)
    from qqmusic_api.utils import device
    device.device_path = root / "device.json"
    from desktop.account import Account, Failure
    from desktop.service import dispatch, download
    from android.util import Log
    from qqmusic_api.exceptions.api_exception import CredentialExpiredError, CredentialInvalidError

    def protect(data, *, decrypt=False):
        try:
            return bytes(host.protect(data, decrypt))
        except Exception as exc:
            raise OSError("Device key unavailable") from exc

    def send(**message):
        host.receive(json.dumps(message, ensure_ascii=True))

    async def run():
        account = Account(root / "config", protect=protect)
        reuse_session(account)
        cache = LibraryCache(root, account)
        lists, tasks, requests, running = {}, {}, {}, {}
        queue = []
        limit = 4
        owner = None
        refreshing = {}

        async def transfer(task, job, destination):
            def update(state, **data):
                task.update(state=state, seq=task["seq"] + 1, **data)
                send(event="download_progress", task=task)
            def progress(data):
                update("processing" if "qualityUsed" in data else "downloading", **data)
            async def export(source, relative):
                # A document tree isn't a POSIX filesystem. Stream directly from
                # the validated staging file into the selected document provider.
                return await asyncio.to_thread(host.publish, destination, str(source), relative)
            try:
                update("downloading")
                with tempfile.TemporaryDirectory(dir=str(host.getCacheDir().getAbsolutePath())) as tmp:
                    job["directory"] = tmp
                    result = await download(account, job, progress, export=export)
                    update("succeeded", **result)
            except Failure as exc:
                update("failed", errorCode=str(exc))
            except Exception as exc:
                import traceback
                frames = [(f.name, f.lineno) for f in traceback.extract_tb(exc.__traceback__)]
                Log.e("Shiyin", f"Export {type(exc).__name__} errno={getattr(exc, 'errno', None)} {frames}")
                update("failed", errorCode="IO")
            finally:
                running.pop(task["taskId"], None)
                refill()

        def refill():
            while queue and len(running) < limit:
                args = queue.pop(0)
                running[args[0]["taskId"]] = asyncio.create_task(transfer(*args))

        async def reset():
            queue.clear()
            pending = list(running.values())
            for future in pending:
                future.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            tasks.clear()
            lists.clear()
            cache.latest.clear()
            requests.clear()

        async def handle(cmd, args):
            nonlocal limit
            if cmd in {"session_get", "logout", "login_start", "login_poll", "login_verify", "login_cancel"}:
                if cmd == "logout":
                    await reset()
                    cache.clear()
                return await account.auth(cmd, args)
            if not owner or args.get("sessionId") != owner or owner != account.session_id:
                raise Failure("AUTH_REQUIRED")
            if cmd == "download_watch":
                return None
            if cmd == "download_clear":
                return clear_history(tasks, requests)
            if cmd == "download_list":
                return [t for t in tasks.values() if not args.get("batchId") or t["batchId"] == args["batchId"]]
            cached = cmd == "library_cached"
            if cached:
                kind = args["kind"]
                if kind not in cache.kinds:
                    raise Failure("INVALID_SELECTION")
                cmd = "favorites_page" if kind == "favorites" else "collection_page"
                args = dict(sessionId=owner)
                if kind == "daily":
                    args["kind"] = kind
            if cmd in ("favorites_page", "favorite_playlists", "search", "collection_page"):
                cursor = args.pop("cursor", None)
                lid, number = uid(), 1
                if cursor:
                    lid, index = cursor.split(":")
                    number = int(index)
                    entry = lists.get(lid)
                    if not entry or (cmd, args) != entry["query"] or number < 2 or number > len(entry["pages"])+1:
                        raise Failure("STALE_LIST")
                    if number <= len(entry["pages"]):
                        return entry["pages"][number-1]
                    if entry["pages"][-1]["nextCursor"] != cursor:
                        raise Failure("STALE_LIST")
                else:
                    entry = dict(query=(cmd, args), items={}, pages=[], count=0)
                key = None
                if not cursor:
                    if cmd == "favorites_page":
                        key = "favorites"
                    elif cmd == "collection_page" and args.get("kind") == "daily" and not args.get("shareUrl"):
                        key = "daily"
                stamp = date.today() if key == "daily" else None
                if cached:
                    current = cache.latest.get(key)
                    if current and current[0] == stamp and current[2] in lists:
                        return lists[current[2]]["pages"][0]
                    result = cache.load(key)
                    if result is None:
                        return None
                else:
                    result = await dispatch(account, cmd, dict(args, page=number), None)
                    if account.session_id != args["sessionId"]:
                        raise Failure("AUTH_EXPIRED")
                if key:
                    previous = cache.latest.get(key)
                    if stamp and stamp != date.today():
                        raise Failure("STALE_LIST")
                    if previous and previous[:2] == (stamp, result) and previous[2] in lists:
                        return lists[previous[2]]["pages"][0]
                total = result.get("total")
                rows = result["items"]
                count = entry["count"] + len(rows)
                if cmd == "favorite_playlists" and result["end"]:
                    total = count
                end = result["end"] if total is None else count == total
                if total is not None and (count > total or (not rows and not end)):
                    raise Failure("INCOMPLETE_PAGE")
                fresh = []
                for row in rows:
                    item_id = row.get("mid") or row.get("id")
                    if item_id and item_id in entry["items"]:
                        continue
                    if item_id:
                        entry["items"][item_id] = row
                    fresh.append(row)
                if rows and not fresh:
                    raise Failure("INCOMPLETE_PAGE")
                page = dict(listId=lid, items=fresh, total=total,
                            nextCursor=None if end else f"{lid}:{number+1}")
                entry["pages"].append(page)
                entry["count"] = count
                entry["title"] = result.get("playlistTitle")
                lists[lid] = entry
                if key:
                    cache.latest[key] = (stamp, result, lid)
                    if not cached:
                        cache.save(key, result)
                return page
            entry = lists.get(args.get("listId"))
            if not entry:
                raise Failure("STALE_LIST")
            def track(mid):
                row = entry["items"].get(mid)
                if not mid or not row or row.get("mid") != mid:
                    raise Failure("INVALID_SELECTION")
                return row
            if cmd in ("play_resolve", "lyrics_get"):
                track(args["mid"])
                return await dispatch(account, cmd, dict(sessionId=owner, mid=args["mid"],
                                      quality=args.get("quality")), None)
            if cmd != "download_start":
                raise Failure("INVALID_SELECTION")
            request = args["requestId"]
            if request in requests:
                original, response = requests[request]
                if original is not None and original != args:
                    raise Failure("INVALID_SELECTION")
                return response
            songs = [track(mid) for mid in dict.fromkeys(args["selectedMids"])]
            if not songs:
                return dict(batchId=None, tasks=[])
            dest = args["destinationId"]
            if not host.hasDestination(dest):
                raise Failure("IO")
            concurrency = args.get("concurrency", 4)
            from utils.quality import QUALITY_BEST_TO_WORST
            quality = args["quality"]
            if type(concurrency) != int or not 1 <= concurrency <= 10 or quality not in QUALITY_BEST_TO_WORST:
                raise Failure("INVALID_SELECTION")
            limit = concurrency
            source_cmd, query = entry["query"]
            source = "favorites" if source_cmd == "favorites_page" else query.get("kind")
            batch = uid()
            created = []
            for row in songs:
                task = dict(batchId=batch, taskId=uid(), mid=row["mid"], seq=0, state="queued",
                            bytesDone=0, bytesTotal=None, qualityRequested=quality, qualityUsed=None,
                            outputPath=None, errorCode=None)
                created.append(task)
                tasks[task["taskId"]] = task
                queue.append((task, dict(song=row, quality=quality, source=source,
                                         playlistTitle=entry.get("title")), dest))
            response = dict(batchId=batch, tasks=created)
            requests[request] = (args, response)
            refill()
            return response

        async def respond(cmd, args, ids):
            try:
                response = dict(result=await handle(cmd, args))
            except asyncio.CancelledError:
                response = dict(error=dict(code="AUTH_REQUIRED", retryable=False))
            except Exception as exc:
                code = "NETWORK"
                if isinstance(exc, Failure):
                    code = str(exc)
                elif isinstance(exc, (CredentialExpiredError, CredentialInvalidError)):
                    code = "AUTH_EXPIRED"
                    account.session_id = None
                elif isinstance(exc, (KeyError, ValueError, TypeError)):
                    code = "INVALID_SELECTION"
                elif isinstance(exc, OSError):
                    code = "IO"
                response = dict(error=dict(code=code, retryable=code in ("NETWORK","IO","RATE_LIMITED","UNAVAILABLE")))
            for request_id in ids:
                send(id=request_id, **response)

        async def stop_refresh():
            pending = [task for task, _ in refreshing.values() if not task.done()]
            refreshing.clear()
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)

        while True:
            raw = await asyncio.to_thread(host.take)
            if not raw:
                await stop_refresh()
                await reset()
                return
            msg = json.loads(str(raw))
            cmd, args = msg["command"], msg["args"]
            if cmd == "logout" or cmd.startswith("login_") or owner != account.session_id:
                await stop_refresh()
            # A slow refresh must not block a cached read or playback. Coalesce
            # duplicate foreground and tab events within the same session.
            if owner and owner == args.get("sessionId") and not args.get("cursor") and (
                cmd == "favorites_page" or (cmd == "collection_page" and
                args.get("kind") == "daily" and not args.get("shareUrl"))
            ):
                task, ids = refreshing.get(cmd, (None, None))
                if task and not task.done():
                    ids.append(msg["id"])
                else:
                    ids = [msg["id"]]
                    refreshing[cmd] = asyncio.create_task(respond(cmd, args, ids)), ids
                continue
            await respond(cmd, args, [msg["id"]])
            if owner != account.session_id:
                await stop_refresh()
                await reset()
                owner = account.session_id
    asyncio.run(run())
