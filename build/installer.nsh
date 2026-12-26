; MD++ installer additions: a "File types" page whose checkbox makes MD++ the
; app that .md and .markdown files open with.
;
; electron-builder includes this file in both the installer and the uninstaller
; build, and runs makensis with -WX (warnings are errors). Anything only one of
; them uses, like the variables below, sits behind BUILD_UNINSTALLER.
;
; What goes where (SHELL_CONTEXT is HKCU for a per-user install, HKLM for all
; users):
;   Software\Classes\Markdown                   the file type: icon, open command
;   Software\Classes\.md\OpenWithProgids        MD++ under "Open with", always
;   Software\Classes\.md  (default) = Markdown  MD++ opens .md files, if ticked
;   Software\MD++\Capabilities                  MD++ in Settings > Default apps
;   Software\RegisteredApplications             (points at the key above)
;   Software\MD++  OpenMarkdown = 1 | 0         the choice, preset next time
;   Software\MD++  Previous.md = <file type>    what .md opened with before MD++
;   HKCU ...\Explorer\FileExts\.md\UserChoice   the app picked in Windows itself
;
; How Windows picks the app (Windows 10 and 11): the app picked in Windows
; wins. Without one, the default above is used if it is the only app for the
; type; with other apps around, Windows asks once. Installers can delete the
; pick but not write it, so when Windows would still ask, the installer offers
; MD++'s page in Settings > Default apps, where one click settles it.
;
; The file type keeps the name "Markdown" that versions up to 1.4.0 used, so a
; choice made in Windows for those still points at MD++ after an update.
;
; Command line, for silent installs: --open-markdown=1 or --open-markdown=0
; overrides the saved choice (the default is 1).

!include nsDialogs.nsh
!include FileFunc.nsh
!include LogicLib.nsh

; The defaults can be overridden before this file is included (for testing).
!define /ifndef MDPP_PROGID "Markdown"
!define /ifndef MDPP_TYPE_NAME "Markdown document"
!define /ifndef MDPP_EXT1 "md"
!define /ifndef MDPP_EXT2 "markdown"
; The name under RegisteredApplications; it goes into a Settings link, so no "+".
!define /ifndef MDPP_REG_NAME "${APP_PACKAGE_NAME}"
!define MDPP_APP_KEY "Software\${PRODUCT_NAME}"
!define MDPP_FILEEXTS "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts"
!define MDPP_SHCNE_ASSOCCHANGED 0x08000000

!ifndef BUILD_UNINSTALLER
  Var mdppOpenMd    ; "1": MD++ opens .md files, "0": it is only offered
  Var mdppCheckbox
!endif

; OUT = 1 when PROGID (a file type or an Applications\ entry) is MD++.
!macro mdppIsOurs PROGID OUT
  StrCpy ${OUT} 0
  ${If} ${PROGID} == "${MDPP_PROGID}"
  ${OrIf} ${PROGID} == "Applications\${PRODUCT_FILENAME}.exe"
    StrCpy ${OUT} 1
  ${EndIf}
!macroend

; Deletes the app picked in Windows for .EXT when it is MD++ (OURS = 1) or
; another app (OURS = 0). Newer Windows 11 builds keep a second copy of the
; pick in UserChoiceLatest\ProgId.
!macro mdppDropUserChoice EXT OURS
  ReadRegStr $R0 HKCU "${MDPP_FILEEXTS}\.${EXT}\UserChoice" "ProgId"
  !insertmacro mdppIsOurs $R0 $R1
  ${If} $R0 != ""
  ${AndIf} $R1 == ${OURS}
    DeleteRegKey HKCU "${MDPP_FILEEXTS}\.${EXT}\UserChoice"
  ${EndIf}
  ReadRegStr $R0 HKCU "${MDPP_FILEEXTS}\.${EXT}\UserChoiceLatest\ProgId" "ProgId"
  !insertmacro mdppIsOurs $R0 $R1
  ${If} $R0 != ""
  ${AndIf} $R1 == ${OURS}
    DeleteRegKey HKCU "${MDPP_FILEEXTS}\.${EXT}\UserChoiceLatest"
  ${EndIf}
!macroend

; MD++ stops being the default for .EXT: the file type it replaced comes back,
; or there is none. A default set by someone else is left alone.
!macro mdppReleaseExt EXT
  ReadRegStr $R0 SHELL_CONTEXT "Software\Classes\.${EXT}" ""
  ${If} $R0 == "${MDPP_PROGID}"
    ReadRegStr $R1 SHELL_CONTEXT "${MDPP_APP_KEY}" "Previous.${EXT}"
    ${If} $R1 != ""
      WriteRegStr SHELL_CONTEXT "Software\Classes\.${EXT}" "" $R1
    ${Else}
      DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}" ""
    ${EndIf}
  ${EndIf}
  DeleteRegValue SHELL_CONTEXT "${MDPP_APP_KEY}" "Previous.${EXT}"
!macroend

!macro mdppNotifyShell
  System::Call "shell32::SHChangeNotify(i ${MDPP_SHCNE_ASSOCCHANGED}, i 0, p 0, p 0)"
!macroend

!ifndef BUILD_UNINSTALLER

; The checkbox starts from the last install's choice, or ticked.
!macro mdppReadChoice
  ReadRegStr $mdppOpenMd SHELL_CONTEXT "${MDPP_APP_KEY}" "OpenMarkdown"
  ${If} $mdppOpenMd != 0
    StrCpy $mdppOpenMd 1
  ${EndIf}
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "--open-markdown=" $R1
  ${IfNot} ${Errors}
    ${If} $R1 == 0
    ${OrIf} $R1 == "no"
    ${OrIf} $R1 == "false"
      StrCpy $mdppOpenMd 0
    ${Else}
      StrCpy $mdppOpenMd 1
    ${EndIf}
  ${EndIf}
!macroend

!macro mdppSetUpExt EXT
  WriteRegNone SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${MDPP_PROGID}"
  WriteRegStr SHELL_CONTEXT "${MDPP_APP_KEY}\Capabilities\FileAssociations" ".${EXT}" "${MDPP_PROGID}"
  ${If} $mdppOpenMd == 1
    ReadRegStr $R0 SHELL_CONTEXT "Software\Classes\.${EXT}" ""
    ${If} $R0 != ""
    ${AndIf} $R0 != "${MDPP_PROGID}"
      WriteRegStr SHELL_CONTEXT "${MDPP_APP_KEY}" "Previous.${EXT}" $R0
    ${EndIf}
    WriteRegStr SHELL_CONTEXT "Software\Classes\.${EXT}" "" "${MDPP_PROGID}"
    !insertmacro mdppDropUserChoice ${EXT} 0
  ${Else}
    !insertmacro mdppReleaseExt ${EXT}
  ${EndIf}
!macroend

; $R2 = 1 when double-clicking a .EXT file would not start MD++ right away.
!macro mdppCheckOpensWithUs EXT
  System::Call 'shlwapi::AssocQueryStringW(i 0, i 1, w ".${EXT}", p 0, w .R0, *i ${NSIS_MAX_STRLEN}) i .R1'
  ${If} $R1 != 0
  ${OrIf} $R0 != '"$appExe" "%1"'
    StrCpy $R2 1
  ${EndIf}
!macroend

!macro mdppOfferDefaultApps
  StrCpy $R2 0
  !insertmacro mdppCheckOpensWithUs ${MDPP_EXT1}
  !insertmacro mdppCheckOpensWithUs ${MDPP_EXT2}
  ${If} $R2 == 1
  ${AndIfNot} ${Silent}
    ${If} ${Cmd} `MessageBox MB_YESNO|MB_ICONQUESTION "Other apps on this computer can open Markdown files too, so Windows will ask which one to use.$\r$\n$\r$\nOpen Windows Settings now to make ${PRODUCT_NAME} the default app for .${MDPP_EXT1} and .${MDPP_EXT2} files?" /SD IDNO IDYES`
      ${If} $installMode == "all"
        StrCpy $R0 "ms-settings:defaultapps?registeredAppMachine=${MDPP_REG_NAME}"
      ${Else}
        StrCpy $R0 "ms-settings:defaultapps?registeredAppUser=${MDPP_REG_NAME}"
      ${EndIf}
      ${StdUtils.ExecShellAsUser} $R1 "$R0" "open" ""
    ${EndIf}
  ${EndIf}
!macroend

!macro customInit
  !insertmacro mdppReadChoice
!macroend

; Shown after the folder page; skipped when the app updates itself.
!macro customPageAfterChangeDir
  Page custom mdppFileTypesShow mdppFileTypesLeave

  Function mdppFileTypesShow
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "File types" "Choose which app opens Markdown files."
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}

    ${NSD_CreateCheckbox} 0 0 100% 12u "&Open .${MDPP_EXT1} and .${MDPP_EXT2} files with ${PRODUCT_NAME}"
    Pop $mdppCheckbox
    ${If} $mdppOpenMd == 1
      ${NSD_Check} $mdppCheckbox
    ${EndIf}

    ${NSD_CreateLabel} 12u 18u -12u 48u "Double-clicking such a file will open it in ${PRODUCT_NAME}. If Windows still asks which app to use, choose ${PRODUCT_NAME}.$\r$\n$\r$\nEither way, ${PRODUCT_NAME} is listed under Open with, and you can change the app later in Windows Settings > Apps > Default apps."
    Pop $0

    nsDialogs::Show
  FunctionEnd

  Function mdppFileTypesLeave
    ${NSD_GetState} $mdppCheckbox $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $mdppOpenMd 1
    ${Else}
      StrCpy $mdppOpenMd 0
    ${EndIf}
  FunctionEnd
!macroend

!macro customInstall
  ${If} $mdppOpenMd == ""
    !insertmacro mdppReadChoice
  ${EndIf}

  WriteRegStr SHELL_CONTEXT "Software\Classes\${MDPP_PROGID}" "" "${MDPP_TYPE_NAME}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${MDPP_PROGID}\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${MDPP_PROGID}\shell" "" "open"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${MDPP_PROGID}\shell\open" "" "Open with ${PRODUCT_NAME}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${MDPP_PROGID}\shell\open\command" "" '"$appExe" "%1"'

  WriteRegStr SHELL_CONTEXT "${MDPP_APP_KEY}\Capabilities" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr SHELL_CONTEXT "${MDPP_APP_KEY}\Capabilities" "ApplicationDescription" "A Markdown editor with a live preview."
  WriteRegStr SHELL_CONTEXT "${MDPP_APP_KEY}\Capabilities" "ApplicationIcon" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "${MDPP_REG_NAME}" "${MDPP_APP_KEY}\Capabilities"

  !insertmacro mdppSetUpExt ${MDPP_EXT1}
  !insertmacro mdppSetUpExt ${MDPP_EXT2}
  WriteRegStr SHELL_CONTEXT "${MDPP_APP_KEY}" "OpenMarkdown" $mdppOpenMd
  !insertmacro mdppNotifyShell

  ${If} $mdppOpenMd == 1
    !insertmacro mdppOfferDefaultApps
  ${EndIf}
!macroend

!endif ; BUILD_UNINSTALLER

; An update runs the old version's uninstaller first; the new installer then
; registers everything again, so an update leaves the registry as it is.
!macro customUnInstall
  ${IfNot} ${isUpdated}
    !insertmacro mdppReleaseExt ${MDPP_EXT1}
    !insertmacro mdppReleaseExt ${MDPP_EXT2}
    !insertmacro mdppDropUserChoice ${MDPP_EXT1} 1
    !insertmacro mdppDropUserChoice ${MDPP_EXT2} 1
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.${MDPP_EXT1}\OpenWithProgids" "${MDPP_PROGID}"
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.${MDPP_EXT2}\OpenWithProgids" "${MDPP_PROGID}"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\${MDPP_PROGID}"
    DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "${MDPP_REG_NAME}"
    DeleteRegKey SHELL_CONTEXT "${MDPP_APP_KEY}"
    !insertmacro mdppNotifyShell
  ${EndIf}
!macroend
