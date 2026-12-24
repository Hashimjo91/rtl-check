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

## Flutter apps

Flutter draws its own text, so a browser has nothing to measure. A small helper makes the same four checks inside a Flutter widget test instead, for mobile and web apps.

```yaml
dev_dependencies:
  rtl_check:
    git:
      url: https://github.com/Hashimjo91/rtl-check.git
      path: flutter
```

```dart
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rtl_check/rtl_check.dart';

void main() {
  testWidgets('home screen in Arabic', (tester) async {
    tester.platformDispatcher.localesTestValue = [const Locale('ar')]; // tests start in English
    addTearDown(tester.platformDispatcher.clearLocalesTestValue);
    await checkRtl(tester, const MyApp());
  });
}
```

```text
FAIL 390 Row lib/main.dart:10:7 | content does not fit | 210px on the right
FAIL 390+1440 Text lib/main.dart:12:25 | letter-spacing on Arabic | 4.0px
```

- **Language:** the app must be showing Arabic. If it keeps its own language setting, set that in the test instead. A screen with no Arabic gets a `NOTE`.
- **Squeezed text:** it also fails when an Arabic word is split across lines, because its column is too narrow for even one word.
- **Another screen:** pass `open:` with the taps that lead to it.
- **Other sizes:** pass `sizes:`. The default is 390 by 844 and 1440 by 900. Try a 320-wide phone with large text too: `tester.platformDispatcher.textScaleFactorTestValue = 1.5`.
- **Fonts:** fonts bundled with the app are loaded for you. If the app uses the phone's own Arabic font, pass a file for it, for example `fonts: {'Roboto': 'path/to/an-arabic-font.ttf'}`. Without a real Arabic font you get an `ERROR`, never a pass.
- **Letter-spacing:** Flutter's Material theme adds up to 0.5px to all text. On Arabic that is a `NOTE`; anything larger is a `FAIL`.
- **Not covered:** list items that haven't been scrolled to, and text typed into fields. It prints lines only, with no image.

## What it doesn't do

- It doesn't check arrow or icon direction, translation quality, or pages behind a sign-in.
- It doesn't fix anything; it only reports.
- The browser check has only been tested in Chromium, not Safari or Firefox. The Flutter helper has only been tested on Flutter 3.47, on made-up screens and one real app.
- The browser check can't read pages drawn on a canvas, such as Flutter web. It reports an `ERROR` for them.
- It can still raise false alarms on designs it hasn't seen before.

## More

- [`rtl-check/SKILL.md`](rtl-check/SKILL.md): the Claude Code skill, with the usual fix for each problem.
- [`docs/design.md`](docs/design.md): how each check works, and what is not covered.
- `npm test`, and `flutter test` in the `flutter` folder: run the tests, which include cases that must fail and cases that must pass for each check.

## Licence and credit

Copyright 2026 Aretastech. Licensed under the [Apache License 2.0](LICENSE).

You may use, change and share it, including commercially. If you share it, or something built from it, you must include the licence, keep the copyright notices, and keep the credit to Aretastech in [`NOTICE`](NOTICE).
