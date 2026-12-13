param([string]$ConversationId = '',[switch]$CheckOnly)
$ErrorActionPreference='Stop'
$format='[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}'
if ($ConversationId -and $ConversationId -notmatch "^$format$") { exit 2 }
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$filter=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Hyperlink)
foreach($app in (Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue)){
 if($app.MainWindowHandle -eq 0 -or $app.Path -notmatch '\\Antigravity\.exe$'){continue}
 $root=[System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
 $links=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,$filter)
 foreach($link in $links){
  try{
   $value=$link.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
   $href=$value.Current.Value
   if($href -notmatch "^https?://127\.0\.0\.1:\d{1,5}/c/($format)/?(?:\?project=(?:$format|outside-of-project))?$"){continue}
   $key=$Matches[1]
   $action=$link.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
   if(!$ConversationId){Write-Output $key;continue}
   if($key -ne $ConversationId -or !$link.Current.IsEnabled){continue}
   if($value.Current.Value -ne $href){continue}
   if(!$CheckOnly){
     $action.Invoke()
     try{[void](New-Object -ComObject WScript.Shell).AppActivate([int]$app.Id)}catch{}
   }
   Write-Output 'matched'
   exit 0
  }catch{continue}
 }
}
