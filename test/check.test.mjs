import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = new URL('../rtl-check/check.mjs', import.meta.url);
const page = (body, css = '', attrs = 'lang="ar" dir="rtl"') =>
  `<!doctype html><html ${attrs}><meta charset="utf-8"><style>body{margin:0;font:18px/1.7 Tahoma,sans-serif}${css}</style><body>${body}` +
  '<p>هذه فقرة عربية عادية تكفي لمعرفة لغة الصفحة الرئيسية.</p>';

const english = (attrs) => `<!doctype html><html ${attrs}><meta charset="utf-8"><body><p>This is an ordinary English page with enough words to know its main language.</p>`;

// Edge cases. The main failing and passing page for each check is a file in pages/.
const inline = {
  'scroll-skiplink': page('<a id="skip" style="position:absolute;left:-9999px">تخط إلى المحتوى</a>'),
  'scroll-fixed': page('<div id="fixed"></div><div id="wide">نص</div>', '#fixed{position:fixed;top:0;right:0;width:1600px;height:5px}#wide{width:1600px}'),
  'scroll-longword': page('<p id="long">' + 'سسسسسسسسسس'.repeat(12) + '</p>', '#long{width:200px}'),
  'scroll-cards': page('<div class="card"></div><div class="card"></div>', '.card{width:1600px;height:20px}'),
  'scroll-bodydir': page('<div id="wide">نص</div><script>document.body.dir="rtl"</script>', '#wide{width:1600px}', 'lang="ar"'),
  'scroll-ltr': page('<div id="wide">Wide</div>', '#wide{width:1600px}', 'lang="ar" dir="ltr"'),
  'scroll-pseudo': page('', 'body::after{content:"";display:block;width:1600px;height:5px}'),
  'scroll-unknown': page('<div class="a"></div><hr><div class="b"></div>', '.a::before,.b::before{content:"";display:block;width:1600px;height:5px}'),
  'scroll-strip': page('<p class="x">نص</p><div id="strip"></div><p class="x">نص</p>', '.x::before{content:"•"}#strip{height:9px;position:relative}#strip::after{content:"";position:absolute;right:0;width:1600px;height:9px}'),
  'cut-skiplinks': page('<a class="one" href="#m"><div>تخط إلى المحتوى الرئيسي</div></a><a class="two" href="#m">تخط هذا القسم وتابع القراءة</a>',
    'a{position:absolute;overflow:hidden;width:22px;height:30px;white-space:nowrap}.one{clip-path:inset(100%)}.two{clip:rect(1px,1px,1px,1px)}'),
  'cut-clippath': page('<p id="round">هذا النص أطول من الصندوق الذي وضع فيه</p>', '#round{width:140px;white-space:nowrap;overflow:hidden;clip-path:inset(0% round 8px)}'),
  'scroll-100vw': page('<div id="full"></div><div style="height:2000px"></div>', '#full{width:100vw;height:9px}'),
  'scroll-blocked': page('<div style="width:1600px;height:9px"></div>', 'body{overflow-x:hidden}'),
  'cut-hiddenpage': page('<div id="off"><p>نص طويل يخرج من حافة الصفحة ولا يمكن الوصول إليه أبدا مهما حاول القارئ</p></div>', 'body{overflow-x:hidden}#off{width:1600px;white-space:nowrap}#off p{font-size:50px}'),
  'cut-unreachable': page('<div dir="rtl"><p id="lost">نص يخرج من الحافة اليسرى في صفحة اتجاهها من اليسار</p></div>', '#lost{width:1600px;font-size:60px;white-space:nowrap}', 'lang="ar"'),
  'cut-repeat': page('<p class="tag">نص أطول من الصندوق</p>'.repeat(5), '.tag{width:60px;white-space:nowrap;overflow:hidden}'),
  'spill-colors': page('<a id="black" class="pill">أرسل الطلب الآن من فضلك</a><br><a id="sand" class="pill">أرسل الطلب الآن من فضلك</a><br><a id="none" class="pill">أرسل الطلب الآن من فضلك</a>',
    '.pill{display:inline-block;width:80px;white-space:nowrap}#black{background:#000;color:#fff}#sand{background:#fd9}'),
  'cut-sections': page('<section id="news"><p>نص أطول من الصندوق</p></section><section id="about"><p>نص أطول من الصندوق</p></section>', 'p{width:60px;white-space:nowrap;overflow:hidden}body>p{width:auto;white-space:normal}'),
  'cut-tallfont': page('<h1>عنوان بخط عربي طويل القامة</h1><p class="box">نص داخل إطار ضيق الارتفاع</p>',
    '@font-face{font-family:tall;src:local("Tahoma");ascent-override:130%;descent-override:57%}h1,.box{font-family:tall;font-size:40px;line-height:1.2}h1{overflow:hidden}.box{border:1px solid #999}'),
  'cut-tallfont-real': page('<p id="lines">هذه فقرة من عدة أسطر داخل صندوق ارتفاعه ثابت ولا يتسع إلا لسطر واحد</p>',
    '@font-face{font-family:tall;src:local("Tahoma");ascent-override:130%;descent-override:57%}#lines{font:20px/1.2 tall;width:200px;height:24px;overflow:hidden}'),
  'lang-cssonly': page('', 'body{direction:rtl}', 'lang="ar"'),
  'cut-boxtrim': page('<div class="chip"><span id="trim">مباشر الآن</span></div>', '.chip{display:flex}#trim{overflow:hidden;font-size:16px;line-height:24px;text-box:trim-both cap alphabetic}'),
  'cut-boxtrim-real': page('<p id="trimmed">هذه فقرة من عدة أسطر داخل صندوق ارتفاعه ثابت ولا يتسع إلا لسطر واحد</p>', '#trimmed{overflow:hidden;width:200px;height:20px;text-box:trim-both cap alphabetic}'),
  'cut-carousel': page('<div class="track"><p>الشريحة الأولى هنا</p><p>الشريحة الثانية هنا</p><p>الشريحة الثالثة هنا</p></div>', '.track{display:flex;width:300px;overflow:hidden}.track p{flex:0 0 200px}'),
  'cut-links': page('<p id="mixed">نص <a href="#">فيه رابط</a> ثم <b>كلمة عريضة</b> ثم بقية</p>', '#mixed{width:120px;white-space:nowrap;overflow:hidden}'),
  'late': page('<div id="app"></div><script>setTimeout(()=>app.innerHTML="<div id=wide style=width:1600px>نص</div>",700)</script>'),
  'lang-persian': page('', '', 'lang="fa" dir="rtl"'),
  'lang-bodydir': page('<script>document.body.dir="rtl"</script>', '', 'lang="ar"'),
  'lang-container': page('<div lang="ar" dir="rtl"><h1>عنوان الصفحة</h1><p>المحتوى العربي كله داخل صندوق له لغة واتجاه صحيحان بينما عنصر الصفحة نفسه بالإنجليزية.</p></div>', 'body>p{display:none}', 'lang="en"'),
  'lang-none': page('', '', 'dir="rtl"'),
  'lang-invalid': page('', '', 'lang="arabic_page!" dir="rtl"'),
  'lang-english': english('lang="en"'),
  'lang-english-rtl': english('lang="ar" dir="rtl"'),
  'lang-short': '<!doctype html><html><body><p>مرحبا</p>',
  'lang-late': page('<script>setTimeout(()=>{document.documentElement.lang="ar";document.documentElement.dir="rtl"},300)</script>', '', 'lang="en"'),
  'empty': '<!doctype html><html lang="ar" dir="rtl"><body><canvas></canvas>',
};

let server, base, dir, all, single;
const run = (...args) =>
  new Promise((resolve) => execFile(process.execPath, [script.pathname.replace(/^\/(\w:)/, '$1'), ...args], (e, stdout, stderr) =>
    resolve({ code: e ? e.code : 0, stdout, stderr })));
const files = ['scroll-fail', 'scroll-pass', 'cut-fail', 'cut-pass', 'spacing-fail', 'spacing-pass', 'lang-fail', 'lang-pass'];
const lines = (name) => all.stdout.split('\n').filter((l) => l.split(' ')[1] === base + name);
const only = (name) => {
  const l = lines(name);
  assert.equal(l.length, 1, `${name}: expected one line, got:\n${l.join('\n')}`);
  return l[0].slice(l[0].indexOf(base + name) + (base + name).length + 1);
};
const passes = (name) => assert.match(lines(name).join('\n'), /^PASS [^\n]*$/, name);

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'rtl-check-'));
  server = createServer(async (req, res) => {
    const name = req.url.slice(1);
    if (name === 'stuck') return res.writeHead(404, { 'content-type': 'text/html' }).write('<p>x</p>'); // never finishes
    if (name === 'moved') return res.writeHead(302, { location: '/scroll-pass' }).end();
    if (name === 'elsewhere') return res.writeHead(302, { location: `http://localhost:${server.address().port}/scroll-pass` }).end();
    const html = inline[name] ?? (files.includes(name) ? await readFile(new URL(`pages/${name}.html`, import.meta.url)) : null);
    res.writeHead(html === null ? 404 : 200, { 'content-type': 'text/html; charset=utf-8' }).end(html ?? 'نص الخطأ');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;
  // Three runs at a time: more browsers than that slow each other down.
  const names = [...files, ...Object.keys(inline), 'missing', 'stuck', 'moved', 'elsewhere'];
  const slow = ['empty']; // waits for text until the time limit
  const check = (name, list) => run('--out', join(dir, name + '.png'), ...list.map((n) => base + n));
  const rest = names.filter((n) => !slow.includes(n));
  const runs = await Promise.all([
    check('odd', rest.filter((_, i) => i % 2)),
    check('even', rest.filter((_, i) => !(i % 2))),
    (async () => {
      const last = await check('slow', slow);
      single = { bad: await check('bad', ['scroll-fail']), good: await check('good', ['scroll-pass']), usage: await run(), down: await run('http://127.0.0.1:1/') };
      return last;
    })()]);
  assert.equal(runs.map((r) => r.stderr).join(''), '');
  all = { stdout: runs.map((r) => r.stdout).join('') };
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await rm(dir, { recursive: true });
});

test('sideways scroll: names the element and the pixels at both widths', () => {
  assert.equal(only('scroll-fail'), '390+1440 #wide | page scrolls sideways to the left (reached by p inside it) | 60px');
});
test('sideways scroll: contained table, fixed drawer and unreachable shape pass', () => passes('scroll-pass'));
test('sideways scroll: skip link parked at left:-9999px', () => assert.match(only('scroll-skiplink'), /^390\+1440 #skip \|.*left.* 9999px$/));
test('sideways scroll: long unbroken word inside a narrow box', () => assert.match(lines('scroll-longword')[0], /#long \| page scrolls sideways/));
test('sideways scroll: two equal causes are still confirmed', () => assert.match(lines('scroll-cards').join('\n'), /div\.card.*left/));
test('sideways scroll: a fixed element reaching as far is not blamed', () => {
  const found = lines('scroll-fixed').join('\n');
  assert.match(found, /#wide/);
  assert.doesNotMatch(found, /#fixed/);
});
test('sideways scroll: dir on body only', () => assert.match(lines('scroll-bodydir').join('\n'), /#wide .*left.* 1210px/));
test('sideways scroll: left-to-right page scrolls right', () => assert.match(lines('scroll-ltr').join('\n'), /#wide .*right.* 1210px/));
test('sideways scroll: names the element whose ::before or ::after is too wide', () => {
  assert.match(lines('scroll-pseudo').join('\n'), /body \| page scrolls sideways because of its ::before or ::after \| 1210px/);
  assert.match(lines('scroll-strip').join('\n'), /#strip \| page scrolls sideways because of its ::before or ::after/);
});
test('cut-off text: skip links clipped to nothing pass, rounded corners do not hide a cut', () => {
  passes('cut-skiplinks');
  assert.match(only('cut-clippath'), /#round \| text cut off/);
});
test('sideways scroll: fails even when no element can be named', () => assert.match(lines('scroll-unknown').join('\n'), /cause not found \| 1210px/));
test('sideways scroll: 100vw fails only where scrollbars take space', () => assert.match(only('scroll-100vw'), /^1440 #full .* 15px$/));
test('sideways scroll: overflow-x hidden is not a scrolling page', () => passes('scroll-blocked'));
test('cut-off text: each kind is found, named and measured', () => {
  const found = lines('cut-fail').map((l) => l.slice(l.indexOf('#'))).sort().join('\n');
  assert.match(found, /^#button \| text spills out of its box at the left \| 1\d\dpx$/m);
  assert.match(found, /^#card \| text spills out of its box at the bottom \| \d+px$/m);
  assert.match(found, /^#height \| text cut off at the bottom by its own box \| \d+px$/m);
  assert.match(found, /^#sideways \| text cut off at the left by its own box \| 1\d\dpx$/m);
  assert.match(found, /^#wrapper>p \| text cut off at the left by div \| \d+px$/m);
  assert.equal(lines('cut-fail').length, 5, found);
});
test('cut-off text: deliberate or reachable text passes', () => passes('cut-pass'));
test('cut-off text: page edge with overflow-x hidden', () => assert.match(lines('cut-hiddenpage').join('\n'), /390 #off>p \| text cut off at the left by the page edge/));
test('cut-off text: unreachable side of the page', () => assert.match(lines('cut-unreachable').join('\n'), /#lost \| text cut off at the left by the page edge/));
test('cut-off text: repeats become one line', () => assert.match(only('cut-repeat'), /\(5 places\)/));
test('spilling text: black and coloured link buttons are boxes, a plain link is not', () => {
  const found = lines('spill-colors').join('\n');
  assert.match(found, /#black \| text spills out of its box/);
  assert.match(found, /#sand \| text spills out of its box/);
  assert.doesNotMatch(found, /#none/);
});
test('cut-off text: the same tag in different sections stays separate', () => assert.equal(lines('cut-sections').length, 2));
test('cut-off text: a tall web font is not a cut, but its lost lines are', () => {
  passes('cut-tallfont');
  assert.match(only('cut-tallfont-real'), /#lines \| text cut off at the bottom/);
});
test('lang and dir: direction set only in CSS is a missing dir', () => assert.match(only('lang-cssonly'), /no dir attribute/));
test('a crash is an error, not a finding', async () => {
  const r = await run('--out', dir, base + 'scroll-pass');
  assert.equal(r.code, 2);
  assert.match(r.stdout, /^ERROR /m);
});
test('cut-off text: text-box-trim is not a cut, but lost lines are', () => {
  passes('cut-boxtrim');
  assert.match(only('cut-boxtrim-real'), /#trimmed \| text cut off at the bottom/);
});
test('cut-off text: a partly visible slide is a note to look at, not a failure', () => {
  const l = lines('cut-carousel');
  assert.match(l.join('\n'), /^PASS [^\n]*\nNOTE [^\n]* 390\+1440 [^\n]*item in a row is partly cut off at the left/);
  assert.equal(l.length, 2);
});
test('cut-off text: a line with links and bold words is one finding', () => assert.match(only('cut-links'), /#mixed \|/));
test('letter-spacing: reported once, where it is set', () => {
  const found = lines('spacing-fail').map((l) => l.slice(l.indexOf('1440 ') + 5)).join('\n');
  assert.equal(found, 'h1 | positive letter-spacing on Arabic text | 2px\n#menu | positive letter-spacing on Arabic text | 1px on 3 elements');
});
test('letter-spacing: Latin words, digits, negative and reset values pass', () => passes('spacing-pass'));

test('lang and dir: English lang and no dir on an Arabic page', () => {
  const found = lines('lang-fail').join('\n');
  assert.match(found, /html \| lang does not match a page mainly in Arabic script \| lang=en\n/);
  assert.match(found, /html \| wrong direction for a page mainly in Arabic script \| direction ltr$/);
  assert.equal(lines('lang-fail').length, 2);
});
test('lang and dir: Arabic with English words and a quote passes', () => assert.match(only('lang-pass'), /lang=ar-JO dir=rtl$/));
test('lang and dir: Persian, dir on body, and English without dir pass', () => ['lang-persian', 'lang-bodydir', 'lang-english'].forEach(passes));
test('lang and dir: right-to-left set on a container is fine, but html lang is still wrong', () =>
  assert.match(only('lang-container'), /^390\+1440 html \| lang does not match .*lang=en$/));
test('lang and dir: set by JavaScript after load', () => passes('lang-late'));
test('lang and dir: missing, invalid, and the wrong way round', () => {
  assert.match(only('lang-none'), /lang is missing/);
  assert.match(only('lang-invalid'), /not a valid language code/);
  assert.match(lines('lang-english-rtl').join('\n'), /lang=ar\n.*direction rtl$/);
});
test('lang and dir: too little text is reported as not checked', () => {
  const l = lines('lang-short');
  assert.match(l.join('\n'), /^PASS [^\n]*elements\)\nNOTE .*not checked: too little text$/);
});
test('content added by JavaScript after load is measured', () => assert.match(lines('late').join('\n'), /#wide/));

test('pages that did not load are errors, never passes', () => {
  assert.match(lines('missing').join('\n'), /^ERROR .* 390 HTTP 404\nERROR .* 1440 HTTP 404$/);
  assert.match(lines('stuck').join('\n'), /^ERROR .* 390 HTTP 404\nERROR .* 1440 HTTP 404$/);
  assert.match(lines('empty').join('\n'), /^ERROR .*no measurable text[^\n]*\nERROR/);
  assert.match(lines('elsewhere').join('\n'), /^ERROR .*redirected to another site/);
});
test('a redirect on the same site is reported', () => assert.match(lines('moved').join('\n'), /^PASS .*\nNOTE .*redirected to .*scroll-pass$/));
test('exit codes and combined image', async () => {
  const { bad, good, usage, down } = single;
  assert.deepEqual([bad.code, good.code, usage.code, down.code], [1, 0, 2, 2]);
  assert.match(down.stdout, /^ERROR/);
  assert.ok((await stat(join(dir, 'bad.png'))).size > 5000);
});
