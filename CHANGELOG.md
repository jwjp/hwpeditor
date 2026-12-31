# Changelog

## 0.5.1 (2026-12-31)

- 저장한 파일을 한/글이 쓰는 형태에 더 가깝게 맞췄습니다. 글머리표가 있는 HWP와 타원이 있는 HWPX를 일부 프로그램이 열지 못하던 문제를 고쳤습니다. 이전 버전에서 저장한 파일은 한펜에서 열어 다시 저장하면 됩니다. Saved files are closer to what Hangul writes. Some programs could not open HWP files with bullets and HWPX files with ellipses. To fix files from earlier versions, open them in Hanpen and save them again.
- 옛 엑셀 형식(XLS, XLSB)과 암호가 걸린 엑셀, 워드 문서를 엽니다. The older Excel formats (XLS, XLSB) and Excel and Word files with a password can be opened.
- "여러 벌 만들기"에서 엑셀이나 CSV 파일을 바로 고를 수 있고, 양식에 맞는 빈 표를 받을 수 있습니다. 양식에 없는 칸이 표에 있으면 멈추던 문제도 고쳤습니다. An Excel or CSV file can be chosen for making one document per row, and an empty table for the form can be downloaded. Columns that the form does not have no longer stop it.
- 공문서 점검이 표 안의 날짜와 시각, 붙임 표기도 봅니다. The check for official documents also covers dates and times in tables, and the list of attachments.
- 아주 긴 문서를 고칠 때 메모리를 덜 씁니다. 400쪽이 넘으면 되돌릴 수 있는 횟수가 줄어듭니다. Editing very long documents takes less memory. Above 400 pages, fewer steps can be undone.

## 0.5.0 (2026-12-31)

- 엑셀(XLSX)과 CSV의 표를 가져옵니다. 시트와 범위를 골라 새 문서로 열거나 쓰던 문서에 넣습니다. 합친 셀, 숫자와 날짜 형식, 색, 테두리를 옮기고, 깔끔한 표로 바꿔 넣을 수도 있습니다. Tables from Excel (XLSX) and CSV files. Choose a sheet and a range, and open it as a new document or add it to an open one, with merged cells, number and date formats, colours and lines, or as a plain table.
- 표를 고친 뒤 차트를 다시 그립니다. 모양과 제목은 그대로이고, 크기와 자리도 유지합니다. 0.4.1에서 만든 차트는 새로 만들어야 합니다. A chart can be drawn again after its table changed, with the same type, title, size and place. Charts made with 0.4.1 have to be made anew.
- 표 안의 각주와 미주를 고치고 지울 수 있습니다. 쪽 아래의 각주를 누르면 됩니다. Notes in tables can be edited and removed: click the footnote at the end of the page.
- 다른 문서나 마크다운, 긴 글을 넣을 때도 진행률을 보여 주고 취소할 수 있습니다. Adding another document, Markdown or long pasted text shows its progress and can be cancelled as well.
- 진행 화면이 떠 있는 동안 누른 키가 문서에 들어가던 문제를 고쳤습니다. Keys pressed while the progress is shown no longer reach the document.
- 웹에 작업별 안내 페이지를 추가했습니다. The web version has pages about single tasks.

## 0.4.1 (2026-12-31)

- 표로 차트를 만듭니다. 세로 막대, 가로 막대, 꺾은선, 원 가운데 골라 그림으로 넣습니다. Charts from the numbers of a table: columns, bars, lines or a pie, added as a picture.
- 공문서 점검. 항목 기호의 순서, 날짜와 시각 표기, "끝." 표시를 확인하고 고칩니다. A check for Korean official documents: the order of item signs, dates, times and the end mark.
- 표 안에도 수식을 넣을 수 있고, 표 안의 각주와 미주에 글을 쓸 수 있습니다. 워드와 마크다운에서 가져온 표의 수식과 각주도 그대로 옮깁니다. Equations can be added in tables, and notes there can have text. Both are also kept in tables from Word and Markdown.
- 워드 머리말과 꼬리말의 그림을 옮깁니다. Pictures in the headers and footers of Word files are kept.
- 워드, 마크다운, 텍스트를 바꾸는 동안 진행률을 보여 주고, 취소할 수 있습니다. Converting Word, Markdown and text files shows its progress and can be cancelled.

## 0.4.0 (2026-12-31)

- 워드(DOCX), 마크다운, 텍스트 파일을 열어 한글 문서로 바꿉니다. 제목, 목록, 표, 그림, 각주, 수식, 머리말, 용지를 옮깁니다. Word (DOCX), Markdown and text files can be opened and become Hangul documents, with their headings, lists, tables, pictures, notes, formulas, headers and paper.
- 웹 페이지나 ChatGPT, Claude의 답변을 붙여 넣으면 제목, 목록, 링크, 코드가 살아 있습니다. 마크다운 글을 붙여 넣으면 서식으로 바꿀지 물어봅니다. Pasted web pages and answers of ChatGPT or Claude keep their headings, lists, links and code. Pasted Markdown can be turned into formatting.
- 제목으로 차례를 만들고, 쪽이 바뀌면 새로 고칩니다. A table of contents from the headings, which can be brought up to date.
- 표와 그림의 캡션, 다른 문서 끼워 넣기, 글을 표로 바꾸기, 표의 줄과 칸 바꾸기, 글자만 붙이기(`Ctrl+Shift+V`), 쪽을 그림(PNG)으로 저장. Captions, inserting another document, turning text into a table, swapping rows and columns, pasting text only (`Ctrl+Shift+V`), saving pages as pictures (PNG).
- 번호가 보이지 않는 개요도 개요 창에 나옵니다. The outline panel also lists headings whose level shows no number.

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
