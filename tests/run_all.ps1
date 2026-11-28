$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
  python -m unittest discover -s app/tests -p 'test_*.py' -v
  if ($LASTEXITCODE -ne 0) { throw 'Python 测试失败' }
  node --check app/web/app.js
  if ($LASTEXITCODE -ne 0) { throw '前端语法检查失败' }
  & $PSScriptRoot\validate_technical_plan.ps1
  & $PSScriptRoot\validate_milestones.ps1
  Write-Output '本地笔记本全量验证通过。'
} finally { Pop-Location }
