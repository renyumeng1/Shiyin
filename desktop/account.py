import asyncio
import base64
import html
import ctypes
import json
import os
import secrets
from pathlib import Path
from tempfile import NamedTemporaryFile

from urllib.parse import urlsplit
from qqmusic_api import login, user
from qqmusic_api.utils.credential import Credential

from api.qqmusic import QQMusicAPI
from utils.app_paths import get_user_data_dir


class Failure(Exception):
    pass


class Blob(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint32), ("data", ctypes.c_void_p)]


def dpapi(data, *, decrypt=False):
    buffer = ctypes.create_string_buffer(data)
    source = Blob(len(data), ctypes.addressof(buffer))
    result = Blob()
    crypt = ctypes.windll.crypt32
    fn = crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
    if not fn(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(result)):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(result.data, result.size)
    finally:
        ctypes.windll.kernel32.LocalFree(ctypes.c_void_p(result.data))


class Account(QQMusicAPI):
    def __init__(self, directory=None, *, protect=dpapi):
        super().__init__(load_credential=False)
        self.protect = protect
        directory = directory or get_user_data_dir() / "config"
        self.store = directory / "desktop.dpapi"
        self.pending = None
        self.profile = None
        self.session_id = None
        self.euin = None
        if self.store.exists():
            try:
                data = self.protect(self.store.read_bytes(), decrypt=True)
            except OSError:
                return
        else:
            legacy = directory / "credential.json"
            if not legacy.is_file():
                return
            data = legacy.read_bytes()
        try:
            if cookies := json.loads(data):
                self.credential = Credential.from_cookies_dict(cookies)
        except (ValueError, TypeError, AttributeError):
            pass

    def replace(self, credential):
        encrypted = self.protect(credential.as_json().encode() if credential else b"null")
        self.store.parent.mkdir(parents=True, exist_ok=True)
        f = NamedTemporaryFile(dir=self.store.parent, delete=False)
        path = Path(f.name)
        try:
            with f:
                f.write(encrypted)
            os.replace(path, self.store)
        finally:
            path.unlink(missing_ok=True)
        self.credential = credential
        self.profile = None
        self.euin = self.pending = None
        self.session_id = secrets.token_hex(16) if credential else None

    async def is_logged_in(self):
        return bool(self.session_id and self.credential)

    async def load_profile(self):
        # An empty uin asks for the authenticated user's own homepage.
        data = await user.get_homepage("", credential=self.credential)
        info = data["Info"]["BaseInfo"]
        if not info.get("IsHost"):
            return
        self.euin = info.get("EncryptedUin") or self.euin
        name = html.unescape(info.get("Name") or "").strip() or None
        url = info.get("Avatar") or info.get("BigAvatar") or ""
        parsed = urlsplit(url)
        avatar = None
        if parsed.scheme in ("http", "https") and (parsed.hostname or "").endswith(
                (".qlogo.cn", ".qq.com", ".gtimg.cn", ".qpic.cn")):
            avatar = parsed._replace(scheme="https").geturl()
        self.profile = (name, avatar)

    async def session(self, *, include_profile=True):
        if self.credential:
            if await login.check_expired(self.credential):
                if self.credential.refresh_key and await self.credential.refresh():
                    self.replace(self.credential)
                else:
                    self.replace(None)
            elif not self.session_id:
                self.session_id = secrets.token_hex(16)
        if include_profile and self.session_id and not self.profile:
            try:
                await asyncio.wait_for(self.load_profile(), timeout=5)
            except Exception:
                pass  # Profile lookup must not invalidate an authenticated session.
        name, avatar = self.profile if self.session_id and self.profile else (None, None)
        return dict(state="signedIn" if self.session_id else "signedOut",
                    sessionId=self.session_id, displayName=name, avatarUrl=avatar)

    async def auth(self, command, args):
        if command == "logout":
            self.replace(None)
        if command in ("logout", "session_get"):
            return await self.session()

        if command == "login_start":
            self.pending = None
            key = secrets.token_hex(16)
            method = args["method"]
            if method == "phone":
                value = (int(args["phone"]), int(args.get("countryCode", 86)))
                event, _ = await login.send_authcode(*value)
                if event != login.PhoneLoginEvents.SEND:
                    raise Failure("RATE_LIMITED" if event.name == "FREQUENCY" else "UNAVAILABLE")
                state, url = "codeSent", None
            elif method in ("QQ", "WX"):
                value = await login.get_qrcode(login.QRLoginType[method])
                url = f"data:{value.mimetype};base64,{base64.b64encode(value.data).decode()}"
                state = "waiting"
            else:
                raise Failure("INVALID_SELECTION")
            self.pending = (key, method, value, url)
            return dict(loginId=key, state=state, qrDataUrl=url, session=None)

        if not self.pending or self.pending[0] != args["loginId"]:
            raise Failure("AUTH_REQUIRED")
        key, method, value, url = self.pending
        if command == "login_cancel":
            self.pending = None
            return None
        if command == "login_verify" and method == "phone":
            code = args["code"]
            if not isinstance(code, str) or not code.isascii() or not code.isdigit():
                raise Failure("INVALID_SELECTION")
            # The SDK stringifies this field. Preserve leading zeroes.
            credential = await login.phone_authorize(value[0], code, value[1])
            state = "signedIn"
        elif command == "login_poll" and method != "phone":
            event, credential = await login.check_qrcode(value)
            state = {"SCAN": "waiting", "CONF": "scanned", "DONE": "signedIn",
                     "TIMEOUT": "expired", "REFUSE": "expired"}.get(event.name)
            if state is None:
                raise Failure("NETWORK")
        else:
            raise Failure("INVALID_SELECTION")
        if state == "expired":
            self.pending = None
        session = None
        if state == "signedIn":
            if not credential:
                raise Failure("AUTH_REQUIRED")
            self.replace(credential)
            session = await self.session()
            if not self.session_id:
                raise Failure("AUTH_EXPIRED")
        return dict(loginId=key, state=state,
                    qrDataUrl=url if state in ("waiting", "scanned") else None, session=session)
