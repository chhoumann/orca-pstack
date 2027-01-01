# Codex's hooks file passes no runtime. Antigravity's, which the installer
# writes on Windows, passes `antigravity`, and hooks/opencode.mjs passes
# `opencode`, which prints plain text as Codex's does.
param([ValidateSet('codex', 'antigravity', 'opencode')] [string] $Runtime = 'codex')
$ErrorActionPreference = 'Stop'

# The same gate as session-start.sh: speak only inside Orca, and never where a
# T3 Code marker shows that t3-pstack routes the session. The markers are the
# exact variables T3 sets on each agent process, never a T3CODE_ prefix,
# because Orca itself exports T3CODE_TELEMETRY_ENABLED.
function Test-InT3 {
    if ($env:T3CODE_THREAD_ID) { return $true }
    if ($env:T3_ACP_MCP_ENDPOINT) { return $true }
    if ($env:CLAUDE_CODE_ENTRYPOINT -ceq 't3-code') { return $true }
    if ($env:CODEX_INTERNAL_ORIGINATOR_OVERRIDE -ceq 'T3 Code') { return $true }
    if ($env:GEMINI_HOME -and ($env:GEMINI_HOME -replace '\\', '/') -like '*/userdata/providers/antigravity/*') { return $true }
    return $false
}
function Test-InOrca {
    return [bool]($env:ORCA_AGENT_SESSION_ID -or $env:ORCA_PANE_KEY)
}

$speak = (Test-InOrca) -and -not (Test-InT3)

# One sheet per machine.
$configRoot = $env:XDG_CONFIG_HOME
if (-not $configRoot) {
    $configRoot = Join-Path $env:USERPROFILE '.config'
}
$sheet = Join-Path $configRoot 'orca-pstack\models.md'
$lines = @()
if ($speak -and (Test-Path -LiteralPath $sheet -PathType Leaf)) {
    # An unreadable sheet leaves the hook on, as session-start.sh does.
    try {
        $bytes = [System.IO.File]::ReadAllBytes($sheet)
        # Windows PowerShell 5.1's `>` writes UTF-16 LE with a byte-order mark.
        $encoding = if ($bytes.Length -ge 2 -and $bytes[0] -eq 0xFF -and $bytes[1] -eq 0xFE) { [System.Text.Encoding]::Unicode } else { [System.Text.UTF8Encoding]::new($false) }
        $lines = $encoding.GetString($bytes).TrimStart([char]0xFEFF) -split "`n" | ForEach-Object { $_ -replace "`r$", '' }
        if ($lines -ccontains 'session hook: off') { $speak = $false }
    } catch { }
}
if (-not $speak) {
    if ($Runtime -eq 'antigravity') {
        [Console]::Write("{}`n")
    }
    exit 0
}

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$context = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'session-start-context.md'), [System.Text.Encoding]::UTF8)
# OpenCode skills have no namespace, as session-start.sh says.
if ($Runtime -eq 'opencode') {
    $context = $context.Replace('orca-pstack:', '')
}
# The sheet's role lines follow the context, with its defaults and budget, as
# session-start.sh writes them, by the same patterns.
$id = '[A-Za-z0-9][A-Za-z0-9._@:-]*'
$entry = "(inherit-parent|auto|[a-z0-9][a-z0-9-]*/$id(/$id)*(\[1m\])?([ \t]+effort=(minimal|low|medium|high|xhigh))?)"
$role = "^(feature, refactoring|bug-fix|perf-issue|hillclimb|judgment and prose|arena runners|arena cross-judge pool|swarm workers|interrogate reviewers): $entry([ \t]*,[ \t]*$entry)*`$"
$agyEffort = '(: |,)[ \t]*antigravity/[^,]*[ \t]effort='
$shown = @($lines | Where-Object {
        $_ -cmatch '^# defaults: [0-9]+$' -or $_ -cmatch '^# budget: (large [(]xhigh[)]|medium [(]high[)]|small [(]medium[)])$' -or ($_ -cmatch $role -and $_ -cnotmatch $agyEffort)
    })
if (@($shown | Where-Object { $_ -cnotmatch '^#' }).Count) {
    $context += "`nModel sheet ($sheet):`n" + (($shown | ForEach-Object { "$_`n" }) -join '')
}
if ($Runtime -eq 'antigravity') {
    # Antigravity reads a JSON reply and injects each step's text as a system
    # message. The text is one JSON string, with a quote, a backslash, and each
    # control character escaped as JSON.stringify and session-start.sh escape
    # them, so both hooks write the same bytes.
    $text = [regex]::Replace($context, '[\x00-\x1f"\\]', [System.Text.RegularExpressions.MatchEvaluator] {
            param($m)
            switch ([int][char]$m.Value) {
                8 { '\b' }
                9 { '\t' }
                10 { '\n' }
                12 { '\f' }
                13 { '\r' }
                34 { '\"' }
                92 { '\\' }
                default { '\u{0:x4}' -f $_ }
            }
        })
    $context = '{"injectSteps":[{"systemMessage":{"systemMessage":"' + $text + '"}}]}' + "`n"
}
[Console]::Write($context)
