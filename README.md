# Substack Print

The static website formats public articles as Letter-size newspapers. The Cloudflare Worker fetches feeds/articles and optionally logs sanitized submission URLs to Sheets.

## Develop and check

Use Node 24 and Python 3. Run `npm ci`, `npm test`, then `npm start`. Open http://127.0.0.1:8767. Local previews do not initialize PostHog or submit usage logs.

- `content.js`: DOMPurify allowlist, content normalization, non-executing embedded JSON extraction using Acorn.
- `loader.js`: bounded fetch/body reads, validated fallback responses, cancellation, partial batch results, default example fallback.
- `layout.js`: sequential pagination, heading groups, paragraph splits, asset readiness, text/image preservation and overflow checks.
- `layout.css`: common screen/print geometry overriding retained visual styles in `styles.css`.
- `script.js`: newspaper presentation and UI request ownership.
- `cloudflare-worker.js`: proxy and optional Sheets logging.

`npm run vendor` refreshes checked-in DOMPurify/Acorn browser bundles and licenses from the pinned npm versions. Ship `vendor/`, all four application scripts, `layout.css`, existing styles and assets together.

## Layout verification

Open `/tests/browser.html` locally and click **Run layout checks**. The fixture includes 470 numbered sentences, oversized paragraphs, nested ordered/unordered lists, an image, poetry, footnotes, and headings. It verifies order and completeness and rejects overflowing page text. Run at desktop and narrow widths. Use **Print fixture** to inspect native print preview and save a PDF; inspect the final pages and compare numbered sentences, excluding intentional front-page teasers.

Open `/tests/boundaries.html` and run the boundary checks to paginate nested lists at 31 different column heights. This catches layouts that incorrectly reject a split rather than backing up past a one-line fragment.

`npm test` covers text preservation, sanitization, metadata escaping, safe embedded JSON decoding, body-read deadlines, cancellation, partial failures, stale request ownership, list splitting, and Worker input/redirect/size constraints. CI runs these checks and a Worker dry-run build. It does not replace native browser print tests. After saving the fixture to PDF, run `python tests/verify-pdf.py path/to/fixture.pdf` using a Python environment with `pdfplumber`. This checks all complete sentences in column order, not just marker presence, and rejects unexpected body text in the footer area. Chrome and Safari saved-PDF evidence is under `audit/2026-11-28/evidence/`; see `REPAIR-NOTES.md` for the exact validation scope.

The static entry point and fixture version their script/style URLs. Bump these version tokens when shipping changed assets, so browsers do not combine cached code with a new page.

## Release and rollback

Cloudflare Pages automatically deploys `main` to substackprint.com; `version-2` retains the repair work. Validate representative editions and native PDF output before releases. Use Letter paper with browser headers/footers off. Keep the previous static release available so the whole asset set can be rolled back together. The pre-version-2 release is commit `dc974085db9cd0ce05eb6e65cc4ea95e7711c69d` (Cloudflare Pages deployment `934f1c57`).

`npm run check:worker` bundles without deploying. Worker publication is a separate, intentional action using the repository Wrangler configuration and existing account secrets. Do not copy Google credentials into browser code. Deploy the Worker and static assets as separate reviewed releases; the new frontend is compatible with the existing proxy response format.

The proxy rejects local/IP-literal destinations, validates redirects, bounds responses and times out. Its in-memory rate limit is per isolate, not a global abuse control; configure an account-level Cloudflare rule before treating it as one. Hostname validation alone is not DNS-resolution-based SSRF protection. Custom-domain support means this remains a public website proxy, not a strict publisher allowlist.

## Limits

Only public article text is available. Network fallbacks cannot guarantee upstream availability. The saved default example is explicitly dated and is used only when live loading fails. Very tall indivisible figures, tables or preformatted blocks currently produce a formatting error instead of silently discarding content. Images that cannot load are visibly marked. Fonts must finish loading before pagination succeeds. Browser-specific print behavior still needs cross-browser verification.

The historical audit under `audit/2026-11-28/` describes baseline commit `dc97408`; its original source line references and diagnostic scripts are historical evidence, not current acceptance tests.
