<p align="center"><img src="public/icon.svg" width="76" alt=""></p>
<h1 align="center">Hanpen</h1>
<p align="center">Open, edit and save HWP and HWPX documents in the browser.<br><strong><a href="https://jiwon.io/hwpeditor/en/">Open the editor</a></strong> · <a href="https://github.com/jwjp/hwpeditor/releases/latest">Windows app</a> · <a href="README.md">한국어</a></p>

![Editing a report in Hanpen](docs/images/editor.en.png)

HWP and HWPX are the formats of Hangul, the word processor used across Korean schools, companies and public offices. Hanpen edits them without anything to install and without an account. Documents are handled on your device and never uploaded, and after the first visit it works offline.

## What it does

- **Files**: opens HWP, HWPX and HML, saves HWP and HWPX, with or without a password. It can also turn Word (DOCX), Excel (XLSX), CSV, PDF, Markdown and text files into Hangul documents.
- **Text and paragraphs**: fonts, sizes, character width and spacing, emphasis marks, line spacing, margins, borders, lists, styles, copying formats
- **Tables**: adding rows and columns, merging and splitting cells, turning text into a table, swapping rows and columns, bringing in Excel and CSV files, making charts, resizing by dragging, borders and fills, formulas
- **Inserts**: pictures, shapes, text boxes, equations, links, footnotes and endnotes, headers and footers, comments, bookmarks, symbols, ruby text
- **Pasting**: web pages and answers of ChatGPT or Claude keep their headings, lists, tables and formulas, and Markdown becomes formatting.
- **Long documents**: a table of contents from the headings, captions for tables and pictures, inserting other documents
- **Pages**: paper, margins, columns, page numbers, page borders, sections
- **Forms**: fill in all fields in one place, or paste a table from a spreadsheet to make one document per row
- **PDF**: save as PDF from the print window. The text stays searchable.
- **Spelling**: finds and corrects misspelled Korean words, also on your device.
- **Official documents**: checks the order of item signs, dates, times and the end mark by the rules of Korean public offices.
- **Hiding personal data**: finds resident numbers, phone numbers, e-mail addresses, card numbers and more, and replaces them with `*`, including notes, headers, comments and the preview inside the file.
- **Comparing**: shows the changed paragraphs and words of two documents side by side.
- **Other formats**: saves as Word (DOCX), Markdown with equations as LaTeX, and pictures (PNG).
- **Recovery**: work that was not saved can be continued on the next visit.

Press `Ctrl+Shift+P` to find any command by name.

## Windows app

Download the `-setup.exe` file from the [latest release](https://github.com/jwjp/hwpeditor/releases/latest). It does the same as the web version, and opens documents from Explorer through "Open with". It never takes over your default app, and goes online only to look for a new version. There is no Windows code signature yet, so Windows may warn you during installation.

## Good to know

- Keep the original of important documents. The layout can differ a little from Hangul's, and opening the saved files in Hangul itself has not been tested enough yet.
- Missing fonts are shown with similar open ones. The font names in the file do not change.
- Documents locked for distribution can only be read and printed.
- The spelling check looks at single words, not at spacing or meaning, and may doubt names and technical terms.
- Names, addresses and text in pictures are not found as personal data. Check the document again before you publish it.
- Shapes without text are left out of Word files, and the layout can differ.
- From Word files, shapes without text are left out, and text in shapes becomes a framed table. Word files with a password and the old DOC format cannot be opened.
- Pictures on the web are not downloaded when text is pasted.
- From spreadsheets, the values are added as text. Formulas, charts, pictures and conditional formats are not, and up to 5,000 cells fit at once. XLS, XLSB and files with a password cannot be opened.
- Word files with more than ten thousand table cells take about a minute to convert. This can be cancelled.
- Charts are pictures. After changing the table, select the chart and choose “Draw chart again”.
- Editing a note in a table removes the formatting of single words in it.
- Change tracking, macros and working together on one document are not supported.
- On the web, the editing engine, about 30 MB, is downloaded once.

## Development

Needs Node.js 22.12 or newer.

```sh
npm install
npm run dev        # http://localhost:5173/hwpeditor/
npm test
npm run build
npx playwright install chromium
npm run test:e2e -- --project=chromium   # tests the build in a browser
```

[docs/architecture.md](docs/architecture.md) (in Korean) describes the code. Please report problems as [issues](https://github.com/jwjp/hwpeditor/issues), and remove personal data from documents before attaching them.

The Windows app needs [Rust](https://rustup.rs/) and is built with `npm run desktop:build`. See [docs/releasing.md](docs/releasing.md) for releases.

## Thanks

Reading, laying out and writing documents is the work of [rhwp](https://github.com/edwardkim/rhwp) (MIT). The interface and pages use [Pretendard](https://github.com/orioncactus/pretendard) and open Korean fonts (OFL). Spelling uses [Hunspell](https://github.com/rotemdan/hunspell-wasm) with the [hunspell-dict-ko](https://github.com/spellcheck-ko/hunspell-dict-ko) dictionary (GPL-3.0, a separate and unchanged file). All [licenses](https://jiwon.io/hwpeditor/licenses.txt) are listed with the app.

Developed with reference to the published HWP file format documents by Hancom Inc. Not affiliated with Hancom.

[MIT License](LICENSE)
