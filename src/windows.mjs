// Built-in Windows PowerShell, no .ps1 file, execution-policy changes or input interpolation.
// The only stdout reader is the parent Node process. Secrets never go to the console.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';

const form=String.raw`
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$f = New-Object Windows.Forms.Form
$f.Text = 'Hello Me | Local connection'
$f.StartPosition = 'CenterScreen'
$f.ClientSize = [Drawing.Size]::new(490,345)
$f.AutoScaleMode = 'Font'
$f.FormBorderStyle = 'FixedDialog'
$f.MaximizeBox = $false
$f.Font = [Drawing.Font]::new('Segoe UI',10)
function field($kind,$label,$y,$h) {
  $w = New-Object ('Windows.Forms.' + $kind)
  $w.Text = $label
  $w.SetBounds(20,$y,450,$h)
  $f.Controls.Add($w)
  return $w
}
$intro = field Label 'Save this private connection for your Windows account. The tunnel lets ChatGPT use your local model and fictional test suite.' 14 52
$null = field Label 'Dedicated Local LLM tunnel ID' 70 23
$id = field TextBox '' 94 30
$id.AccessibleName = 'Tunnel ID'
$null = field Label 'OpenAI tunnel runtime API key' 132 23
$key = field TextBox '' 156 30
$key.AccessibleName = 'Runtime API key'
$key.UseSystemPasswordChar = $true
$shortcut = field CheckBox 'Create a Start Hello Me shortcut on my desktop' 194 28
$shortcut.Checked = $true
$warning = field Label '' 230 44
$warning.ForeColor = [Drawing.Color]::DarkRed
$save = field Button 'Save and start' 281 40
$f.AcceptButton = $save
$save.Add_Click({
  if ($id.Text.Trim() -cnotmatch '^tunnel_[A-Za-z0-9_-]+$' -or $key.Text.Trim() -notmatch '^\S{12,}$') {
    $warning.Text = 'Enter the tunnel ID and key in separate fields. Check for spaces.'
    return
  }
  $f.DialogResult = 'OK'
})
if ($f.ShowDialog() -ne 'OK') { exit 0 }
$cred = [System.Management.Automation.PSCredential]::new($id.Text.Trim(), (ConvertTo-SecureString $key.Text.Trim() -AsPlainText -Force))
$makeShortcut = $shortcut.Checked
$key.Clear()
$f.Dispose()
[IO.Directory]::CreateDirectory((Split-Path $file)) | Out-Null
$tmp = $file + '.' + [guid]::NewGuid().ToString()
try {
  $cred | Export-Clixml -LiteralPath $tmp
  if (Test-Path -LiteralPath $file) { [IO.File]::Replace($tmp,$file,($tmp + '.old')) }
  else { [IO.File]::Move($tmp,$file) }
} finally { Remove-Item -LiteralPath $tmp,($tmp + '.old') -ErrorAction SilentlyContinue }
if ($makeShortcut) {
  try {
    $link = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Start Hello Me.lnk'
    if (!(Test-Path -LiteralPath $link)) {
      $s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
      $s.TargetPath = Join-Path $env:BRIDGE_HOME 'Start Hello Me.cmd'
      $s.WorkingDirectory = $env:BRIDGE_HOME
      $s.Save()
    }
  } catch { [void][Windows.Forms.MessageBox]::Show('Use Start Hello Me.cmd in the bridge folder. Desktop shortcut unavailable.') }
}
`;

export async function credentials(root,edit=false) {
  const script=String.raw`
$ErrorActionPreference='Stop'
$file = Join-Path $env:LOCALAPPDATA 'LocalLLMBridge\hello-me.xml'
if (${edit?'$true':'$false'} -or !(Test-Path -LiteralPath $file)) {
${form}
}
$c = Import-Clixml -LiteralPath $file
if ($c -isnot [System.Management.Automation.PSCredential]) { throw 'Bad settings' }
[Console]::Out.Write((@{id=$c.UserName;key=$c.GetNetworkCredential().Password} | ConvertTo-Json -Compress))
`;
  const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const {stdout}=await promisify(execFile)(exe,['-NoLogo','-NoProfile','-STA','-NonInteractive','-Command',script],
    {windowsHide:false,env:{...process.env,BRIDGE_HOME:root},maxBuffer:65536});
  if(!stdout.trim())return null;
  return JSON.parse(stdout);
}
