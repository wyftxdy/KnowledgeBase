param(
  [string]$Workspace = (Join-Path (Get-Location) '.local-workspace'),
  [int]$Port = 8765
)
$ErrorActionPreference = 'Stop'
$serverPath = Join-Path $PSScriptRoot 'server.py'
Start-Process -FilePath python -ArgumentList @($serverPath, '--workspace', $Workspace, '--port', $Port) -WorkingDirectory $PSScriptRoot
Start-Sleep -Milliseconds 500
Start-Process "http://127.0.0.1:$Port/"
