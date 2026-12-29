<p align="center"><img src="public/icon.svg" width="76" alt=""></p>
<h1 align="center">Hanpen</h1>
<p align="center">Open, edit and save HWP and HWPX documents in the browser.<br><strong><a href="https://jiwon.io/hwpeditor/en/">Open the editor</a></strong> · <a href="README.md">한국어</a></p>

![Editing a report in Hanpen](docs/images/editor.png)

HWP and HWPX are the formats of Hangul, the word processor used across Korean schools, companies and public offices. Hanpen edits them without anything to install and without an account. Documents are handled on your device and never uploaded, and after the first visit it works offline.

## What it does

- **Files**: opens HWP, HWPX and HML, saves HWP and HWPX, with or without a password. It can also turn a PDF into an editable document.
- **Text and paragraphs**: fonts, sizes, character width and spacing, emphasis marks, line spacing, margins, borders, lists, styles, copying formats
- **Tables**: adding rows and columns, merging and splitting cells, resizing by dragging, borders and fills, formulas
- **Inserts**: pictures, shapes, text boxes, equations, links, footnotes and endnotes, headers and footers, comments, bookmarks, symbols, ruby text
- **Pages**: paper, margins, columns, page numbers, page borders, sections
- **Forms**: fill in all fields in one place, or paste a table from a spreadsheet to make one document per row
- **PDF**: save as PDF from the print window. The text stays searchable.
- **Recovery**: work that was not saved can be continued on the next visit.

Press `Ctrl+Shift+P` to find any command by name.

## Good to know

- Keep the original of important documents. The layout can differ a little from Hangul's, and opening the saved files in Hangul itself has not been tested enough yet.
- Missing fonts are shown with similar open ones. The font names in the file do not change.
- Documents locked for distribution can only be read and printed.
- Change tracking, macros and working together on one document are not supported.
- The editing engine, about 30 MB, is downloaded once.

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

## Thanks

Reading, laying out and writing documents is the work of [rhwp](https://github.com/edwardkim/rhwp) (MIT). The interface and pages use [Pretendard](https://github.com/orioncactus/pretendard) and open Korean fonts (OFL). All [licenses](https://jiwon.io/hwpeditor/licenses.txt) are listed with the app.

Developed with reference to the published HWP file format documents by Hancom Inc. Not affiliated with Hancom.

[MIT License](LICENSE)
