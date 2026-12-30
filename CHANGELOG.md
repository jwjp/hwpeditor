# Changelog

## 0.3.3 (2026-12-30)

- 암호가 걸린 문서도 쓰는 중에 임시 저장하고, 예기치 않게 닫히면 이어서 쓸 수 있습니다. 임시 저장본은 문서의 암호로 잠급니다. Unsaved work on documents with a password is kept too, locked with that password, and can be continued after an unexpected end.
- 문서에 암호를 걸면 이미 있던 임시 저장본도 바로 잠그고, 저장하면 최근 문서 목록에서 뺍니다. Setting a password also locks a draft that is already there, and saving takes the document off the recent list.
- 이어서 쓰기로 연 문서를 저장하기 전에 다시 닫혀도 내용이 남습니다. Work that was continued stays kept until it is saved.

## 0.3.2 (2026-12-30)

- 업데이트가 끝나면 모든 창에서 열려 있던 문서를 다시 엽니다. 이 버전에서 설치하는 업데이트부터 적용됩니다. After an update, the documents of every window are opened again. This works for updates installed from this version on.
- 다른 창에 저장하지 않은 내용이 있으면 업데이트를 설치하지 않고 알려 줍니다. 전에는 묻지 않고 그 창을 닫았습니다. An update is not installed while another window has unsaved changes. Before, that window was closed without asking.
- Windows 앱에 끌어다 놓은 문서도 원래 파일에 바로 저장합니다. Documents that are dropped on the Windows app are saved to their own file.

## 0.3.1 (2026-12-30)

- 쪽의 글씨가 뿌옇게 보이던 문제를 고쳤습니다. Text on the pages is sharp again.
- 한글을 조합하는 중에 다른 곳을 누르고 글을 쓰면 앞 글자를 덮어쓰던 문제, 조합 중에 `Ctrl+S`를 누르면 두 번 저장하던 문제를 고쳤습니다. Clicking elsewhere while a Korean letter is being put together no longer overwrites it, and `Ctrl+S` then saves once.
- 도형이 묶인 줄에서 커서가 사라지고 글자가 지워지지 않던 문제를 고쳤습니다. Fixed the missing caret and refused deletions on lines that hold floating objects.
- 빈 누름틀 뒤에서 엔터를 누르면 누름틀이 다음 줄로 밀리던 문제를 고쳤고, 커서가 있는 누름틀의 범위를 표시합니다. Enter no longer pushes an empty form field to the next line, and the field at the caret is outlined.
- 크기가 다른 쪽을 모두 가운데에 놓습니다. Pages of different sizes are all centred.

## 0.3.0 (2026-12-30)

- Windows 앱. 탐색기에서 문서를 바로 열고, 원래 파일에 저장하며, 새 버전을 스스로 받습니다. A Windows app that opens documents from Explorer, saves to the same file and updates itself.

## 0.2.0 (2026-12-29)

- 맞춤법 검사, 개인정보 가리기, 문서 비교, 워드(DOCX)와 마크다운으로 저장. Spelling, hiding personal data, comparing, saving as Word and Markdown.
- Officeview에서 보던 문서를 바로 넘겨받습니다. Documents can be handed over from Officeview.
- 저장할 때 파일 안의 미리보기를 새로 만듭니다. 전에는 지운 글이 미리보기에 남을 수 있었고, 암호를 건 HWP에서도 읽을 수 있었습니다. The preview inside saved files is renewed; before, deleted text could stay there, readable even in HWP files with a password.
- 화살표와 둥근 사각형이 각진 사각형으로 저장되던 문제를 고쳤습니다. Arrows and rounded rectangles are no longer saved as plain rectangles.
- 문단 번호와 개요 번호가 이어지던 문제, 암호를 건 긴 문서의 쪽 나눔, 각주 번호 앞에 글이 들어가던 문제를 고쳤습니다. Fixed list numbers running on into headings, page breaks of long files with a password, and text getting in front of note numbers.

## 0.1.0 (2026-12-29)

- 첫 공개 버전. First public version.
