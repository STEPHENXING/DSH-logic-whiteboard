param([switch]$Install,[switch]$Check,[switch]$Disable,[string]$ShortcutDir)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$env:NODE_OPTIONS=''
$env:NODE_PATH=''
if (!$ShortcutDir) {$ShortcutDir=[Environment]::GetFolderPath('Programs')}
$link=Join-Path $ShortcutDir '登记到 DSH 白板.lnk'
if ($Install -or $Disable) {
  $ws=New-Object -ComObject WScript.Shell
  $s=$ws.CreateShortcut($link)
  $target=Join-Path $PSHOME 'powershell.exe'
  $argsLine='-NoLogo -NoProfile -STA -WindowStyle Hidden -File "'+$PSCommandPath+'"'
  if ((Test-Path -LiteralPath $link) -and ($s.Arguments -ne $argsLine -or $s.TargetPath -ne $target)) {throw '同名快捷方式已存在'}
  if ($Disable) {
    if (Test-Path -LiteralPath $link) {$s.Hotkey='';$s.Save();Move-Item -LiteralPath $link -Destination ($link+'.disabled.'+[guid]::NewGuid())}
  } else {
    if (Test-Path -LiteralPath $link) {
      $s.Hotkey='';$s.Save()
      Move-Item -LiteralPath $link -Destination ($link+'.previous.'+[guid]::NewGuid())
      $s=$ws.CreateShortcut($link)
    }
    $s.TargetPath=$target;$s.Arguments=$argsLine;$s.WorkingDirectory=$env:USERPROFILE
    $s.Hotkey='';$s.Description='选择会话登记到 DSH 白板';$s.Save()
    Write-Output '已保留手动入口。DSH 运行时 Ctrl+Alt+B 直接登记前台会话。'
  }
  exit 0
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$node=Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe'
if (!(Test-Path -LiteralPath $node)) {$node=(Get-Command node.exe -CommandType Application).Source}
$entry=Join-Path $PSScriptRoot 'register-local.cjs'
try {
  $raw=& $node --no-warnings $entry list
  if ($LASTEXITCODE -ne 0) {throw 'index'}
  $items=ConvertFrom-Json -InputObject $raw
} catch {
  if ($Check) {throw}
  [void][Windows.Forms.MessageBox]::Show('未能加载本机会话，请检查 Node.js 和白板安装。');exit 1
}
$form=New-Object Windows.Forms.Form
$form.Text='登记到 DSH 白板';$form.StartPosition='CenterScreen'
$form.ClientSize=New-Object Drawing.Size(680,465)
$form.Font=New-Object Drawing.Font('Microsoft YaHei UI',10)
$form.FormBorderStyle='FixedDialog';$form.MaximizeBox=$false
function Add-BoardControl($kind,$x,$y,$w,$h,$label){
  $c=New-Object ("Windows.Forms."+$kind)
  $c.SetBounds($x,$y,$w,$h);$c.Text=$label;$form.Controls.Add($c)
  return $c
}
$source=Add-BoardControl ComboBox 18 20 168 34 ''
$source.DropDownStyle='DropDownList'
$source.Items.AddRange(@('全部来源','Codex','Claude Desktop','Antigravity','Orca'));$source.SelectedIndex=0
$filter=Add-BoardControl TextBox 196 20 465 34 ''
$list=Add-BoardControl ListBox 18 67 643 292 ''
$list.HorizontalScrollbar=$true
$note=Add-BoardControl Label 18 360 645 39 '搜索标题或粘贴完整会话 ID。选中后在 DSH 确认议题。'
$send=Add-BoardControl Button 480 406 181 40 '提交到 DSH 白板'
$send.Enabled=$false
$cancel=Add-BoardControl Button 350 406 116 40 '取消'
$cancel.DialogResult='Cancel';$form.CancelButton=$cancel
function Update-BoardCandidates {
  $p=@('','codex','claude','agy','orca')[$source.SelectedIndex]
  $q=$filter.Text.Trim() -replace '^codex://threads/', 'codex:' -replace '^local_', 'claude:' -replace '^orca_session_id:', 'orca:'
  $list.BeginUpdate();$list.Items.Clear();$send.Enabled=$false
  $script:hits=@($items | Where-Object {$_ -and (!$p -or $p -eq $_.type) -and ($_.key+' '+$_.title).IndexOf($q,[StringComparison]::OrdinalIgnoreCase) -ge 0})
  foreach ($i in $script:hits) {[void]$list.Items.Add(('['+$i.type+' · '+$i.id.Substring(0,8)+']  '+$i.title))}
  $list.EndUpdate()
}
$source.Add_SelectedIndexChanged({Update-BoardCandidates})
$filter.Add_TextChanged({Update-BoardCandidates})
$list.Add_SelectedIndexChanged({
  $send.Enabled=$list.SelectedIndex -ge 0
  if ($send.Enabled) {$note.Text=$script:hits[$list.SelectedIndex].key}
})
$send.Add_Click({
  if ($list.SelectedIndex -lt 0) {return}
  $id=$script:hits[$list.SelectedIndex].key
  & $node --no-warnings $entry send $id
  if ($LASTEXITCODE -ne 0) {$note.Text='登记未完成。请核对会话，或先处理待登记列表。';return}
  [void][Windows.Forms.MessageBox]::Show('请在 30 分钟内切换到 DSH 确认议题。','已提交待登记会话')
  $form.Close()
})
Update-BoardCandidates
if ($Check) {
  Write-Output "indexed=$($list.Items.Count)"
  $source.SelectedIndex=2
  Write-Output "claude=$($list.Items.Count)"
  if ($list.Items.Count) {$list.SelectedIndex=0;if(!$send.Enabled){throw 'selection'}}
} else {$form.Add_Shown({$form.Activate();$filter.Focus()});[void]$form.ShowDialog()}
$form.Dispose()
