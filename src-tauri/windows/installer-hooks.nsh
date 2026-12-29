!define HANPEN_PROGID "Hanpen.Document"
!define HANPEN_APP "Software\Classes\Applications\${MAINBINARYNAME}.exe"

; Offer Hanpen in "Open with" without replacing anyone's default app.
!macro HANPEN_REGISTER EXT
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${HANPEN_PROGID}" ""
  WriteRegStr SHCTX "${HANPEN_APP}\SupportedTypes" ".${EXT}" ""
!macroend

!macro HANPEN_UNREGISTER EXT
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${HANPEN_PROGID}"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\${HANPEN_PROGID}" "" "Hanpen document"
  WriteRegStr SHCTX "Software\Classes\${HANPEN_PROGID}\DefaultIcon" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr SHCTX "Software\Classes\${HANPEN_PROGID}\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr SHCTX "${HANPEN_APP}" "FriendlyAppName" "Hanpen"
  WriteRegStr SHCTX "${HANPEN_APP}\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  !insertmacro HANPEN_REGISTER "hwp"
  !insertmacro HANPEN_REGISTER "hwpx"
  !insertmacro HANPEN_REGISTER "hml"
  !insertmacro HANPEN_REGISTER "hwt"
  !insertmacro HANPEN_REGISTER "hwtx"
  !insertmacro UPDATEFILEASSOC
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro HANPEN_UNREGISTER "hwp"
  !insertmacro HANPEN_UNREGISTER "hwpx"
  !insertmacro HANPEN_UNREGISTER "hml"
  !insertmacro HANPEN_UNREGISTER "hwt"
  !insertmacro HANPEN_UNREGISTER "hwtx"
  DeleteRegKey SHCTX "Software\Classes\${HANPEN_PROGID}"
  DeleteRegKey SHCTX "${HANPEN_APP}"
  !insertmacro UPDATEFILEASSOC
!macroend
