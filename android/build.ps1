param([switch]$UseBuiltFrontend)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    if (!$env:ANDROID_HOME) { $env:ANDROID_HOME = "$env:LOCALAPPDATA/Android/Sdk" }
    if (!$UseBuiltFrontend) {
        npm.cmd --prefix ../desktop-ui run build
        if ($LASTEXITCODE) { throw 'Frontend build failed' }
    }
    $keyDir = Join-Path $HOME '.android/shiyin'
    New-Item -ItemType Directory -Path $keyDir -Force | Out-Null
    $env:SHIYIN_KEYSTORE = Join-Path $keyDir 'release.jks'
    $secret = Join-Path $keyDir 'release.dpapi'
    if (!(Test-Path $env:SHIYIN_KEYSTORE) -and !(Test-Path $secret)) {
        $bytes = [byte[]]::new(32)
        [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
        $env:SHIYIN_STORE_PASSWORD = [Convert]::ToBase64String($bytes)
        ConvertTo-SecureString $env:SHIYIN_STORE_PASSWORD -AsPlainText -Force |
            ConvertFrom-SecureString | Set-Content -LiteralPath $secret -Encoding UTF8
    }
    $secured = Get-Content -LiteralPath $secret | ConvertTo-SecureString
    $env:SHIYIN_STORE_PASSWORD = [Net.NetworkCredential]::new('', $secured).Password
    if (!(Test-Path $env:SHIYIN_KEYSTORE)) {
        $javaHome = (java.exe -XshowSettings:properties -version 2>&1 | Select-String 'java.home = ').Line.Split('=',2)[1].Trim()
        & "$javaHome/bin/keytool.exe" -genkeypair -storetype PKCS12 -keystore $env:SHIYIN_KEYSTORE -alias shiyin -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Amamiyaren" -storepass:env SHIYIN_STORE_PASSWORD
        if ($LASTEXITCODE) { throw 'Signing key creation failed' }
    }
    & .\gradlew.bat assembleRelease --console=plain
    if ($LASTEXITCODE) { throw 'Android build failed' }
} finally {
    Remove-Item Env:SHIYIN_STORE_PASSWORD -ErrorAction SilentlyContinue
    Pop-Location
}
