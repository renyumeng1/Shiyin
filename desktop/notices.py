"""Collect local dependency notices for the Windows bundle after cargo build."""
import json
import subprocess
import sys
from importlib import metadata
from pathlib import Path

root = Path(__file__).resolve().parents[1]
output = root / "src-tauri/target/worker/musicdown-worker/THIRD-PARTY-NOTICES.txt"


def collect():
    yield "Python", Path(sys.base_prefix) / "LICENSE.txt"
    for package in metadata.distributions():
        for entry in package.files or ():
            if ".dist-info" in str(entry) and entry.name.lower().startswith(
                ("license", "copying", "notice", "authors")
            ):
                yield f"{package.name} {package.version}", package.locate_file(entry)

    ui = root / "desktop-ui"
    for name, spec in json.loads((ui / "package-lock.json").read_bytes())["packages"].items():
        if name and not spec.get("dev"):
            for path in (ui / name).glob("LICENSE*"):
                yield f"{name} {spec['version']}", path

    data = subprocess.check_output([
        "cargo", "metadata", "--locked", "--format-version", "1",
        "--features", "custom-protocol", "--filter-platform", "x86_64-pc-windows-msvc",
    ], cwd=root / "src-tauri")
    for package in json.loads(data)["packages"]:
        if package["source"]:
            folder = Path(package["manifest_path"]).parent
            for path in folder.iterdir():
                if path.name.lower().startswith(("license", "copying", "notice")):
                    yield f"{package['name']} {package['version']}", path


if __name__ == "__main__":
    with output.open("w", encoding="utf-8") as stream:
        for title, path in sorted(collect()):
            if path.is_file():
                stream.write(f"\n--- {title} / {path.name} ---\n")
                stream.write(path.read_text(encoding="utf-8", errors="replace") + "\n")
