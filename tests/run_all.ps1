# Local notebook MVP verification
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
  npm test
  & $PSScriptRoot\validate_technical_plan.ps1
  & $PSScriptRoot\validate_milestones.ps1
} finally { Pop-Location }
