# RTL page checker: first version design

Status: built (2026-12-23) and on trial. `rtl-check` is a working name.

One Playwright script opens each URL at 390 and 1440 wide, measures the rendered page, prints findings and saves one combined image. A one-page skill explains when to run it and how to fix each finding.

## Checks

| Check | How it is measured | Fails when | Likely false alarms, and what prevents them |
|---|---|---|---|
| 1. Sideways scroll | `scrollWidth - clientWidth` of the page. Scrollbars take up space at 1440, as on Windows, and not at 390, as on phones. Whether a user can scroll is read from the page's own `overflow-x`. The cause is the element reaching furthest past the edge, confirmed by hiding it and measuring again. | The page overflows by more than 1px and `overflow-x` lets it scroll. If no cause is found it still fails, with "cause not found". | `overflow-x: hidden` on the page: it measures as overflow, but a user can't scroll it, so it goes to check 2. Tables scrolling in their own container and fixed elements: skipped when looking for the cause. |
| 2. Cut-off text | The position of each piece of text against the nearest box that clips it, or against the page edge where it can't be scrolled to. Also text spilling out of a button or a box with its own background or border. | Text is partly hidden: over 2px sideways, or over a quarter of the font size vertically. | Ellipsis and line-clamp: skipped as deliberate. Fully hidden text (closed menus, carousel slides, screen-reader text): skipped. Tall Arabic glyphs with tight line-height: covered by the vertical tolerance. |
| 3. Letter-spacing on Arabic | The browser's computed `letter-spacing` on elements whose own text contains Arabic letters. | The value is above 0. | English words inside Arabic text: only the element's own text counts. Inherited spacing: reported once with a count. |
| 4. `lang` and `dir` | The page's main script, by counting Arabic and Latin letters in visible text, compared with the script of `lang` on `<html>` and the direction that most of that text is actually laid out in. | `lang` is missing or belongs to the other script, the direction is wrong for the script, or right-to-left is set only in CSS with no `dir`. | Persian and Urdu (`fa`, `ur`) are valid for Arabic script. An English page without `dir` passes. `dir` on `<body>` or on a container around the text is accepted. Mixed or very short pages: reported as "not checked". |

The tolerances are starting values, to be adjusted after the real-site run.

## Run and output

- Wait for page load and fonts, scroll to the bottom and back, then wait a short fixed time. Every wait has a limit.
- `FAIL <page> <width> <selector> <problem> <value>`, one line per finding, with repeats grouped.
- `PASS <page> <what was checked>`, only for a page with no findings at either width.
- `ERROR <page> <reason>` for a failed load, HTTP 400 or above, or a page with no measurable text.
- Exit code 0: all passed. 1: findings. 2: at least one error.
- Combined image: the screenshots placed in a local HTML page, which is itself screenshotted, so no image library is needed. Long pages are cropped and labelled as cropped.
- Page content is never executed or followed as instructions. Selectors are cleaned and shortened, and page text is not printed.

## Files

```
rtl-check/
  SKILL.md        when to run, how to fix each finding, what needs human judgement
  check.mjs       the script; all measuring happens here
test/
  check.test.mjs  runs the script on every page below (Node's built-in test runner)
  pages/          one failing and one passing page per check
package.json      playwright 1.63.0, the only dependency
docs/design.md
```

## Changed while building

- The mouse-wheel confirmation was dropped: a carousel or map under the pointer can swallow the wheel and turn a real problem into a pass. In our probe the `overflow-x` rule agreed with real wheel scrolling.
- Real scrollbars show only at 1440. At 390 they would report 15px of overflow that phones do not have.
- Direction is judged on the text, not on `<body>`. The first real-site run (2026-12-23) reported three correct pages that set `dir` on a container.
- `text-box` trimming is allowed for: video labels on a real site use it, and it looked like cut-off text.
- An overflow caused by `::before` or `::after` is found by hiding half of them at a time. Text clipped to nothing with `clip` or `clip-path` counts as hidden.
- A partly visible item in a row is a NOTE, not a FAIL. A carousel's next slide and a row that does not fit measure the same, so a person has to look.
- Pages are asked for reduced motion. A moving strip may then show its still version, so its moving version is not checked.

## Not covered

- Text inside iframes, closed shadow roots, images, canvas or form fields.
- Sideways scroll inside a full-page panel: only the page itself is measured, so an app that scrolls inside its own container can pass wrongly.
- Real phone behaviour: 390 is a narrow desktop window, so a missing viewport tag is not detected.
- Browsers other than Chromium.
- Anything that appears only after a click, sign-in or consent choice.
- Fonts that failed to load, and Arabic web fonts in general: the tests imitate a tall one but use none.
- Letter-spacing is not visible in the image: Chromium 153 left Arabic letters joined in our test (4px of spacing widened a two-word phrase by 4px in total, against 20px for a five-letter Latin word). Other browsers were not tested.

## Flutter helper

`flutter/lib/rtl_check.dart` runs inside a widget test, because Flutter draws to a canvas and gives a browser no text to measure. The accessibility tree was considered instead: it has the text, but not how it is clipped or spaced, and it does not exist for mobile builds in a browser.

| Check | How it is measured |
|---|---|
| 1. Content that does not fit | Flutter's own overflow errors, collected instead of stopping at the first. |
| 2. Cut-off text | Each word's box against its own widget, every ancestor that clips, and the screen. Scrollable directions are free. Ellipsis and fade are deliberate; `maxLines` with neither is a failure. So is an Arabic word split across lines. |
| 3. Letter-spacing on Arabic | The style of each piece of text. Up to 0.5px is a NOTE, because Material's default styles add that much to every script. |
| 4. Language and direction | The main script by letter count, against the app's locale and the direction of the text. |

- Flutter tests draw missing letters as equal boxes, so sizes mean nothing without a real Arabic font. The helper compares three Arabic letters: equal widths are an ERROR for that text, and the rest of the screen is still checked. A fixed-width Arabic font gets that ERROR too.
- Words are measured, not lines: the space that ends a wrapped line hangs outside its box.
- From the first real app (2026-12-24): text counts as cut by its own box only when it was laid out larger than the box, because a wrapped line of mixed Arabic and English can overhang by one space. Mostly Latin text in an Arabic app is a NOTE, because names and emails are often Latin. The split-word rule comes from columns 11 to 48px wide that raised no overflow error.
- Text hidden by routes, tabs, `Offstage` or zero opacity is skipped. Text hidden only from screen readers is still checked.
- Not covered: items a lazy list has not built, text inside fields, content inside a zoom-and-pan view (it may be flagged wrongly), and how a real phone's font measures.
