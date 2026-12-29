# 진행 상황 (2026-12-29)

한펜(Hanpen): HWP·HWPX를 브라우저에서 읽고 고치는 편집기. 아직 실행할 수 있는 앱이 아닙니다(`index.html`과 `main.ts`가 없음).
브라우저에서 돌려 본 적이 없고, 타입 검사와 Node에서의 엔진 시험만 했습니다.

## 있는 것

- `src/engine/`: `@rhwp/core` 0.9.3 시작, 본문·셀·글상자·머리말·각주를 같은 방식으로 다루는 `Doc`
- `src/editor/`: 선택·입력·실행 취소(`editor.ts`), 쪽 그리기·마우스·IME·개체 핸들(`view.ts`), 대체 글꼴(`fonts.ts`)
- `src/io/`: 열기·저장·PDF 가져오기·암호, 인쇄, 최근 문서와 임시 저장, 서식 6개
- `src/ui/`: 아이콘, 팝오버·메뉴·대화상자 도구, 삽입·표·문서 정보 대화상자
- `scripts/fonts.mjs`: 공개 글꼴을 `public/fonts`로 복사

## 남은 것

- `index.html`, `en/index.html`, `src/main.ts`, 스타일(쪽빛 주색, 인주색 포인트, 원고지 칸 모티프, 밝은·어두운 테마)
- 메뉴, 도구 모음, 명령 찾기, 단축키, 오른쪽 속성 창(글자·문단·표·셀·그림·도형·쪽)
- 왼쪽 창(쪽 미리보기, 개요, 찾기·바꾸기, 양식, 메모, 책갈피), 시작 화면
- `scripts/postbuild.mjs`(서비스 워커, CSP, 사이트맵), 단위·브라우저 테스트, CI와 Pages 배포
- README(한국어·영어), LICENSE, GitHub 저장소 `jwjp/hwpeditor` 생성과 푸시

## 엔진에서 확인한 것

- 캐럿 위치는 글자와 개체를 함께 센 '논리' 위치이고, 서식·링크·메모 API는 글자만 센 위치입니다. `Doc.toText`와 `fromText`로 바꿉니다.
- 본문 첫 문단의 컨트롤 0, 1은 구역과 단 정의라서 첫 개체는 보통 2번입니다.
- 176쪽 문서에서 `insertText`는 약 115ms, `replaceBodyTextLocal`은 약 1ms입니다. 뒤쪽 쪽 나눔은 `flushDeferredPagination`으로 마칩니다.
- 새로 쓴 글을 저장하면 줄 위치가 쪽마다 0으로 돌아가지 않아, 다시 열 때 쪽 수가 달라집니다(22쪽이 25쪽으로). HWPX는 `src/io/hwpx.ts`가 고칩니다. HWP는 아직 그대로입니다.
- 샘플 6개는 고치지 않고 저장하면 HWP·HWPX 모두 쪽 수가 같았습니다. 한/글에서 열어 보지는 않았습니다.
- 스냅샷은 100개까지입니다. `copySelection…` 계열이 내부 클립보드를 바꿉니다.
