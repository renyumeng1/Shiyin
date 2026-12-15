"""Run with python -m desktop.worker or as a bundled console sidecar."""
import asyncio
import json
import logging
import os
import sys
from datetime import date
from desktop.library_cache import LibraryCache


async def serve(stream, output):
    from qqmusic_api.exceptions.api_exception import CredentialExpiredError, CredentialInvalidError
    from desktop.account import Account, Failure
    from desktop.service import Transfers, dispatch

    api = Account()
    cache = LibraryCache(api.store.parent, api)
    pending = {}

    async def stop_refresh():
        for task in pending.values():
            task.cancel()
        await asyncio.gather(*pending.values(), return_exceptions=True)
        pending.clear()

    async def refresh(kind, sid):
        cmd = "favorites_page" if kind == "favorites" else "collection_page"
        query = dict(sessionId=sid, page=1)
        if kind == "daily":
            query["kind"] = kind
        today = date.today()
        page = await asyncio.wait_for(dispatch(api, cmd, query, None), 45)
        if sid != api.session_id:
            raise Failure("AUTH_EXPIRED")
        if kind == "daily" and today != date.today():
            raise Failure("UNAVAILABLE")
        if cache.latest.get(kind) != (today, page):
            cache.save(kind, page)
            cache.latest[kind] = today, page
        return page

    transfers = Transfers()
    while line := await asyncio.to_thread(stream.readline):
        request_id = None

        def send(**fields):
            output.write(json.dumps(dict(id=request_id, **fields)).encode() + b"\n")
            output.flush()

        try:
            request = json.loads(line)
            request_id = request["id"]
            command, args = request["command"], request["args"]
            if command in ("library_cached", "library_refresh"):
                sid, kind = args["sessionId"], args["kind"]
                if not sid or sid != api.session_id:
                    raise Failure("AUTH_REQUIRED")
                if kind not in cache.kinds:
                    raise Failure("INVALID_SELECTION")
                if command == "library_cached":
                    result = cache.load(kind)
                else:
                    key = (sid, kind)
                    if key not in pending:
                        pending[key] = asyncio.create_task(refresh(kind, sid))
                    result = pending.pop(key).result() if pending[key].done() else {"pending": True}
            elif command == "download_tick":
                result = await transfers.tick(api, args)
            else:
                if command == "logout" or command.startswith("login_"):
                    await stop_refresh()
                    cache.latest.clear()
                if command == "logout":
                    await transfers.stop()
                    cache.clear()
                result = await dispatch(api, command, args, lambda event: send(progress=event))
            send(result=result)
        except Failure as error:
            send(error=str(error))
        except (CredentialExpiredError, CredentialInvalidError):
            api.session_id = api.euin = None
            send(error="AUTH_EXPIRED")
        except (ValueError, TypeError, KeyError):
            send(error="INVALID_SELECTION")
        except OSError:
            send(error="IO")
        except Exception:
            send(error="NETWORK")
        finally:
            if transfers.owner and transfers.owner != api.session_id:
                await transfers.stop()
    await stop_refresh()
    await transfers.stop()


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    protocol = sys.stdout.buffer
    # Keep the sink open through interpreter shutdown (including atexit callbacks).
    original = sys.stdout
    sys.stdout = sys.stderr = open(os.devnull, "w", encoding="utf-8", errors="replace")
    asyncio.run(serve(sys.stdin.buffer, protocol))
