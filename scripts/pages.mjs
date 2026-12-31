// Pages about single tasks, for people who look for just that. They exist only in the web version and do not load the editor.

const site = "https://jiwon.io/hwpeditor/";

const shared = {
  ko: { home: "한펜", open: "한펜 열기", how: "하는 방법", kept: "옮겨지는 것", know: "알아 둘 점", more: "다른 작업", other: "English",
    privacy: "문서는 서버로 보내지 않고 이 기기에서만 처리합니다. 설치와 가입도 필요 없습니다. 처음 한 번 편집 엔진(약 30MB)을 내려받고 나면 인터넷 없이도 쓸 수 있습니다.", note: "한글과컴퓨터와 관련이 없는 오픈소스 프로젝트입니다." },
  en: { home: "Hanpen", open: "Open Hanpen", how: "How to do it", kept: "What is kept", know: "Good to know", more: "Other tasks", other: "한국어",
    privacy: "Documents are handled on your device and never uploaded. There is nothing to install and no account. After the editing engine, about 30 MB, was downloaded once, it also works offline.", note: "An open-source project, not affiliated with Hancom." },
};

export const pages = [
  {
    path: "word-to-hwp",
    ko: {
      name: "워드를 한글로", title: "워드(DOCX)를 한글(HWP, HWPX)로 변환 - 한펜", heading: "워드 문서를 한글 문서로 바꾸기",
      description: "워드 DOCX 파일을 브라우저에서 HWP나 HWPX로 바꿉니다. 파일을 업로드하지 않고, 바꾼 뒤 바로 고칠 수 있습니다. 무료 오픈소스입니다.",
      intro: "DOCX 파일을 열면 한글 문서가 됩니다. 변환만 하고 끝나는 것이 아니라, 달라진 곳을 그 자리에서 고친 뒤 저장할 수 있습니다.",
      steps: ["한펜을 열고 ‘문서 열기’에서 DOCX 파일을 고릅니다. 화면에 끌어다 놓아도 됩니다.", "바뀐 문서를 훑어보고 필요한 곳을 고칩니다.", "‘저장’을 누르면 HWPX가 됩니다. HWP가 필요하면 ‘파일 > HWP로 저장’을 고릅니다."],
      kept: ["제목, 목록과 번호, 글자와 문단 모양", "표, 합친 셀, 테두리와 배경색", "그림, 링크, 수식, 각주와 미주", "머리말과 꼬리말, 용지 크기와 여백, 다단"],
      know: ["글꼴과 배치가 조금 달라질 수 있습니다. 쪽수가 중요하면 저장하기 전에 확인하세요.", "글자가 없는 도형은 빠지고, 도형 속 글은 테두리 있는 표가 됩니다.", "옛 DOC 형식은 워드에서 DOCX로 저장한 뒤 열어 주세요."],
    },
    en: {
      name: "Word to HWP", title: "Convert Word (DOCX) to HWP or HWPX - Hanpen", heading: "Turn a Word document into HWP",
      description: "Convert DOCX files to Korean HWP or HWPX in your browser. Nothing is uploaded, and you can correct the result before saving it. Free and open source.",
      intro: "Open a DOCX file and it becomes a Hangul document. You can correct whatever changed right there, before you save it.",
      steps: ["Open Hanpen and choose the DOCX file with “Open a document”, or drop it on the page.", "Look through the result and correct what you need.", "“Save” makes an HWPX file. For HWP, choose “File > Save as HWP”."],
      kept: ["Headings, lists and numbers, the look of text and paragraphs", "Tables with merged cells, borders and fills", "Pictures, links, equations, footnotes and endnotes", "Headers and footers, paper size, margins and columns"],
      know: ["Fonts and layout may differ a little. If the number of pages matters, check it before saving.", "Shapes without text are left out, and text in shapes becomes a framed table.", "Documents in the old DOC format have to be saved as DOCX in Word first."],
    },
  },
  {
    path: "excel-to-hwp",
    ko: {
      name: "엑셀 표를 한글로", title: "엑셀(XLSX, XLS, CSV) 표를 한글 문서로 가져오기 - 한펜", heading: "엑셀 표를 한글 문서에 넣기",
      description: "엑셀 XLSX, XLS와 CSV의 시트와 범위를 골라 HWP, HWPX 문서의 표로 넣습니다. 합친 셀, 숫자 형식, 색과 테두리를 옮기고 차트도 만듭니다. 업로드하지 않습니다.",
      intro: "시트와 범위를 고르면 한글 표가 됩니다. 새 문서로 열 수도 있고, 쓰고 있던 보고서에 넣을 수도 있습니다.",
      steps: ["새 문서로 만들려면 ‘문서 열기’에서, 쓰던 문서에 넣으려면 ‘넣기 > 엑셀, CSV 표’에서 파일을 고릅니다.", "시트와 범위를 고르고 미리 보기를 확인합니다. 엑셀 모양을 그대로 옮기거나, 문서에 어울리는 깔끔한 표로 넣을 수 있습니다.", "숫자를 그림으로 보여 주고 싶으면 표에 커서를 두고 ‘표 > 표로 차트 만들기’를 고릅니다."],
      kept: ["화면에 보이는 값: 쉼표, 백분율, △ 표시, 날짜와 요일", "합친 셀과 칸 너비", "글자 색, 굵기, 크기, 배경색과 테두리", "쪽보다 넓은 표는 글자와 함께 줄여서 맞춥니다"],
      know: ["값이 글로 들어갑니다. 수식, 차트, 그림, 조건부 서식은 옮기지 않습니다.", "숨긴 줄과 칸은 넣지 않습니다.", "한 번에 5,000칸까지 넣을 수 있습니다.", "XLS와 XLSB에서는 색과 테두리를 옮기지 않습니다.", "암호가 걸린 파일은 암호를 물어봅니다."],
    },
    en: {
      name: "Excel to HWP", title: "Bring Excel (XLSX, XLS, CSV) tables into HWP documents - Hanpen", heading: "Put an Excel table into a Hangul document",
      description: "Choose a sheet and a range of an XLSX, XLS or CSV file and add it to an HWP or HWPX document as a table, with merged cells, number formats, colours and lines. Nothing is uploaded.",
      intro: "Choose a sheet and a range, and it becomes a table. Open it as a new document, or add it to the report you are writing.",
      steps: ["For a new document, choose the file with “Open a document”. To add it to an open one, use “Insert > Excel or CSV table”.", "Choose the sheet and range and look at the preview. Keep the look of Excel, or take a plain table that suits the document.", "To show the numbers as a picture, put the caret in the table and choose “Table > Make a chart from the table”."],
      kept: ["Values as they are shown: commas, percentages, dates and weekdays", "Merged cells and column widths", "Text colour, weight and size, fills and borders", "Tables wider than the page are made smaller, letters included"],
      know: ["Values are added as text. Formulas, charts, pictures and conditional formats are not brought in.", "Hidden rows and columns are left out.", "Up to 5,000 cells fit at once.", "Colours and lines are not taken from XLS and XLSB files.", "For protected files, you are asked for the password."],
    },
  },
  {
    path: "markdown-to-hwp",
    ko: {
      name: "AI 답변을 한글로", title: "ChatGPT, Claude 답변과 마크다운을 한글(HWP)로 - 한펜", heading: "AI 답변과 마크다운을 한글 문서로",
      description: "ChatGPT나 Claude의 답변을 제목, 목록, 표, 수식이 살아 있는 채로 한글 문서에 붙여 넣습니다. 마크다운 파일도 HWP, HWPX로 바꿉니다.",
      intro: "답변을 복사해 한/글에 붙이면 별표와 우물 정자만 남을 때가 있습니다. 한펜은 이런 글을 진짜 제목, 목록, 표, 수식으로 바꿉니다.",
      steps: ["답변을 복사해 문서에 붙여 넣습니다. 기호가 보이는 글이면 서식으로 바꿀지 물어봅니다.", "마크다운 원문이 있으면 ‘넣기 > 마크다운’에 붙이거나, MD 파일을 바로 엽니다.", "제목이 여러 개면 ‘넣기 > 차례’로 차례를 만들고, HWP나 HWPX로 저장합니다."],
      kept: ["제목, 굵은 글씨, 링크, 인용, 코드", "겹친 목록과 번호", "표와 각주", "LaTeX 수식은 한글 수식으로 바뀌어 나중에 고칠 수 있습니다"],
      know: ["인터넷에 있는 그림은 내려받지 않습니다.", "아주 드문 LaTeX 명령은 글로 남을 수 있습니다."],
    },
    en: {
      name: "AI answers to HWP", title: "ChatGPT and Claude answers, and Markdown, to HWP - Hanpen", heading: "Turn AI answers and Markdown into HWP",
      description: "Paste answers of ChatGPT or Claude into a Hangul document with their headings, lists, tables and formulas, or convert Markdown files to HWP and HWPX.",
      intro: "Pasted into a word processor, an answer often leaves only asterisks and number signs. Hanpen turns them into real headings, lists, tables and equations.",
      steps: ["Copy the answer and paste it into the document. If it still shows its signs, Hanpen offers to format it.", "For Markdown source, use “Insert > Markdown”, or open the MD file.", "With several headings, add “Insert > Table of contents”, and save as HWP or HWPX."],
      kept: ["Headings, bold text, links, quotations and code", "Nested lists and numbers", "Tables and footnotes", "LaTeX formulas become equations that can be edited later"],
      know: ["Pictures on the web are not downloaded.", "Rare LaTeX commands may stay as text."],
    },
  },
  {
    path: "hwp-to-word",
    ko: {
      name: "한글을 워드로", title: "한글(HWP, HWPX)을 워드(DOCX)로 변환 - 한펜", heading: "한글 문서를 워드로 바꾸기",
      description: "HWP와 HWPX 문서를 브라우저에서 워드 DOCX로 저장합니다. 업로드하지 않고, 암호가 걸린 문서도 암호를 알면 바꿀 수 있습니다.",
      intro: "한글 문서를 열어 워드 파일로 저장합니다. 마크다운과 그림(PNG)으로도 저장할 수 있습니다.",
      steps: ["한펜에서 HWP나 HWPX 문서를 엽니다.", "‘파일 > 워드(DOCX)로 저장’을 고릅니다.", "글만 필요하면 ‘파일 > 마크다운으로 저장’이 더 간단합니다."],
      kept: ["제목, 목록과 번호, 글자와 문단 모양", "표, 합친 셀, 테두리와 배경색", "그림, 링크, 각주와 미주, 메모", "머리말과 꼬리말, 용지와 여백"],
      know: ["수식은 그림으로 들어갑니다.", "글자가 없는 도형은 빠지고, 배치가 달라질 수 있습니다.", "PDF가 필요하면 인쇄 창에서 PDF로 저장하세요. 글자를 찾고 복사할 수 있습니다."],
    },
    en: {
      name: "HWP to Word", title: "Convert HWP and HWPX to Word (DOCX) - Hanpen", heading: "Turn a Hangul document into Word",
      description: "Save Korean HWP and HWPX documents as Word DOCX in your browser. Nothing is uploaded, and documents with a password work too if you know it.",
      intro: "Open a Hangul document and save it as a Word file. Markdown and pictures (PNG) work as well.",
      steps: ["Open the HWP or HWPX document in Hanpen.", "Choose “File > Save as Word (DOCX)”.", "If you only need the text, “File > Save as Markdown” is simpler."],
      kept: ["Headings, lists and numbers, the look of text and paragraphs", "Tables with merged cells, borders and fills", "Pictures, links, footnotes, endnotes and comments", "Headers and footers, paper and margins"],
      know: ["Equations are added as pictures.", "Shapes without text are left out, and the layout can differ.", "For a PDF, choose “Save as PDF” in the print window. Its text can be searched and copied."],
    },
  },
  {
    path: "hide-personal-data",
    ko: {
      name: "개인정보 가리기", title: "한글(HWP) 문서의 주민등록번호, 전화번호 가리기 - 한펜", heading: "한글 문서의 개인정보 가리기",
      description: "HWP와 HWPX 문서에서 주민등록번호, 전화번호, 이메일, 카드번호를 찾아 한 번에 별표로 바꿉니다. 파일 안의 미리보기까지 처리하며, 문서를 업로드하지 않습니다.",
      intro: "문서를 공개하거나 다른 곳에 보내기 전에 번호와 이메일을 찾아 가립니다. 개인정보가 든 문서인 만큼 어디에도 올리지 않고 이 기기에서 처리합니다.",
      steps: ["한펜에서 문서를 열고 ‘도구 > 개인정보 가리기’를 고릅니다.", "찾은 목록에서 가릴 것을 고릅니다. 일부만 가리거나 전부 가릴 수 있습니다.", "원본이 필요하면 따로 보관해 두고 저장합니다."],
      kept: ["주민등록번호, 외국인등록번호, 여권번호, 운전면허번호", "전화번호, 이메일, 카드번호, 계좌번호, 사업자등록번호", "본문과 표뿐 아니라 각주, 머리말, 메모까지", "한글 파일 안에 따로 남는 미리보기 글과 그림도 새로 만듭니다"], keptTitle: "찾는 것",
      know: ["이름, 주소, 그림 속 글자는 찾지 못합니다. 공개하기 전에 문서를 한 번 더 확인하세요.", "링크 주소처럼 바꿀 수 없는 곳에 남아 있으면 가린 뒤에 바로 알려 줍니다."],
    },
    en: {
      name: "Hide personal data", title: "Hide personal data in HWP documents - Hanpen", heading: "Hide personal data in a Hangul document",
      description: "Find resident registration numbers, phone numbers, e-mail addresses and card numbers in HWP and HWPX files and replace them with asterisks, on your device, without uploading the document.",
      intro: "Find and cover numbers and addresses before you publish a document or pass it on. It stays on your device all the time.",
      steps: ["Open the document in Hanpen and choose “Tools > Hide personal data”.", "Choose what to cover in the list, partly or fully.", "Keep a copy of the original if you still need it, and save."],
      kept: ["Resident and foreigner registration, passport and driver's licence numbers", "Phone numbers, e-mail addresses, card, bank account and business numbers", "In the text and tables, and in notes, headers and comments", "The preview that Hangul files carry inside is made anew as well"], keptTitle: "What it finds",
      know: ["Names, addresses and text in pictures are not found. Look through the document again before you publish it.", "If something stays in a place that cannot be changed, such as a link address, you are told right away."],
    },
  },
];

const text = (value) => value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
const list = (tag, items) => `<${tag}>\n${items.map((item) => `        <li>${text(item)}</li>`).join("\n")}\n      </${tag}>`;

export function render(page, lang, base) {
  const one = page[lang], say = shared[lang], home = lang === "ko" ? "" : "en/", other = lang === "ko" ? "en" : "ko", at = `${home}${page.path}/`, there = `${other === "ko" ? "" : "en/"}${page.path}/`;
  return `<!doctype html>
<html lang="${lang}">
  <head>
    <meta charset="utf-8" />
    <title>${text(one.title)}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="description" content="${text(one.description)}" />
    <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#12161f" media="(prefers-color-scheme: dark)" />
    <link rel="canonical" href="${site}${at}" />
    <link rel="alternate" hreflang="ko" href="${site}${page.path}/" />
    <link rel="alternate" hreflang="en" href="${site}en/${page.path}/" />
    <link rel="alternate" hreflang="x-default" href="${site}en/${page.path}/" />
    <link rel="icon" href="${base}icon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="${base}icon-192.png" />
    <link rel="stylesheet" href="${base}fonts/pretendard/ui.css" />
    <link rel="stylesheet" href="${base}guide.css" />
    <meta property="og:type" content="article" />
    <meta property="og:title" content="${text(one.title)}" />
    <meta property="og:description" content="${text(one.description)}" />
    <meta property="og:url" content="${site}${at}" />
    <meta property="og:image" content="${site}og.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <script src="${base}theme.js"></script>
  </head>
  <body>
    <header>
      <a class="mark" href="${base}${home}"><img src="${base}icon.svg" width="30" height="30" alt="" />${say.home}</a>
      <a href="${base}${there}" hreflang="${other}" lang="${other}">${say.other}</a>
    </header>
    <main>
      <h1>${text(one.heading)}</h1>
      <p class="lead">${text(one.intro)}</p>
      <p><a class="button" href="${base}${home}">${say.open}</a></p>
      <h2>${say.how}</h2>
      ${list("ol", one.steps)}
      <h2>${one.keptTitle ?? say.kept}</h2>
      ${list("ul", one.kept)}
      <h2>${say.know}</h2>
      ${list("ul", one.know)}
      <p>${say.privacy}</p>
      <nav aria-label="${say.more}">
        <h2>${say.more}</h2>
        <ul>
${pages.filter((each) => each !== page).map((each) => `          <li><a href="${base}${home}${each.path}/">${text(each[lang].name)}</a></li>`).join("\n")}
        </ul>
      </nav>
    </main>
    <footer><a href="https://github.com/jwjp/hwpeditor">GitHub</a> <span>${say.note}</span></footer>
  </body>
</html>
`;
}

/** The colours of the editor, without the rest of its style. */
export const style = `:root {
  color-scheme: light dark;
  --paper: light-dark(#ffffff, #12161f); --ink: light-dark(#161b26, #e8ebf2); --soft: light-dark(#545f72, #a3adbf); --line: light-dark(#dce1ea, #262d3b); --blue: light-dark(#2443a8, #9db2ff); --fill: light-dark(#2443a8, #3f60cf);
}
:root[data-theme="light"] { color-scheme: light; }
:root[data-theme="dark"] { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; color: var(--ink); background: var(--paper); font: 17px/1.75 "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif; word-break: keep-all; overflow-wrap: anywhere; }
header, main, footer { max-width: 760px; margin: 0 auto; padding: 0 24px; }
header { display: flex; justify-content: space-between; align-items: center; padding-block: 24px; }
a { color: var(--blue); text-underline-offset: 3px; }
.mark { display: flex; align-items: center; gap: 10px; color: var(--ink); font-size: 18px; font-weight: 700; text-decoration: none; }
h1 { margin: 40px 0 16px; font-size: clamp(28px, 6vw, 40px); line-height: 1.3; letter-spacing: -.02em; }
h2 { margin: 48px 0 12px; font-size: 21px; }
.lead { color: var(--soft); font-size: 19px; }
.button { display: inline-block; margin-top: 8px; padding: 12px 24px; border-radius: 8px; color: #fff; background: var(--fill); font-weight: 600; text-decoration: none; }
ol, ul { margin: 0; padding-left: 1.3em; }
li { margin: 8px 0; }
main > p { margin: 20px 0; }
nav { margin-top: 56px; border-top: 1px solid var(--line); }
nav h2 { margin-top: 28px; }
nav ul { display: flex; flex-wrap: wrap; gap: 8px 24px; padding: 0; list-style: none; }
footer { margin-top: 48px; padding-block: 24px 48px; color: var(--soft); font-size: 14px; }
:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }
`;
export const tasks = (lang) => pages.map((page) => ({ path: page.path, name: page[lang].name }));
