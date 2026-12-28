# Windows PowerShell 5.1. Without -Key, ConvertFrom-SecureString uses user DPAPI.
param([Parameter(Mandatory=$true)][ValidateSet('Set','Read','Remove')][string]$Action)
$ErrorActionPreference = 'Stop'
$secret = $null
$tmp = $null
try {
    $root = [Environment]::GetFolderPath('LocalApplicationData')
    if (!$root) { throw 'Missing user profile' }
    $dir = [IO.Path]::Combine($root, 'LocalLLMBridge', 'Astra')
    $path = [IO.Path]::Combine($dir, 'openai.dpapi')
    if ([IO.Directory]::Exists($dir) -and ([IO.File]::GetAttributes($dir) -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Unexpected folder'
    }
    if ($Action -eq 'Remove') {
        try { [IO.File]::Delete($path) } catch [IO.DirectoryNotFoundException] { }
        Write-Host 'Local Astra key removed. Revoke the key in your OpenAI project to invalidate it.'
        return
    }
    if ($Action -eq 'Read') {
        if (![Console]::IsOutputRedirected -or ![IO.File]::Exists($path)) { return }
        $secret = ConvertTo-SecureString -String ([IO.File]::ReadAllText($path))
        [Console]::Out.Write([Net.NetworkCredential]::new('', $secret).Password)
        return
    }

    Write-Host 'Astra sends selected lines to OpenAI and may incur API charges.'
    Write-Host 'All paired phones can request Astra. Use a dedicated, restricted project key.'
    $secret = Read-Host 'OpenAI API key (hidden)' -AsSecureString
    if ([Net.NetworkCredential]::new('', $secret).Password -cnotmatch '\Ask-[A-Za-z0-9_-]{20,500}\z') {
        Write-Host 'Invalid key format. The saved key was left unchanged.'
        exit 1
    }
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetOwner($user)
    $acl.SetAccessRuleProtection($true, $false)
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
        $user, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
    [void][IO.Directory]::CreateDirectory($dir, $acl)
    [IO.Directory]::SetAccessControl($dir, $acl)
    $tmp = [IO.Path]::Combine($dir, [IO.Path]::GetRandomFileName())
    [IO.File]::WriteAllText($tmp, (ConvertFrom-SecureString -SecureString $secret))
    if ([IO.File]::Exists($path)) { [IO.File]::Replace($tmp, $path, [NullString]::Value) }
    else { [IO.File]::Move($tmp, $path) }
    Write-Host 'Astra key saved for this Windows account. No API call was made.'
    Write-Host 'Clear your clipboard history if you pasted the key.'
} catch {
    if ($Action -ne 'Read') { Write-Host 'Could not update the Astra key. Check the Windows account and folder permissions.' }
    exit 1
} finally {
    if ($secret) { $secret.Dispose() }
    if ($tmp -and [IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) }
}
