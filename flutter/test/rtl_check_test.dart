import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rtl_check/rtl_check.dart';

/// Any font with Arabic letters will do; none is shipped with this repo.
final font = [
  'C:/Windows/Fonts/arial.ttf',
  '/System/Library/Fonts/Supplemental/Arial.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
].firstWhere((f) => File(f).existsSync());

const long = 'هذا نص عربي طويل لا يتسع له الصندوق الصغير الذي وضع فيه على هذه الشاشة';
const plain = TextStyle(fontFamily: 'Real', fontSize: 16, letterSpacing: 0);

Widget app(Widget body, {String locale = 'ar', TextDirection direction = TextDirection.rtl}) => Localizations(
  locale: Locale(locale),
  delegates: const [DefaultWidgetsLocalizations.delegate, DefaultMaterialLocalizations.delegate],
  child: MediaQuery(
    data: const MediaQueryData(),
    child: Directionality(
      textDirection: direction,
      child: Material(
        textStyle: plain,
        child: Align(alignment: Alignment.topCenter, child: body),
      ),
    ),
  ),
);

/// A paragraph that is fine, so that every screen has a clear main language.
const fine = Text('هذه فقرة عربية سليمة تملأ الشاشة وتلتف على أكثر من سطر');

Future<String> problems(WidgetTester t, Widget w, {Future<void> Function()? open}) async {
  try {
    await checkRtl(t, w, open: open, fonts: {'Real': font});
  } on TestFailure catch (e) {
    return e.message!;
  }
  return '';
}

void bad(String name, Widget Function() w, List<String> expected, {int lines = 1}) => testWidgets('fails: $name', (t) async {
  final message = await problems(t, w());
  for (final e in expected) {
    expect(message, contains(e));
  }
  expect(message.split('\n').skip(1).where((l) => !l.startsWith('NOTE')), hasLength(lines), reason: message);
});

void good(String name, Widget Function() w, {String? note}) => testWidgets('passes: $name', (t) async {
  final lines = await checkRtl(t, w(), fonts: {'Real': font});
  expect(lines.first, startsWith('PASS 390: '));
  expect(lines.skip(1).join('\n'), note == null ? isEmpty : contains(note));
});

Widget column(List<Widget> c) => Column(children: [fine, ...c]);

void main() {
  group('content that does not fit', () {
    bad(
      'row wider than a phone',
      () => app(
        column(const [
          Row(children: [SizedBox(width: 300, height: 9), Text('نص في آخر الصف لا مكان له')]),
        ]),
      ),
      ['FAIL 390 Row test/rtl_check_test.dart:', 'content does not fit | ', 'px on the '],
    );
    bad(
      'text cut by that row is not reported twice',
      () => app(
        column(const [
          Row(children: [Text('نص في أول الصف لا مكان له'), SizedBox(width: 300, height: 9)]),
        ]),
      ),
      ['content does not fit'],
    );
    good(
      'row that shares its width',
      () => app(
        column(const [
          Row(
            children: [
              SizedBox(width: 300, height: 9),
              Expanded(child: Text('نص في آخر الصف')),
            ],
          ),
        ]),
      ),
    );
    good(
      'wide row in its own scroller',
      () => app(
        column([
          const SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(children: [Text(long), SizedBox(width: 1500, height: 9), Text(long)]),
          ),
        ]),
      ),
    );
  });

  group('cut-off text', () {
    bad('one line in a narrow box', () => app(column(const [SizedBox(width: 140, child: Text(long, softWrap: false))])), [
      'FAIL 390+1440 Text test/',
      'text cut off at the ',
      'by its own box | ',
    ]);
    bad('box too short for its lines', () => app(column(const [SizedBox(width: 140, height: 30, child: Text(long))])), [
      'cut off at the bottom by its own box',
    ]);
    bad('maxLines with no ellipsis', () => app(column(const [SizedBox(width: 140, child: Text(long, maxLines: 1))])), [
      'text ends early with no ellipsis | maxLines: 1',
    ]);
    bad(
      'cut by a parent',
      () => app(
        column([
          const SizedBox(
            width: 120,
            height: 40,
            child: ClipRect(
              child: OverflowBox(
                alignment: Alignment.centerRight,
                maxWidth: 400,
                child: SizedBox(width: 400, child: Text('نص عربي أوسع من أبيه الذي يقصه')),
              ),
            ),
          ),
        ]),
      ),
      ['by ClipRect'],
    );
    bad(
      'pushed past the edge of the screen',
      () => app(
        column([
          Transform.translate(
            offset: const Offset(60, 0),
            child: const SizedBox(width: double.infinity, child: Text(long)),
          ),
        ]),
      ),
      ['by the edge of the screen'],
      lines: 1,
    );
    bad('five of the same become one line', () => app(column([for (var i = 0; i < 5; i++) const SizedBox(width: 140, child: Text(long, softWrap: false))])), [
      '(5 places)',
    ]);
    bad(
      'cut sideways inside a vertical list',
      () => app(
        ListView(
          children: const [
            fine,
            Align(child: SizedBox(width: 140, child: Text(long, softWrap: false))),
          ],
        ),
      ),
      ['by its own box'],
    );
    bad('column so narrow that words break into letters', () => app(column(const [SizedBox(width: 11, child: Text('مؤسسة الصيانة'))])), [
      'an Arabic word is split across lines, for lack of room | the text is 11px wide',
    ]);
    good(
      'wrapped line of mixed Arabic and English',
      () => app(
        SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: column([
            for (var w = 200.0; w < 340; w += 3)
              SizedBox(width: w, child: const Text('8 أيلول 2026 — Layla Al-Qaisi — membership role changed — Rania Al-Nsour')),
          ]),
        ),
      ),
      note: 'mostly Latin',
    );
    good(
      'ellipsis and fade',
      () => app(
        column(const [
          SizedBox(width: 140, child: Text(long, maxLines: 1, overflow: TextOverflow.ellipsis)),
          SizedBox(width: 140, child: Text(long, softWrap: false, overflow: TextOverflow.fade)),
        ]),
      ),
    );
    bad(
      'ellipsis in a box too short for the line',
      () => app(column(const [SizedBox(width: 140, height: 9, child: Text(long, maxLines: 1, overflow: TextOverflow.ellipsis))])),
      ['cut off at the bottom by its own box'],
    );
    bad(
      'pushed out sideways inside a vertical list',
      () => app(
        ListView(
          children: [
            fine,
            Transform.translate(offset: const Offset(60, 0), child: const Text(long)),
          ],
        ),
      ),
      ['cut off at the right by '],
    );
    good('text longer than the screen, in a scrolling page', () => app(SingleChildScrollView(child: column([Text(long * 90)]))));
    good('font taller than its line', () => app(column(const [SizedBox(height: 24, child: Text('سطر', style: TextStyle(fontSize: 40, height: .6)))])));
    good(
      'text further down a scrolling page',
      () => app(SingleChildScrollView(child: column(const [SizedBox(height: 830), Text(long), SizedBox(height: 900), Text(long)]))),
    );
    good(
      'half-shown card in a carousel',
      () => app(
        column([
          SizedBox(
            height: 60,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [for (var i = 0; i < 9; i++) const SizedBox(width: 230, child: Text('بطاقة في شريط متحرك'))],
            ),
          ),
        ]),
      ),
    );
    good(
      'hidden text: other tab, transparent, closed menu',
      () => app(
        column([
          const SizedBox(
            width: 200,
            height: 60,
            child: IndexedStack(
              children: [
                Text('التبويب الظاهر'),
                SizedBox(width: 50, child: Text(long, softWrap: false)),
              ],
            ),
          ),
          const Opacity(opacity: 0, child: SizedBox(width: 50, child: Text(long, softWrap: false))),
          const Offstage(child: SizedBox(width: 50, child: Text(long, softWrap: false))),
          const ClipRect(child: Align(heightFactor: 0, child: Text(long))),
        ]),
      ),
    );
    bad(
      'text hidden from screen readers is still drawn',
      () => app(column(const [ExcludeSemantics(child: SizedBox(width: 140, child: Text(long, softWrap: false)))])),
      ['by its own box'],
    );
    good('tight line height', () => app(column(const [SizedBox(height: 16, child: Text('سطر واحد', style: TextStyle(height: 1)))])));
  });

  group('letter-spacing', () {
    bad('on Arabic', () => app(column(const [Text('عنوان متباعد', style: TextStyle(letterSpacing: 2))])), ['letter-spacing on Arabic | 2.0px']);
    bad(
      'inherited by a span',
      () => app(
        column(const [
          Text.rich(
            TextSpan(
              style: TextStyle(letterSpacing: 3),
              children: [TextSpan(text: 'عنوان')],
            ),
          ),
        ]),
      ),
      ['| 3.0px'],
    );
    good(
      'on English words inside Arabic',
      () => app(
        column(const [
          Text.rich(
            TextSpan(
              text: 'كلمة ',
              children: [TextSpan(text: 'BETA', style: TextStyle(letterSpacing: 2))],
            ),
          ),
        ]),
      ),
    );
    good(
      'the Material default is only a note',
      () => app(column(const [Text('نص بنمط افتراضي', style: TextStyle(letterSpacing: .25))])),
      note: '1 texts, first at Text test/rtl_check_test.dart:',
    );
  });

  group('language and direction', () {
    bad('Arabic laid out left to right', () => app(column(const []), direction: TextDirection.ltr), [
      'text runs the wrong way for its language | should be right to left',
    ]);
    bad('Arabic screen in an English app', () => app(column(const []), locale: 'en'), ['locale is en, text is mostly Arabic script']);
    good(
      'names and data in English in an Arabic app are only a note',
      () => app(const Text('Rania Al-Nsour, rania@example.com, Layla Al-Qaisi')),
      note: 'mostly Latin text in an Arabic app',
    );
    bad('English app laid out right to left', () => app(const Text('This whole screen is written in plain English words'), locale: 'en'), [
      'should be left to right',
    ]);
    good(
      'English screen',
      () => app(const Text('This whole screen is written in plain English words'), locale: 'en', direction: TextDirection.ltr),
      note: 'no Arabic on this screen',
    );
    good('Persian', () => app(const Text('این یک متن فارسی کامل و درست برای آزمایش است'), locale: 'fa'));
    good(
      'a phone number and an English name inside Arabic',
      () => app(column(const [Text('Aretastech', textDirection: TextDirection.ltr), Text('+962 7 9000 0000', textDirection: TextDirection.ltr)])),
    );
    good('too little text is not judged', () => app(const Text('نعم')), note: 'language and direction not checked');
  });

  group('never a pass when nothing was measured', () {
    bad('no text', () => app(const SizedBox(width: 9, height: 9)), ['ERROR 390+1440 - | no measurable text']);
    testWidgets('fails: Arabic in a font that has no Arabic letters', (t) async {
      // Flutter's icon font: real, and without a single letter.
      final icons = '${Platform.environment['FLUTTER_ROOT']}/bin/cache/artifacts/material_fonts/MaterialIcons-Regular.otf';
      await expectLater(
        checkRtl(
          t,
          app(const Text(long, style: TextStyle(fontFamily: 'Icons'))),
          fonts: {'Icons': icons},
        ),
        throwsA(isA<TestFailure>().having((e) => e.message, 'message', contains("no real Arabic font"))),
      );
    });
    bad(
      'one text with no font does not stop the rest from being checked',
      () => app(column(const [Text('زر بلا خط', style: TextStyle(inherit: false, fontSize: 16)), SizedBox(width: 140, child: Text(long, softWrap: false))])),
      ['ERROR 390+1440 Text', 'names no font family', 'FAIL 390+1440 Text', 'by its own box'],
      lines: 2,
    );
    bad(
      'a row too wide only because of a missing font is not blamed',
      () => app(
        column(const [
          Row(
            children: [Text('نص بخط مفقود يبدو أعرض مما هو عليه في الحقيقة', style: TextStyle(fontFamily: 'Missing'))],
          ),
        ]),
      ),
      ['ERROR'],
    );
    bad(
      'Arabic drawn with the test font',
      () => app(
        const SizedBox(
          width: 140,
          child: Text(long, softWrap: false, style: TextStyle(fontFamily: 'Missing')),
        ),
      ),
      ['ERROR', "no real Arabic font", "'Missing'"],
    );
  });

  testWidgets('checks the screen that open() leads to', (t) async {
    final screen = app(
      Navigator(
        onGenerateRoute: (_) => MaterialPageRoute(
          builder: (c) => Material(
            textStyle: plain,
            child: Column(
              children: [
                fine,
                TextButton(
                  onPressed: () => Navigator.push(
                    c,
                    MaterialPageRoute(
                      builder: (_) => Material(
                        textStyle: plain,
                        child: column(const [Center(child: SizedBox(width: 140, child: Text(long, softWrap: false)))]),
                      ),
                    ),
                  ),
                  child: const Text('التالي', style: plain),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    expect(await problems(t, screen), isEmpty);
    expect(await problems(t, screen, open: () => t.tap(find.text('التالي'))), contains('by its own box'));
  });

  testWidgets('other errors still fail the test, and the screen size is put back', (t) async {
    const before = Size(500, 600);
    t.view.physicalSize = before;
    addTearDown(t.view.reset);
    await problems(t, app(Builder(builder: (_) => throw StateError('app bug'))));
    expect(t.takeException(), isNotNull);
    expect(t.view.physicalSize, before);
  });
}
