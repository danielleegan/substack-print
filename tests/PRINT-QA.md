# Native print release checks

Screen layout checks and `npm test` do not verify a browser's native print renderer.
For changes to pagination, print CSS, images, or typography, export fresh PDFs from
the final build in actual Safari and Chrome before reporting print compatibility.
Inspect the native print dialog separately: a correct saved PDF does not establish
that the dialog's preview is correctly positioned, or that a physical print works.

1. Generate the raw & feral default edition plus two real image-heavy editions
   (for example Hot Dish With Sohla and One Useful Thing). Record the article URLs,
   browser version, page count, print settings, and source commit. Feeds change:
   preserve the generated markup used for each comparison.
2. Inspect and capture the native print preview with the intended printer selected.
   Check the top edge as well as the bottom of each page for a whole-page offset,
   cropped logos/images/text, and unexpected whitespace. Record any difference
   between the dialog preview and the saved PDF as an unresolved print defect.
   Save native PDFs using US Letter, portrait, 100% scaling, and browser headers
   and footers off. Compare the actual PDF with the generated DOM, column by
   column, including captions, ordered lists, footnotes, and the final paragraph.
3. Render all PDF pages. Inspect image positions, column rules, heading groups,
   and page bottoms; check for content entering the footer or leaving the paper.
   Distinguish PDF text-extraction artifacts (emoji, stylized Unicode, list
   markers) from missing content by inspecting the rendered page.
4. Run `tests/browser.html` and export it in both browsers. Verify all 470
   complete numbered sentences occur in order through the main article flow
   (excluding intentionally repeated front-page teasers), the final sentence,
   image/caption, poetry stanza breaks, and footnote heading/number.
5. Compare before/after with identical captured content: preserve the front
   page, wording, EST. date, cover proportions, column dimensions, and screen
   appearance. Record intentional differences and remaining coverage gaps.

## Safari image-shift regression

On December 6, 2026, Safari 26.6 shifted images downward inside the already
paginated CSS grid columns. The default edition's page-2 sticker image was
clipped and its caption disappeared; pages 3 and 6 overflowed into the footer.
The 470-sentence fixture alone did not reproduce those placements.

The repair uses explicitly positioned columns only in print, preserving the
screen grid and measured 2.5-inch columns / 0.25-inch gaps. Do not restore print
grid layout based only on screen measurements or fixture success. Recheck the
real-image cases with native Safari PDFs.

## Safari whole-page preview offset (unresolved)

The subsequent December 6 check reproduced a separate upward offset in Safari's
native print dialog: the logo and top images were cropped with extra whitespace
below. Saving that exact dialog to PDF produced correctly positioned pages.
Opening that PDF in macOS Preview and viewing its print dialog at 100% with the
same EPSON ET-2800 printer showed correct positioning on the visible pages 1–3.
No physical print was tested. Do not report the direct Safari issue as fixed based
on the image-shift repair or on successful PDF exports.
