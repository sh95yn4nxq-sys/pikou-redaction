; Installateur Windows de Pikou Rédaction (installation pour l'utilisateur, sans droits administrateur)
; makensis -DVERSION=0.2.1 -DSRC=<dossier win32-x64> -DOUT=<fichier.exe> -DICON=<icone.ico> scripts/installer-windows.nsi
Unicode true
!include "MUI2.nsh"

Name "Pikou Rédaction"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\Pikou Redaction"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\pikou-redaction.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Lancer Pikou Rédaction"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\PikouRedaction"

VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1036 "ProductName" "Pikou Rédaction"
VIAddVersionKey /LANG=1036 "CompanyName" "pikoupanez.info"
VIAddVersionKey /LANG=1036 "FileDescription" "Installation de Pikou Rédaction"
VIAddVersionKey /LANG=1036 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1036 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1036 "LegalCopyright" "pikoupanez.info"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"

Section "Installer"
  ; ferme une version ouverte avant de la remplacer
  nsExec::Exec 'taskkill /IM pikou-redaction.exe /F'
  RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Desinstaller.exe"
  CreateShortCut "$SMPROGRAMS\Pikou Rédaction.lnk" "$INSTDIR\pikou-redaction.exe"
  CreateShortCut "$DESKTOP\Pikou Rédaction.lnk" "$INSTDIR\pikou-redaction.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "Pikou Rédaction"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "pikoupanez.info"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\pikou-redaction.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Desinstaller.exe"'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
SectionEnd

; Mise à jour automatique (installateur lancé avec /S par l'application) : on relance l'app à la fin.
Function .onInstSuccess
  IfSilent 0 +2
  Exec '"$INSTDIR\pikou-redaction.exe"'
FunctionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM pikou-redaction.exe /F'
  Delete "$SMPROGRAMS\Pikou Rédaction.lnk"
  Delete "$DESKTOP\Pikou Rédaction.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
SectionEnd
