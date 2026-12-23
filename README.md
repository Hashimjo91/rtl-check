# rtl-check

Created by Hashem Alhusban at [Aretastech](https://aretastech.com).

Checks Arabic and other right-to-left pages in a real browser, and tells you exactly what's broken, where, and by how many pixels.

It opens each page at phone width (390px) and desktop width (1440px) and measures what is actually on screen. It is for anyone building Arabic pages, especially with an AI agent: the agent runs one command and reads a few lines, instead of taking many screenshots and judging them by eye.

`rtl-check` is a working name, and the tool is still on trial.

## What it checks

1. **Sideways scroll:** the page is wider than the screen. It names the element responsible, when it can find it, and by how many pixels.
2. **Cut-off text:** words that are clipped or spill out of their box.
3. **Letter-spacing on Arabic:** spacing meant for Latin text, which can break the joins between Arabic letters. Chromium may keep them joined, so the problem might not show in the image.
4. **Wrong language or direction:** for example, an Arabic page that tells browsers and screen readers it is English.

## Use

Needs Node. The only dependency is Playwright, with its Chromium browser.

```sh
git clone https://github.com/Hashimjo91/rtl-check.git
cd rtl-check
npm ci
npx playwright install chromium
node rtl-check/check.mjs [--out image.png] <url> [<url>...]
```

Addresses start with `http://`, `https://` or `file://`. It only loads pages: it never submits forms or signs in.

## What you get back

```text
FAIL http://localhost:3000/ar 390+1440 #wide | page scrolls sideways to the left (reached by p inside it) | 60px
PASS http://localhost:3000/en 390+1440 no sideways scroll; no cut-off text (6 text blocks); ...
IMAGE rtl-check.png
```

- `FAIL`: one line per problem, with the page, width, element and size.
- `PASS`: one line per page, saying what was checked.
- `ERROR`: the page was not checked, for example because it didn't load. It is never counted as a pass.
- `NOTE`: something for a person to look at, such as a row that may be a carousel.
- `IMAGE`: one combined picture, with problems outlined in red and carousel notes in orange.

Exit code: 0 passed, 1 problems found, 2 at least one page not checked.

## What it doesn't do

- It doesn't check arrow or icon direction, translation quality, or pages behind a sign-in.
- It doesn't fix anything; it only reports.
- It has only been tested in Chromium, not Safari or Firefox.
- It can still raise false alarms on designs it hasn't seen before.

## More

- [`rtl-check/SKILL.md`](rtl-check/SKILL.md): the Claude Code skill, with the usual fix for each problem.
- [`docs/design.md`](docs/design.md): how each check works, and what is not covered.
- `npm test`: runs the tests, which include a page that must fail and one that must pass for each check.

## Licence and credit

Copyright 2026 Aretastech. Licensed under the [Apache License 2.0](LICENSE).

You may use, change and share it, including commercially. If you share it, or something built from it, you must include the licence, keep the copyright notices, and keep the credit to Aretastech in [`NOTICE`](NOTICE).
