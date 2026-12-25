# Windows launcher. Collect credentials in PowerShell, before starting Node.
[CmdletBinding()]
param([switch]$Chat)
$ErrorActionPreference = 'Stop'
$node = (Get-Command node.exe -CommandType Application).Source
$client = $env:TUNNEL_CLIENT_EXE
if (-not $client) { $client = Join-Path $PSScriptRoot '..\TunnelClient\tunnel-client.exe' }
if (-not (Test-Path -LiteralPath $client -PathType Leaf)) {
    throw "Cannot find $client. Set TUNNEL_CLIENT_EXE to the installed tunnel-client.exe path."
}

$tunnel = (Read-Host 'Dedicated Local LLM tunnel ID').Trim()
if ($tunnel -notmatch '^tunnel_[a-zA-Z0-9_-]+$') { throw 'Invalid tunnel ID.' }
$secret = Read-Host 'Runtime API key (hidden)' -AsSecureString
if ($secret.Length -eq 0) { throw 'Missing runtime key.' }

$arguments = @((Join-Path $PSScriptRoot 'src\connect.mjs'), '--hello-me', '--from-powershell')
if ($Chat) { $arguments += '--chat' }
$oldId = $env:BRIDGE_LAUNCH_ID
$oldKey = $env:BRIDGE_LAUNCH_KEY
try {
    $env:BRIDGE_LAUNCH_ID = $tunnel
    $env:BRIDGE_LAUNCH_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
    & $node @arguments
    if ($LASTEXITCODE -ne 0) { throw "Bridge stopped with exit code $LASTEXITCODE." }
} finally {
    $env:BRIDGE_LAUNCH_KEY = $oldKey
    $env:BRIDGE_LAUNCH_ID = $oldId
    $secret.Dispose()
}
