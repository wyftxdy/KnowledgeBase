$ErrorActionPreference = 'Stop'

$documentPath = Join-Path $PSScriptRoot '..\docs\本地笔记本阶段性里程碑.md'
if (-not (Test-Path -LiteralPath $documentPath)) {
    throw "阶段性里程碑文档不存在: $documentPath"
}

$content = Get-Content -Raw -Encoding UTF8 -LiteralPath $documentPath
$requiredHeadings = @(
    '# 本地笔记本阶段性里程碑',
    '## 1. 使用方式',
    '## 2. 总体路线',
    '## 3. 统一完成规则',
    '## 11. 里程碑之间的依赖关系',
    '## 12. 每阶段执行模板',
    '## 13. 第一阶段建议'
)

foreach ($heading in $requiredHeadings) {
    if ($content -notmatch [regex]::Escape($heading)) {
        throw "里程碑文档缺少必要章节: $heading"
    }
}

foreach ($milestone in @('M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6')) {
    if ($content -notmatch [regex]::Escape($milestone)) {
        throw "里程碑文档缺少阶段: $milestone"
    }
}

$requiredTerms = @(
    '完成门槛',
    '验证证据',
    '进入下一阶段的条件',
    'SQLite FTS5',
    '备份',
    '3 至 5 位用户'
)

foreach ($term in $requiredTerms) {
    if ($content -notmatch [regex]::Escape($term)) {
        throw "里程碑文档缺少关键内容: $term"
    }
}

Write-Output '阶段性里程碑文档结构校验通过。'
