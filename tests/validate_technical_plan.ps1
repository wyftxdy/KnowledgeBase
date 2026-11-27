$ErrorActionPreference = 'Stop'

$documentPath = Join-Path $PSScriptRoot '..\docs\本地笔记本技术方案.md'
if (-not (Test-Path -LiteralPath $documentPath)) {
    throw "技术方案文档不存在: $documentPath"
}

$content = Get-Content -Raw -Encoding UTF8 -LiteralPath $documentPath
$requiredHeadings = @(
    '# 本地笔记本技术方案',
    '## 2. 技术选型结论',
    '## 4. 笔记库目录设计',
    '## 5. 核心数据模型',
    '## 7. 自动保存与异常恢复',
    '## 8. 搜索与筛选',
    '## 10. 导入、导出和备份',
    '## 15. 测试方案',
    '## 18. MVP 完成判断'
)

foreach ($heading in $requiredHeadings) {
    if ($content -notmatch [regex]::Escape($heading)) {
        throw "技术方案缺少必要章节: $heading"
    }
}

$requiredTerms = @(
    'Tauri 2',
    'React + TypeScript + Vite',
    'CodeMirror 6',
    'SQLite FTS5',
    'manifest.json',
    'index.sqlite',
    'backup_export',
    'backup_restore'
)

foreach ($term in $requiredTerms) {
    if ($content -notmatch [regex]::Escape($term)) {
        throw "技术方案缺少关键技术或接口: $term"
    }
}

Write-Output '技术方案文档结构校验通过。'
