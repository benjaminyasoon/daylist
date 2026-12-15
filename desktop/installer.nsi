Unicode true

!include "LogicLib.nsh"
!include "x64.nsh"
!include "MUI2.nsh"

!ifndef APP_SOURCE
  !define APP_SOURCE "bin\Release\net48"
!endif
!ifndef APP_OUTPUT
  !define APP_OUTPUT "Daylist-Setup-x64.exe"
!endif

Name "Daylist"
OutFile "${APP_OUTPUT}"
InstallDir "$LOCALAPPDATA\Daylist\App"
RequestExecutionLevel user
SetCompressor /SOLID lzma
VIProductVersion "0.2.0.0"
VIAddVersionKey "ProductName" "Daylist"
VIAddVersionKey "FileDescription" "Daylist Windows installer"
VIAddVersionKey "FileVersion" "0.2.0"

!define MUI_ICON "Daylist.ico"
!define MUI_UNICON "Daylist.ico"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Daylist.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "This installer requires 64-bit Windows."
    Abort
  ${EndIf}
FunctionEnd

Section "Daylist"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File "${APP_SOURCE}\Daylist.exe"
  File "${APP_SOURCE}\Microsoft.Web.WebView2.Core.dll"
  File "${APP_SOURCE}\Microsoft.Web.WebView2.WinForms.dll"
  File "${APP_SOURCE}\WebView2Loader.dll"
  File "${APP_SOURCE}\WebView2-License.txt"
  File "${APP_SOURCE}\WebView2-Notice.txt"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Daylist.lnk" "$INSTDIR\Daylist.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Daylist" "DisplayName" "Daylist"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Daylist" "DisplayVersion" "0.2.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Daylist" "DisplayIcon" "$INSTDIR\Daylist.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Daylist" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\Daylist.lnk"
  Delete "$INSTDIR\Daylist.exe"
  Delete "$INSTDIR\Microsoft.Web.WebView2.Core.dll"
  Delete "$INSTDIR\Microsoft.Web.WebView2.WinForms.dll"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\WebView2-License.txt"
  Delete "$INSTDIR\WebView2-Notice.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Daylist"
SectionEnd
