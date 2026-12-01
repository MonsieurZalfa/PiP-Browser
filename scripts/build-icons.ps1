$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$electron = Join-Path $root 'node_modules/electron/cli.js'
if (-not (Test-Path -LiteralPath $electron)) {
    throw 'Installe les dépendances avec npm ci avant de générer les icônes.'
}
& node $electron (Join-Path $PSScriptRoot 'build-icons.cjs')
exit $LASTEXITCODE
