<p align="center"><img src="public/icon.svg" width="76" alt=""></p>
<h1 align="center">한펜</h1>
<p align="center">브라우저에서 HWP와 HWPX를 열고, 고치고, 저장합니다.<br><strong><a href="https://jiwon.io/hwpeditor/">바로 쓰기</a></strong> · <a href="https://github.com/jwjp/hwpeditor/releases/latest">Windows 앱</a> · <a href="README.en.md">English</a></p>

![보고서를 고치는 한펜 화면](docs/images/editor.png)

설치도 가입도 필요 없습니다. 문서는 서버로 보내지 않고 이 기기에서만 처리하며, 한 번 열어 둔 뒤에는 인터넷 없이도 쓸 수 있습니다.

## 할 수 있는 일

- **열기와 저장**: HWP, HWPX, HML을 열고 HWP나 HWPX로 저장합니다. 암호 걸린 문서도 열고 저장합니다. 워드(DOCX), 엑셀(XLSX, XLSB, XLS), CSV, PDF, 마크다운, 텍스트 파일을 한글 문서로 바꿀 수도 있습니다.
- **글과 문단**: 글꼴, 크기, 장평, 자간, 강조점, 줄 간격, 여백, 테두리, 글머리표와 번호, 스타일, 모양 복사
- **표**: 줄과 칸 추가, 셀 합치기와 나누기, 글을 표로 바꾸기, 줄과 칸 바꾸기, 엑셀과 CSV에서 가져오기, 표로 차트 만들기, 선 끌어 크기 바꾸기, 테두리와 배경, 계산식
- **넣기**: 그림, 도형, 글상자, 수식, 링크, 각주와 미주, 머리말과 꼬리말, 메모, 책갈피, 문자표, 덧말
- **붙여 넣기**: 웹 페이지나 ChatGPT, Claude의 답변을 제목, 목록, 표, 수식이 살아 있는 채로 붙여 넣습니다. 마크다운 글도 서식으로 바꿉니다.
- **긴 문서**: 제목으로 차례 만들기, 표와 그림의 캡션, 다른 문서 끼워 넣기
- **쪽**: 용지, 여백, 다단, 쪽 번호, 쪽 테두리, 구역 나누기
- **양식**: 누름틀을 한곳에서 채우고, 엑셀이나 CSV 파일의 줄마다 문서를 하나씩, 여러 벌 만듭니다.
- **PDF**: 인쇄 창에서 PDF로 저장합니다. 글자를 찾고 복사할 수 있는 PDF가 됩니다.
- **맞춤법**: 틀린 낱말을 찾아 고칩니다. 검사도 이 기기에서 합니다.
- **공문서 점검**: 항목 기호의 순서(1., 가., 1), 가)), 날짜와 시각 표기, 붙임, "끝." 표시를 확인하고 고칩니다.
- **개인정보 가리기**: 주민등록번호, 전화번호, 이메일, 카드번호 등을 찾아 `*`로 바꿉니다. 각주, 머리말, 메모, 파일에 남는 미리보기까지 처리합니다.
- **문서 비교**: 두 문서에서 바뀐 문단과 낱말을 나란히 보여 줍니다.
- **다른 형식으로 저장**: 워드(DOCX), 마크다운, 그림(PNG). 수식은 마크다운에서 LaTeX가 됩니다.
- **되살리기**: 저장하지 않고 닫아도 다음에 이어서 쓸 수 있습니다.

`Ctrl+Shift+P`를 누르면 모든 기능을 이름으로 찾을 수 있습니다.

<p><img src="docs/images/find.png" width="49%" alt="어두운 화면에서 낱말을 찾는 모습"> <img src="docs/images/home.png" width="49%" alt="원고지 모양의 첫 화면"></p>

## Windows 앱

[최신 버전](https://github.com/jwjp/hwpeditor/releases/latest)에서 `-setup.exe` 파일을 받아 설치합니다. 기능은 웹과 같고, 탐색기의 "연결 프로그램"에서 한펜(Hanpen)을 골라 문서를 바로 열 수 있습니다. 기본 앱을 마음대로 바꾸지 않으며, 인터넷은 새 버전을 확인할 때만 씁니다. 아직 Windows 코드 서명이 없어 설치할 때 경고가 나올 수 있습니다.

## 알아 둘 점

- 중요한 문서는 원본을 따로 보관하세요. 한/글과 배치가 조금 다를 수 있고, 한/글에서 다시 열어 보는 시험은 아직 충분하지 않습니다.
- 글꼴이 없으면 비슷한 공개 글꼴로 보여 줍니다. 파일 안의 글꼴 이름은 바뀌지 않습니다.
- 배포용 문서는 읽고 인쇄할 수만 있습니다.
- 맞춤법은 낱말만 봅니다. 띄어쓰기와 문맥은 확인하지 못하고, 이름이나 전문 용어를 틀렸다고 할 수 있습니다.
- 개인정보 가리기는 이름, 주소, 그림 속 글자를 찾지 못합니다. 공개하기 전에 문서를 한 번 더 확인하세요.
- 워드로 저장하면 글자가 없는 도형은 빠지고, 배치가 달라질 수 있습니다.
- 워드 문서를 열면 글자 없는 도형은 빠지고, 도형 속 글은 테두리 있는 표가 됩니다. 옛 DOC 형식은 열지 못합니다.
- 붙여 넣은 글의 그림 가운데 인터넷에 있는 것은 내려받지 않습니다.
- 엑셀 표는 보이는 값이 글로 들어갑니다. 수식, 차트, 그림, 조건부 서식은 옮기지 않으며 한 번에 5,000칸까지 넣습니다. XLS와 XLSB에서는 색과 테두리를 옮기지 않습니다.
- 표의 셀이 1만 개가 넘는 워드 문서는 바꾸는 데 1분쯤 걸립니다. 도중에 취소할 수 있습니다.
- 차트는 그림으로 들어갑니다. 표를 고치면 차트를 고르고 ‘차트 다시 그리기’를 누르세요.
- 표 안의 각주를 고치면 그 각주의 일부 글자에만 준 서식은 없어집니다.
- 변경 내용 추적, 매크로, 공동 편집은 지원하지 않습니다.
- 웹에서는 처음 한 번 편집 엔진(약 30MB)을 내려받습니다.

## 개발

Node.js 22.12 이상이 필요합니다.

```sh
npm install
npm run dev        # http://localhost:5173/hwpeditor/
npm test           # 단위 테스트
npm run build
npx playwright install chromium
npm run test:e2e -- --project=chromium   # 빌드한 결과를 브라우저에서 시험
```

Windows 앱은 [Rust](https://rustup.rs/)가 있어야 하며 `npm run desktop:build`로 만듭니다. 배포 절차는 [docs/releasing.md](docs/releasing.md)에 있습니다.

코드 구조와 엔진을 쓸 때 주의할 점은 [docs/architecture.md](docs/architecture.md)에 있습니다. 문제를 발견하면 [이슈](https://github.com/jwjp/hwpeditor/issues)로 알려 주세요. 문서를 첨부할 때는 개인정보를 꼭 지워 주세요.

## 고마운 프로젝트

문서를 읽고, 배치하고, 저장하는 일은 [rhwp](https://github.com/edwardkim/rhwp)(MIT)가 합니다. 화면에는 [Pretendard](https://github.com/orioncactus/pretendard)와 Noto, 나눔, 고운 등 공개 글꼴(OFL)을 씁니다. 맞춤법 검사에는 [Hunspell](https://github.com/rotemdan/hunspell-wasm)과 [hunspell-dict-ko](https://github.com/spellcheck-ko/hunspell-dict-ko) 사전(GPL-3.0, 고치지 않은 별도 파일)을 씁니다. 전체 목록은 [라이선스](https://jiwon.io/hwpeditor/licenses.txt)에 있습니다.

본 제품은 한글과컴퓨터의 한/글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다. 한글과컴퓨터와 관련이 없습니다.

[MIT 라이선스](LICENSE)
