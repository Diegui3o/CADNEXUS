param([Parameter(Mandatory=$true)][string]$File,[string]$Script,[switch]$SoloVista)
$ErrorActionPreference='Stop'
$folder=Split-Path -LiteralPath $File
$name=[IO.Path]::GetFileName($File)
if (!$SoloVista) {
$shell=New-Object -ComObject Shell.Application
function FolderWindow {
    foreach($w in $shell.Windows()){
        try {if($w.Document.Folder.Self.Path -eq $folder){return $w}}catch{}
    }
}
$win=FolderWindow
if(!$win){
    Start-Process explorer.exe -ArgumentList ('/select,"'+$File+'"')
    for($i=0;$i -lt 40 -and !$win;$i++){Start-Sleep -Milliseconds 200;$win=FolderWindow}
    $mode='abierta'
}else{$mode='reutilizada'}
if(!$win){throw 'No se pudo verificar la carpeta en el Explorador.'}
$win.Document.SelectItem($win.Document.Folder.ParseName($name),29)
Write-Output "Carpeta $mode."
}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
function ActiveDrawing {
    @(Get-Process acadlt -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowTitle -like ('*'+[Management.Automation.WildcardPattern]::Escape($name)+'*')})
}
$apps=@(ActiveDrawing)
if(!$apps -and (Test-Path -LiteralPath ([IO.Path]::ChangeExtension($File,'.dwl')))){
    foreach($proc in Get-Process acadlt -ErrorAction SilentlyContinue){
        if(!$proc.MainWindowHandle){continue}
        $root=[Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
        $cond=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::TabItem)
        foreach($tab in $root.FindAll([Windows.Automation.TreeScope]::Descendants,$cond)){
            if($tab.Current.Name -in @($name,[IO.Path]::GetFileNameWithoutExtension($name))){
                $tab.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select()
                Start-Sleep -Milliseconds 400
                break
            }
        }
    }
    $apps=@(ActiveDrawing)
    if(!$apps){throw 'La copia ya esta en uso. Activa su pestana en AutoCAD para continuar.'}
}
if($apps.Count -gt 1){throw 'Hay varias ventanas con el mismo nombre.'}
if($apps.Count -eq 1){
    $ws=New-Object -ComObject WScript.Shell
    if(!$ws.AppActivate($apps[0].Id)){throw 'No se pudo activar AutoCAD.'}
    if($Script){
        Add-Type @'
using System;
using System.Runtime.InteropServices;
public class CadFocus {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a,uint b,bool attach);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h,int cmd);
    public static void Activate(IntPtr target){
        if (!IsWindowEnabled(target)) return;
        if (IsIconic(target)) ShowWindowAsync(target,9);
        uint own=GetCurrentThreadId(), fg=GetWindowThreadProcessId(GetForegroundWindow(),IntPtr.Zero);
        bool attached=fg!=0 && fg!=own && AttachThreadInput(own,fg,true);
        try {SetForegroundWindow(target);} finally {if(attached) AttachThreadInput(own,fg,false);}
    }
}
'@
        [CadFocus]::Activate($apps[0].MainWindowHandle)
        Start-Sleep -Milliseconds 200
        if([CadFocus]::GetForegroundWindow() -ne $apps[0].MainWindowHandle){throw 'AutoCAD no tiene el foco.'}
        # Prompt and drawing are validated again by the script before any edit.
        if($Script -notmatch '^[a-zA-Z0-9:\\ ._-]+$'){throw 'Ruta de script no compatible.'}
        $ws.SendKeys(('_.SCRIPT "'+$Script+'"')+'{ENTER}')
    }
    Write-Output 'Dibujo reutilizado.'
}else{
    $arguments='"'+$File+'"'
    if($Script){$arguments+=' /b "'+$Script+'"'}
    Start-Process 'C:\Program Files\Autodesk\AutoCAD LT 2027\acadlt.exe' -ArgumentList $arguments
    Write-Output 'Dibujo abierto.'
}
