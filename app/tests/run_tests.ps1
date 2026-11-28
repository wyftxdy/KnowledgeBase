# Local notebook development entry points
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
  python -m unittest discover -s tests -p 'test_*.py' -v
  python server.py --help | Out-Null
  Write-Output '本地软件验证通过。'
} finally { Pop-Location }

