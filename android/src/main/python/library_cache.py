"""Account-scoped first-page snapshots. Session IDs and playback URLs stay in memory."""
import hashlib
import json
import os
from datetime import date
from pathlib import Path
from tempfile import NamedTemporaryFile


class LibraryCache:
    kinds = ("favorites", "daily")

    def __init__(self, directory, account):
        self.directory = Path(directory)
        self.account = account
        self.latest = {}

    def path(self, kind):
        if kind not in self.kinds:
            raise ValueError("invalid library kind")
        return self.directory / (kind + ".cache")

    def owner(self):
        musicid = self.account.credential.musicid
        if not musicid:
            raise ValueError("missing account")
        return hashlib.sha256(str(musicid).encode()).hexdigest()

    def load(self, kind):
        path = self.path(kind)
        try:
            data = json.loads(self.account.protect(path.read_bytes(), decrypt=True))
            if data["owner"] != self.owner():
                return None
            if kind == "daily" and data["day"] != date.today().isoformat():
                return None
            return data["page"]
        except (OSError, ValueError, TypeError, KeyError):
            return None

    def save(self, kind, page):
        path = self.path(kind)
        try:
            payload = dict(owner=self.owner(), day=date.today().isoformat(), page=page)
            encoded = self.account.protect(json.dumps(payload, ensure_ascii=False).encode())
            temp = NamedTemporaryFile(dir=self.directory, delete=False)
            try:
                with temp:
                    temp.write(encoded)
                os.replace(temp.name, path)
            finally:
                Path(temp.name).unlink(missing_ok=True)
        except (OSError, ValueError):
            pass  # A missing cache must never turn a successful request into an error.

    def clear(self):
        self.latest.clear()
        for kind in self.kinds:
            self.path(kind).unlink(missing_ok=True)
