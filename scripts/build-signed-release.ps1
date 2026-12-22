param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$')]
  [string]$ReleaseTag
)

$ErrorActionPreference = 'Stop'
$keyPath = Join-Path $env:USERPROFILE '.tauri\TROJAN-updater.key'
if (-not (Test-Path -LiteralPath $keyPath -PathType Leaf)) {
  throw "Tauri updater signing key not found at $keyPath. Keep the private key local and do not commit it."
}

$previousSigningKey = $env:TAURI_SIGNING_PRIVATE_KEY
try {
  $env:TAURI_SIGNING_PRIVATE_KEY = $keyPath
  npm run tauri:build
  if ($LASTEXITCODE -ne 0) {
    throw "Tauri build failed with exit code $LASTEXITCODE."
  }

  npm run updater:manifest -- $ReleaseTag
  if ($LASTEXITCODE -ne 0) {
    throw "Updater manifest generation failed with exit code $LASTEXITCODE."
  }
}
finally {
  if ($null -eq $previousSigningKey) {
    Remove-Item Env:\TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue
  }
  else {
    $env:TAURI_SIGNING_PRIVATE_KEY = $previousSigningKey
  }
}
