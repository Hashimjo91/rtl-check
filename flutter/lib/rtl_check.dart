// rtl-check, Copyright 2026 Aretastech (https://aretastech.com). SPDX-License-Identifier: Apache-2.0
/// Measures right-to-left layout problems on Flutter screens, inside a widget test.
library;

import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

/// Shows [app] at each of [sizes] and fails with one line per problem found.
///
/// [open] runs after the app is shown, to reach the screen to check (tap, scroll).
/// Fonts bundled with the app are loaded. If its Arabic text uses the phone's own font,
/// pass a font file for that family: `fonts: {'Roboto': 'C:/Windows/Fonts/arial.ttf'}`.
///
/// Returns the printed lines when nothing failed.
Future<List<String>> checkRtl(
  WidgetTester tester,
  Widget app, {
  List<Size> sizes = const [Size(390, 844), Size(1440, 900)],
  Future<void> Function()? open,
  Map<String, String> fonts = const {},
}) async {
  await tester.runAsync(() => _loadFonts(fonts));
  final found = <String, _Finding>{};
  final checked = <String>[];
  final view = tester.view;
  final (oldSize, oldRatio) = (view.physicalSize, view.devicePixelRatio);
  try {
    for (final size in sizes) {
      view.devicePixelRatio = 1;
      view.physicalSize = size;
      final overflows = <FlutterErrorDetails>[];
      final previous = FlutterError.onError;
      FlutterError.onError = (d) => d.exception.toString().contains(' overflowed by ') ? overflows.add(d) : previous?.call(d);
      try {
        // A new key rebuilds everything: Flutter reports each overflow only once.
        await tester.pumpWidget(KeyedSubtree(key: UniqueKey(), child: app));
        await tester.pump(const Duration(seconds: 1));
        if (open != null) {
          await open();
          await tester.pump(); // starts any page transition, which the next line finishes
          await tester.pump(const Duration(seconds: 1));
        }
      } finally {
        FlutterError.onError = previous;
      }
      final screen = _View(size, found);
      screen.measure(tester.binding.renderViews.first, overflows);
      checked.add('${size.width.round()}: ${screen.summary}');
    }
  } finally {
    view.physicalSize = oldSize;
    view.devicePixelRatio = oldRatio;
  }
  final lines = [for (final f in found.values) f.toString()]..sort();
  if (lines.any((l) => !l.startsWith('NOTE'))) fail('rtl-check\n${lines.join('\n')}');
  lines.insert(0, 'PASS ${checked.join('; ')}');
  lines.forEach(debugPrint);
  return lines;
}

final _loaded = <String>{};

Future<void> _loadFonts(Map<String, String> files) async {
  if (_loaded.add('')) {
    final manifest = json.decode(await rootBundle.loadString('FontManifest.json')) as List;
    for (final font in manifest.cast<Map<String, dynamic>>()) {
      final loader = FontLoader(font['family'] as String);
      for (final f in font['fonts'] as List) {
        loader.addFont(rootBundle.load((f as Map)['asset'] as String));
      }
      await loader.load();
    }
  }
  for (final MapEntry(key: family, value: path) in files.entries) {
    if (!_loaded.add('$family $path')) continue;
    final bytes = File(path).readAsBytesSync();
    await (FontLoader(family)..addFont(Future.value(ByteData.sublistView(bytes)))).load();
  }
}

class _Finding {
  _Finding(this.level, this.where, this.problem);
  final String level, where, problem;
  final widths = <int>{};
  double? value;
  String? detail;
  var _places = <int, int>{};

  @override
  String toString() {
    final places = _places.values.fold(0, max);
    return [
          '$level ${widths.join('+')} $where',
          problem,
          if (detail != null) detail! else if (value != null) '${value! < 10 ? value!.toStringAsFixed(1) : value!.round()}px',
        ].join(' | ') +
        (places > 1 ? ' ($places places)' : '');
  }
}

final _arabic = RegExp(r'\p{Script=Arabic}', unicode: true);
final _arabicWord = RegExp(r'[\p{Script=Arabic}\p{M}]+', unicode: true);
final _latin = RegExp(r'\p{Script=Latin}', unicode: true);
final _readable = RegExp(r'[\p{L}\p{N}]', unicode: true);
const _arabicScript = {'ar', 'fa', 'ur', 'ps', 'ug', 'ckb', 'sd', 'ks'};

class _View {
  _View(this.size, this.found);
  final Size size;
  final Map<String, _Finding> found;
  final paragraphs = <RenderParagraph>[];
  String summary = '';

  void add(String level, RenderObject? at, String problem, {double? value, String? detail}) {
    final where = at == null ? '-' : _where(at);
    final f = found.putIfAbsent('$level $where $problem', () => _Finding(level, where, problem));
    final width = size.width.round();
    f.widths.add(width);
    f._places[width] = (f._places[width] ?? 0) + 1;
    if (value != null) f.value = max(f.value ?? 0, value);
    f.detail ??= detail;
  }

  void measure(RenderObject root, List<FlutterErrorDetails> overflows) {
    _collect(root);
    if (paragraphs.isEmpty) return add('ERROR', null, 'no measurable text on the screen');

    if (!paragraphs.any((p) => _arabic.hasMatch(_plain(p)))) {
      add('NOTE', null, 'no Arabic on this screen', detail: 'if there should be, set the app to Arabic before calling checkRtl');
    }
    var spaced = 0;
    RenderParagraph? spacedAt;
    final realFont = <TextStyle, bool>{};
    final unsized = <RenderObject>{};
    for (final p in paragraphs) {
      var reported = false;
      _spans(p.text, const TextStyle(), (text, style) {
        if (!_arabic.hasMatch(text)) return;
        if (!realFont.putIfAbsent(style, () => _hasArabicFont(style)) && unsized.add(p)) {
          // Flutter tests draw every missing letter as a box, so no width measured here means anything.
          final family = style.fontFamily;
          add(
            'ERROR',
            p,
            'no real Arabic font, so its size was not checked',
            detail: family == null || family == 'FlutterTest'
                ? 'its style names no font family, so a phone uses its own font'
                : "pass one for its family, '$family', in fonts:",
          );
        }
        final spacing = style.letterSpacing ?? 0;
        // Material's own text styles add up to 0.5 to every script, so that much is not the app's choice.
        if (spacing > 0.5 && !reported) {
          reported = true;
          add('FAIL', p, 'letter-spacing on Arabic', value: spacing);
        } else if (spacing > 0) {
          spaced++;
          spacedAt ??= p;
        }
      });
    }
    if (spacedAt != null) {
      add(
        'NOTE',
        null,
        'small letter-spacing on Arabic, usually from the Material theme',
        detail: '$spaced texts, first at ${_where(spacedAt!)}; set letterSpacing to 0 in the theme',
      );
    }
    final language = _language();

    final overflowing = <RenderObject>{};
    for (final d in overflows) {
      final nodes = d.informationCollector?.call() ?? const <DiagnosticsNode>[];
      final creator = nodes.whereType<DiagnosticsDebugCreator>().firstOrNull?.value;
      final at = creator is DebugCreator ? creator.element.renderObject : null;
      if (at != null) overflowing.add(at);
      if (unsized.any((p) => _isInside(p, at))) continue; // the boxes may be all that made it too wide
      final by = d.exception.toString().split('\n').first.split(' overflowed by ').last.replaceAll(RegExp(r'\.$'), '');
      add('FAIL', at, 'content does not fit', detail: by.replaceAll(' pixels', 'px'));
    }
    for (final p in paragraphs) {
      if (!unsized.contains(p)) _cut(p, overflowing);
    }
    summary = 'content fits; no cut-off text (${paragraphs.length} texts); no large letter-spacing on Arabic; $language';
  }

  // Follows what is on screen: hidden routes, tabs and fully transparent parts are left out.
  void _collect(RenderObject node) {
    if (node is RenderParagraph && _readable.hasMatch(_plain(node))) paragraphs.add(node);
    // These hide text from screen readers only; it is still drawn.
    final drawn = node is RenderExcludeSemantics || node is RenderIgnorePointer || node is RenderAbsorbPointer || node is RenderSemanticsAnnotations;
    drawn ? node.visitChildren(_collect) : node.visitChildrenForSemantics(_collect);
  }

  String _language() {
    int letters(RegExp script, Iterable<RenderParagraph> from) => from.fold(0, (n, p) => n + script.allMatches(_plain(p)).length);
    final arabic = letters(_arabic, paragraphs), latin = letters(_latin, paragraphs), all = arabic + latin;
    if (all < 20 || max(arabic, latin) < all * 0.6) {
      add('NOTE', null, 'language and direction not checked: too little text, or no main script');
      return 'language not checked';
    }
    final isArabic = arabic > latin;
    final sample = paragraphs.firstWhere((p) => (isArabic ? _arabic : _latin).hasMatch(_plain(p)));
    final creator = sample.debugCreator;
    final locale = creator is DebugCreator ? Localizations.maybeLocaleOf(creator.element) : null;
    final arabicApp = locale != null && _arabicScript.contains(locale.languageCode);
    if (!isArabic && arabicApp) {
      add('NOTE', null, 'mostly Latin text in an Arabic app', detail: 'untranslated, or only names and data?');
      return 'locale=$locale, text mostly Latin';
    }
    final right = isArabic ? TextDirection.rtl : TextDirection.ltr;
    final script = isArabic ? _arabic : _latin;
    final wrong = paragraphs.where((p) => p.textDirection != right);
    if (letters(script, wrong) > max(arabic, latin) / 2) {
      add(
        'FAIL',
        wrong.firstWhere((p) => script.hasMatch(_plain(p))),
        'text runs the wrong way for its language',
        detail: isArabic ? 'should be right to left' : 'should be left to right',
      );
    }
    if (isArabic && locale != null && !arabicApp) {
      add('FAIL', null, 'the app language does not match its text', detail: 'locale is $locale, text is mostly Arabic script');
    }
    return 'locale=${locale ?? 'none'} direction=${right.name}';
  }

  void _cut(RenderParagraph p, Set<RenderObject> overflowing) {
    final style = p.text.style ?? const TextStyle();
    final fontSize = p.textScaler.scale(style.fontSize ?? 14);
    Rect? text;
    // Word by word: the space that ends a wrapped line hangs outside the box, and nobody sees it.
    final words = RegExp(r'\S+').allMatches(_plain(p));
    for (final box in words.expand((w) => p.getBoxesForSelection(TextSelection(baseOffset: w.start, extentOffset: w.end)))) {
      var r = box.toRect();
      if (r.width < 1) continue;
      // Tall fonts report more height than the line gives them; only the line itself has to be visible.
      final line = fontSize * (style.height ?? double.infinity);
      if (r.height > line) r = Rect.fromCenter(center: r.center, width: r.width, height: line);
      text = text?.expandToInclude(r) ?? r;
    }
    if (text == null) return;
    text = MatrixUtils.transformRect(p.getTransformTo(null), text);

    var seen = text;
    var freeX = false, freeY = false;
    var worst = 0.0;
    var problem = '';
    void limit(Rect clip, String by) {
      final sides = {
        if (!freeX) 'left': (clip.left - text!.left, 2.0),
        if (!freeX) 'right': (text!.right - clip.right, 2.0),
        if (!freeY) 'top': (clip.top - text!.top, fontSize / 4),
        if (!freeY) 'bottom': (text!.bottom - clip.bottom, fontSize / 4),
      };
      sides.forEach((side, v) {
        if (v.$1 > v.$2 && v.$1 > worst) {
          worst = v.$1;
          problem = 'text cut off at the $side by $by';
        }
      });
      seen = Rect.fromLTRB(
        freeX ? seen.left : max(seen.left, clip.left),
        freeY ? seen.top : max(seen.top, clip.top),
        freeX ? seen.right : min(seen.right, clip.right),
        freeY ? seen.bottom : min(seen.bottom, clip.bottom),
      );
    }

    // An ellipsis or a fade shows the reader that there is more, so it is taken as deliberate.
    final shortened = p.overflow == TextOverflow.ellipsis || p.overflow == TextOverflow.fade;
    if (!shortened && p.didExceedMaxLines) {
      add('FAIL', p, 'text ends early with no ellipsis', detail: 'maxLines: ${p.maxLines}');
    }
    final box = MatrixUtils.transformRect(p.getTransformTo(null), Offset.zero & p.size);
    if (shortened) {
      text = Rect.fromLTRB(
        max(text.left, box.left),
        text.top,
        min(text.right, box.right),
        p.overflow == TextOverflow.fade ? min(text.bottom, box.bottom) : text.bottom,
      );
      seen = text;
    }
    // Text is only clipped by its own box when it was laid out larger than that box.
    final clipped = p.didExceedMaxLines || p.textSize.width > p.size.width || p.textSize.height > p.size.height;
    if (clipped && p.overflow != TextOverflow.visible) limit(box, 'its own box');
    RenderObject node = p;
    for (RenderObject? parent = p.parent; parent != null; node = parent, parent = parent.parent) {
      if (overflowing.contains(parent)) return; // already reported as content that does not fit
      if (parent is RenderAbstractViewport) {
        final axis = parent is RenderViewportBase ? parent.axis : _axisOf(parent);
        final clip = parent.describeApproximatePaintClip(node);
        freeX |= axis != Axis.vertical;
        freeY |= axis != Axis.horizontal;
        if (clip != null) limit(MatrixUtils.transformRect(parent.getTransformTo(null), clip), 'the scrolling area around it');
        continue;
      }
      final clip = parent.describeApproximatePaintClip(node);
      if (clip != null && parent.parent != null) limit(MatrixUtils.transformRect(parent.getTransformTo(null), clip), _name(parent));
    }
    limit(Offset.zero & size, 'the edge of the screen');
    if (seen.width < 8 || seen.height < 8) return; // fully hidden: a closed menu or an off-screen panel
    if (problem.isNotEmpty) add('FAIL', p, problem, value: worst);
    // Arabic words never break, so a word on two lines means there was no room for even one.
    final broken = _arabicWord.allMatches(_plain(p)).any((w) {
      final tops = p.getBoxesForSelection(TextSelection(baseOffset: w.start, extentOffset: w.end)).map((b) => b.top);
      return tops.isNotEmpty && tops.reduce(max) - tops.reduce(min) > fontSize / 2;
    });
    if (broken) add('FAIL', p, 'an Arabic word is split across lines, for lack of room', detail: 'the text is ${p.size.width.round()}px wide');
  }
}

/// Null means both ways.
Axis? _axisOf(RenderObject viewport) {
  try {
    return (viewport as dynamic).axis as Axis; // SingleChildScrollView's render object is private
  } on NoSuchMethodError {
    return null;
  }
}

String _plain(RenderParagraph p) => p.text.toPlainText(includeSemanticsLabels: false);

void _spans(InlineSpan span, TextStyle inherited, void Function(String, TextStyle) visit) {
  if (span is! TextSpan) return;
  final style = inherited.merge(span.style);
  if (span.text != null) visit(span.text!, style);
  for (final child in span.children ?? const <InlineSpan>[]) {
    _spans(child, style, visit);
  }
}

/// Missing letters are drawn as boxes of one width, by the test font and by fonts without Arabic.
/// ponytail: a fixed-width Arabic font looks the same and gets an ERROR; read the glyphs if anyone needs one.
bool _hasArabicFont(TextStyle style) {
  double width(String s) {
    final painter = TextPainter(
      text: TextSpan(text: s, style: style.copyWith(letterSpacing: 0)),
      textDirection: TextDirection.rtl,
    )..layout();
    final w = painter.width;
    painter.dispose();
    return w;
  }

  final alef = width('ا');
  return width('س') != alef || width('ب') != alef;
}

bool _isInside(RenderObject? r, RenderObject? ancestor) {
  while (r != null && r != ancestor) {
    r = r.parent;
  }
  return r != null;
}

String _name(RenderObject r) {
  final creator = r.debugCreator;
  return creator is DebugCreator ? '${creator.element.widget.runtimeType}' : '${r.runtimeType}';
}

/// The widget in the app's own code that made this, as `Text lib/home.dart:12:7`.
String _where(RenderObject r) {
  final creator = r.debugCreator;
  if (creator is! DebugCreator) return _name(r);
  final nodes = debugTransformDebugCreator([DiagnosticsDebugCreator(creator)]);
  final at = RegExp(r'(\w+):(file:///\S+?:\d+:\d+)').firstMatch(nodes.map((n) => n.toStringDeep()).join(' '));
  if (at == null) return _name(r);
  final here = Directory.current.uri.toString();
  return '${at[1]} ${Uri.decodeFull(at[2]!.replaceFirst(here, ''))}';
}
