[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
function Assert-True([bool]$Condition, [string]$Message) { if (-not $Condition) { throw $Message } }
function Assert-Throws([scriptblock]$Action, [string]$Message) {
    try { & $Action | Out-Null } catch { if ($_.Exception.Message -like "*$Message*") { return }; throw }
    throw "Expected rejection: $Message"
}
function Get-ChildGate([string]$Path) {
    $Tokens = $null; $Errors = $null
    $Ast = [System.Management.Automation.Language.Parser]::ParseFile($Path,[ref]$Tokens,[ref]$Errors)
    if ($Errors.Count -ne 0) { throw 'source parse failed' }
    $Matches = $Ast.FindAll({ param($Node) $Node -is [System.Management.Automation.Language.IfStatementAst] -and $Node.Clauses[0].Item1.Extent.Text -eq '$env:VAULTING_RUNTIME_CHILD' },$true)
    Assert-True ($Matches.Count -eq 1) 'expected exactly one routing gate'
    return [scriptblock]::Create($Matches[0].Extent.Text)
}
$Saved = @{}
$Names = @('VAULTING_RUNTIME_CHILD','CONSOLE_MCP_BEARER_TOKEN','CONSOLE_MCP_BEARER_TOKEN_PREVIOUS','BROWSER_MCP_UPSTREAM_TOKEN','BROWSER_MCP_BROWSER_WORKER_TOKEN','BROWSER_MCP_UPSTREAM_TOKEN_PREVIOUS','LOOPING_SECRET_RUNTIME_ENABLED','MCPP43_FIXTURE_EXPORTS')
foreach ($Name in $Names) { $Saved[$Name] = [Environment]::GetEnvironmentVariable($Name,'Process') }
$Temp = Join-Path ([IO.Path]::GetTempPath()) ('mcpp43-fixture-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $Temp
try {
    $Legacy = Join-Path $Temp 'runtime.ps1'
    @'
param($Command,$Consumer,$Name,[switch]$IncludePrevious)
if ($Command -ne 'export-env' -or -not $IncludePrevious) { throw 'fixture invocation incorrect' }
$env:MCPP43_FIXTURE_EXPORTS = 'called'
'@ | Set-Content -LiteralPath $Legacy
    $SharedSecretRuntime = $Legacy
    $Command = 'status'
    foreach ($Path in @('tool/dev-browser.ps1','tool/start-persistent-mcp.ps1')) {
        $Gate = Get-ChildGate (Join-Path $RepoRoot $Path)
        $env:VAULTING_RUNTIME_CHILD = $null
        $env:MCPP43_FIXTURE_EXPORTS = $null
        & $Gate
        Assert-True ($env:MCPP43_FIXTURE_EXPORTS -eq 'called') 'legacy was not preserved'
        $env:VAULTING_RUNTIME_CHILD = '1'
        $env:MCPP43_FIXTURE_EXPORTS = $null
        $env:BROWSER_MCP_UPSTREAM_TOKEN = 'fixture-current'
        $env:BROWSER_MCP_BROWSER_WORKER_TOKEN = 'fixture-worker'
        $env:BROWSER_MCP_UPSTREAM_TOKEN_PREVIOUS = 'fixture-previous'
        & $Gate
        Assert-True (-not $env:MCPP43_FIXTURE_EXPORTS) 'legacy called in child mode'
        Assert-True ($env:BROWSER_MCP_UPSTREAM_TOKEN_PREVIOUS -eq 'fixture-previous') 'previous value changed'
        $env:BROWSER_MCP_UPSTREAM_TOKEN = $null
        Assert-Throws { & $Gate } 'VAULTING_PRELOADED_BROWSER_SECRET_REQUIRED:BROWSER_MCP_UPSTREAM_TOKEN'
        $env:BROWSER_MCP_UPSTREAM_TOKEN = 'fixture-current'
        $env:BROWSER_MCP_BROWSER_WORKER_TOKEN = $null
        Assert-Throws { & $Gate } 'VAULTING_PRELOADED_BROWSER_SECRET_REQUIRED:BROWSER_MCP_BROWSER_WORKER_TOKEN'
        $env:BROWSER_MCP_BROWSER_WORKER_TOKEN = 'fixture-worker'
        $env:VAULTING_RUNTIME_CHILD = 'invalid'
        Assert-Throws { & $Gate } 'VAULTING_RUNTIME_CHILD_INVALID'
        if ($Path -eq 'tool/dev-browser.ps1') {
            $env:VAULTING_RUNTIME_CHILD = '1'
            $Command = 'start-mcp-startup-task'
            Assert-Throws { & $Gate } 'VAULTING_CHILD_BROWSER_LIFECYCLE_NOT_QUALIFIED'
            $Command = 'status'
        }
    }
    Write-Output 'VAULTING_BROWSER_COMPAT_PASS'
} finally {
    foreach ($Name in $Names) { [Environment]::SetEnvironmentVariable($Name,$Saved[$Name],'Process') }
    Remove-Item -LiteralPath $Temp -Recurse -Force
}
