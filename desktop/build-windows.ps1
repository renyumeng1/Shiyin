param([switch]$UseBuiltFrontend)

$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    function Invoke-BuildCommand {
        param([string]$Program, [Parameter(ValueFromRemainingArguments)] [string[]]$Arguments)
        & $Program @Arguments
        if ($LASTEXITCODE -ne 0) { throw "$Program exited with $LASTEXITCODE" }
    }

    if ($UseBuiltFrontend) {
        if (!(Test-Path desktop-ui/dist/index.html)) { throw 'Missing desktop-ui/dist' }
    } else {
        Invoke-BuildCommand npm.cmd --prefix desktop-ui ci --no-audit --no-fund
        Invoke-BuildCommand npm.cmd --prefix desktop-ui run build
    }
    Invoke-BuildCommand uv sync --frozen --no-install-project
    Invoke-BuildCommand uv pip install --python .venv/Scripts/python.exe pyinstaller==6.22.3
    Invoke-BuildCommand .venv/Scripts/python.exe -m PyInstaller -y --log-level WARN `
        --name musicdown-worker --paths . --collect-all qqmusic_api --exclude-module PySide6 `
        --specpath build --distpath src-tauri/target/worker desktop/worker.py
    Invoke-BuildCommand .venv/Scripts/python.exe desktop/notices.py
    Invoke-BuildCommand npx.cmd --yes '@tauri-apps/cli@2.13.1' build --ci --bundles nsis '--' --locked
}
finally {
    Pop-Location
}
