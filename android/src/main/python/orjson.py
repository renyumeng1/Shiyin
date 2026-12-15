"""The QQ SDK only requires UTF-8 bytes and compact JSON on Android."""
import json
from json import JSONDecodeError, loads

def dumps(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
