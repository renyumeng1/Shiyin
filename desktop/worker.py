"""Run with python -m desktop.worker or as a bundled console sidecar."""
import asyncio
import json
import logging
import os
import sys


async def serve(stream, output):
    from qqmusic_api.exceptions.api_exception import CredentialExpiredError, CredentialInvalidError
    from desktop.account import Account, Failure
    from desktop.service import Transfers, dispatch

    api = Account()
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
            if command == "download_tick":
                result = await transfers.tick(api, args)
            else:
                if command == "logout":
                    await transfers.stop()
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
    await transfers.stop()


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    protocol = sys.stdout.buffer
    # Keep the sink open through interpreter shutdown (including atexit callbacks).
    original = sys.stdout
    sys.stdout = sys.stderr = open(os.devnull, "w", encoding="utf-8", errors="replace")
    asyncio.run(serve(sys.stdin.buffer, protocol))
