#!/usr/bin/env node
// rtl-check, Copyright 2026 Aretastech (https://aretastech.com). SPDX-License-Identifier: Apache-2.0
// Measures right-to-left layout problems on rendered pages. Usage: node check.mjs [--out image.png] <url>...
import { chromium } from 'playwright';

const WIDTHS = [390, 1440];
const LOAD_MS = 30_000;
const SETTLE_MS = 8_000;
const CROP = 3000; // page pixels shown per view in the combined image

const argv = process.argv.slice(2);
let out = 'rtl-check.png';
const at = argv.indexOf('--out');
if (at >= 0) out = argv.splice(at, 2)[1];
if (!out || !argv.length || argv.some((u) => !/^(https?|file):\/\//.test(u))) {
  console.error('usage: node check.mjs [--out image.png] <http(s) or file URL>...');
  process.exit(2);
}

// Page-controlled strings (selectors, lang values, error text) are cleaned before they are printed.
const clean = (s, max = 120, keepEnd = false) => {
  const t = String(s).replace(/[^\x21-\x7e\u0600-\u06ff]+/g, ' ').trim();
  if (t.length <= max) return t;
  return keepEnd ? '...' + t.slice(3 - max) : t.slice(0, max - 3) + '...';
};

// Runs inside the page. Must stay self-contained: Playwright sends its source to the browser.
function measure() {
  const root = document.scrollingElement || document.documentElement;
  const css = (e) => getComputedStyle(e);
  const parentOf = (e) => e.assignedSlot || e.parentElement || e.getRootNode().host || null;

  const elements = [];
  (function walk(node) {
    for (const e of node.children) {
      if (e.ownerSVGElement) continue;
      elements.push(e);
      if (e.shadowRoot) walk(e.shadowRoot);
      walk(e);
    }
  })(document.body);
  elements.unshift(document.body);

  // The ancestor that positions e: overflow on ancestors in between does not clip it.
  const makesBlock = (s) =>
    s.transform !== 'none' || s.filter !== 'none' || s.perspective !== 'none' || /paint|layout|strict|content/.test(s.contain);
  function container(e) {
    const pos = css(e).position;
    let p = parentOf(e);
    if (pos === 'fixed') while (p && !makesBlock(css(p))) p = parentOf(p);
    if (pos === 'absolute') while (p && css(p).position === 'static' && !makesBlock(css(p))) p = parentOf(p);
    return p;
  }
  const isPage = (e) => e === document.body || e === document.documentElement;
  const isFixed = (e) => {
    for (let p = e; p && !isPage(p); p = container(p)) if (css(p).position === 'fixed' && !container(p)) return true;
    return false;
  };

  const part = (e) => {
    const classes = [...e.classList].filter((c) => /^[a-z][\w-]*$/i.test(c)).slice(0, 2);
    return e.localName + classes.map((c) => '.' + c).join('');
  };
  function selector(e) {
    if (e.id && e.getRootNode().querySelectorAll('#' + CSS.escape(e.id)).length === 1) return '#' + CSS.escape(e.id);
    let path = '';
    for (let p = e, depth = 0; p && depth < 5; p = p.parentElement, depth++) {
      const same = p.parentElement ? [...p.parentElement.children].filter((c) => part(c) === part(p)) : [p];
      const nth = same.length > 1 ? `:nth-child(${[...p.parentElement.children].indexOf(p) + 1})` : '';
      path = (p.id ? '#' + CSS.escape(p.id) : part(p) + nth) + (path && '>' + path);
      if (p.id || e.getRootNode().querySelectorAll(path).length === 1) break;
    }
    return path;
  }

  // Repeats of one component share a kind: the same nearest elements under the same id. Digits in ids are ignored (post-1, post-2).
  const kind = (e) => {
    let path = '';
    for (let p = e, depth = 0; p && !p.id && depth < 3; p = parentOf(p), depth++) path += '>' + part(p);
    return path + '#' + (e.closest('[id]')?.id ?? '').replace(/\d+/g, '');
  };

  const findings = [];
  const add = (check, e, problem, px, value = `${Math.round(px)}px`) => {
    const r = e && e.getBoundingClientRect();
    findings.push({
      check, problem, value, px,
      selector: e ? selector(e) : '-',
      group: check + problem + (e ? kind(e) : ''),
      rect: r && [r.left + scrollX, r.top + scrollY, r.width, r.height],
    });
  };

  const textRects = (nodes) => {
    const rects = [];
    for (const n of nodes) {
      const range = document.createRange();
      range.selectNodeContents(n);
      // Tall fonts report a box higher than their line. The line is what takes up space, so trim to it.
      const line = parseFloat(css(n.parentElement).lineHeight);
      for (const { left, right, top, bottom, width, height } of range.getClientRects()) {
        const trim = height > line ? (height - line) / 2 : 0;
        if (width > 0 && height > 0) rects.push({ left, right, top: top + trim, bottom: bottom - trim });
      }
    }
    return rects;
  };
  const ownText = (e) => [...e.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());

  // --- 1. Sideways scroll ---
  // The root element's overflow applies to the viewport; if it is visible, the body's does.
  const htmlX = css(document.documentElement).overflowX;
  const pageX = htmlX !== 'visible' ? htmlX : css(document.body).overflowX;
  const canScroll = !/hidden|clip/.test(pageX);
  const excess = () => root.scrollWidth - root.clientWidth;
  const over = excess();
  scrollTo({ left: -1e6, top: 0, behavior: 'instant' });
  const leftward = scrollX < 0;
  scrollTo({ left: 0, top: 0, behavior: 'instant' });

  if (canScroll && over > 1) {
    const reachOf = (r) => (leftward ? -r.left : r.right - root.clientWidth);
    const contained = (e) => {
      for (let p = container(e); p && !isPage(p); p = container(p)) if (css(p).overflowX !== 'visible') return true;
      return isFixed(e);
    };
    const past = [];
    for (const e of elements) {
      const rects = [e.getBoundingClientRect()];
      if (isPage(e) || css(e).overflowX === 'visible') rects.push(...textRects(ownText(e)));
      const reach = Math.max(...rects.map(reachOf));
      if (reach > 1 && !contained(e)) past.push({ e, reach });
    }
    past.sort((a, b) => b.reach - a.reach); // stable: outer elements stay before inner ones

    // Confirm by hiding: the page must get narrower without the named element.
    let cause = null;
    for (let i = 0, tries = 0; i < past.length && tries < 10 && !cause; tries++) {
      const tied = past.slice(i).filter((p) => past[i].reach - p.reach < 1);
      const saved = tied.map(({ e }) => [e, e.getAttribute('style')]);
      for (const { e } of tied) e.style.setProperty('display', 'none', 'important');
      if (excess() < over) cause = tied;
      for (const [e, style] of saved) style === null ? e.removeAttribute('style') : e.setAttribute('style', style);
      i += tied.length;
    }
    if (cause) {
      const outer = cause[0].e;
      const inner = cause.filter(({ e }) => outer.contains(e)).pop().e;
      const inside = inner === outer ? '' : ` (reached by ${part(inner)} inside it)`;
      add('scroll', outer, `page scrolls sideways to the ${leftward ? 'left' : 'right'}${inside}`, over);
    } else {
      // ::before and ::after have no position to read, so find one by hiding half of them at a time.
      let drawn = elements.filter((e) => ['::before', '::after'].some((x) => !/^(none|normal)$/.test(getComputedStyle(e, x).content)));
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('[data-rtl-check]::before,[data-rtl-check]::after{display:none!important}');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      const matters = (list) => {
        for (const e of list) e.setAttribute('data-rtl-check', '');
        const narrower = excess() < over;
        for (const e of list) e.removeAttribute('data-rtl-check');
        return narrower;
      };
      if (!matters(drawn)) drawn = [];
      while (drawn.length > 1) {
        const half = drawn.slice(0, drawn.length / 2);
        drawn = matters(half) ? half : drawn.slice(half.length);
      }
      const found = drawn.length && matters(drawn);
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== sheet);
      if (found) add('scroll', drawn[0], 'page scrolls sideways because of its ::before or ::after', over);
      else add('scroll', null, 'page scrolls sideways, cause not found', over);
    }
  }

  // --- 2. Cut-off text ---
  const noText = /^(script|style|noscript|textarea|title|option|template)$/;
  // Clipped to nothing: the usual way to keep text for screen readers and keyboard users only.
  const clippedAway = (e) => {
    for (let p = e; p; p = parentOf(p)) {
      const { clip, clipPath } = css(p);
      if (parseFloat(clipPath.match(/^inset\(([\d.]+)%/)?.[1]) >= 50) return true;
      const [top, right, bottom, left] = (clip.match(/^rect\((.*)\)$/)?.[1] || '').split(/[, ]+/).map(parseFloat);
      if (right - left <= 1 || bottom - top <= 1) return true;
    }
    return false;
  };
  const texts = elements.filter((e) => !noText.test(e.localName) && ownText(e).length &&
    e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !clippedAway(e));
  // Measure whole blocks, so a line broken up by links or bold words is judged as one piece.
  const blocks = new Map();
  for (const e of texts) {
    let b = e;
    while (!isPage(b) && /^(inline|contents)$/.test(css(b).display)) b = parentOf(b);
    blocks.set(b, [...(blocks.get(b) || []), ...ownText(e)]);
  }
  const clear = (color) => /^rgba\(.*, 0\)$|\/ 0\)$/.test(color);
  function isBox(e) {
    const s = css(e);
    if (e.localName === 'button' || s.backgroundImage !== 'none') return true;
    if (parseFloat(s.borderLeftWidth) && parseFloat(s.borderRightWidth)) return true;
    if (clear(s.backgroundColor)) return false;
    let p = parentOf(e);
    while (p && clear(css(p).backgroundColor)) p = parentOf(p);
    return s.backgroundColor !== (p ? css(p).backgroundColor : 'rgb(255, 255, 255)');
  }

  // An item in a row of similar items, itself reaching past the edge: a carousel's next slide, or a row that does not fit.
  function rowItem(e, clip) {
    for (let p = e; p && p !== clip && !isPage(p); p = parentOf(p)) {
      const r = p.getBoundingClientRect(), edge = clip.getBoundingClientRect();
      if (r.left >= edge.left - 1 && r.right <= edge.right + 1) continue;
      const row = [...(p.parentElement?.children || [])].filter((c) => c !== p && c.localName === p.localName &&
        Math.abs(c.getBoundingClientRect().top - r.top) < 2 && Math.abs(c.getBoundingClientRect().left - r.left) > 8);
      if (row.length) return true;
    }
    return false;
  }

  for (const [b, nodes] of blocks) {
    const rects = textRects(nodes);
    if (!rects.length) continue;
    const full = {
      left: Math.min(...rects.map((r) => r.left)), right: Math.max(...rects.map((r) => r.right)),
      top: Math.min(...rects.map((r) => r.top)), bottom: Math.max(...rects.map((r) => r.bottom)),
    };
    const seen = { ...full };
    const by = {};
    const limit = (side, edge, who) => {
      if (/left|top/.test(side) ? edge > seen[side] : edge < seen[side]) [seen[side], by[side]] = [edge, who];
    };
    let boxTrim = 0; // text-box-trim shrinks the box to the letters, so the line may overhang it without being cut
    let freeX = false, freeY = false; // once text can be scrolled to, or is shortened on purpose, stop judging that axis
    for (let p = b; p && !isPage(p); p = container(p)) {
      const s = css(p);
      const r = p.getBoundingClientRect();
      const scale = p.offsetWidth ? r.width / p.offsetWidth : 1;
      const clamped = s.webkitLineClamp !== 'none';
      if ((s.textBoxTrim || 'none') !== 'none') boxTrim = Math.max(...rects.map((r) => r.bottom - r.top)) / 2;
      if (clamped || (p === b && s.textOverflow === 'ellipsis') || /auto|scroll/.test(s.overflowX)) freeX = true;
      if (clamped || /auto|scroll/.test(s.overflowY)) freeY = true;
      if (!freeX && /hidden|clip/.test(s.overflowX)) {
        limit('left', r.left + p.clientLeft * scale, p);
        limit('right', r.left + (p.clientLeft + p.clientWidth) * scale, p);
      }
      if (!freeY && /hidden|clip/.test(s.overflowY)) {
        limit('top', r.top + p.clientTop * scale, p);
        limit('bottom', r.top + (p.clientTop + p.clientHeight) * scale, p);
      }
    }
    if (!freeX) {
      const extra = canScroll && !isFixed(b) ? over : 0;
      limit('left', leftward ? -extra : 0, null);
      limit('right', root.clientWidth + (leftward ? 0 : extra), null);
    }

    const size = parseFloat(css(b).fontSize);
    const hidden = (side) => Math.abs(seen[side] - full[side]);
    // Fully hidden text (closed menus, other slides, screen-reader text) is deliberate.
    const gone = (a, z) => seen[z] - seen[a] < Math.min(8, full[z] - full[a]);
    if (gone('left', 'right') || gone('top', 'bottom')) continue;
    const worst = (sides, tolerance) => sides.filter((x) => hidden(x) > tolerance).sort((x, y) => hidden(y) - hidden(x))[0];
    // Tall Arabic letters overhang tight line heights by a few pixels, hence the vertical tolerance.
    const side = worst(['left', 'right'], 2) || worst(['top', 'bottom'], Math.max(size / 4, boxTrim));
    if (side) {
      const who = by[side] === b ? 'its own box' : by[side] ? part(by[side]) : 'the page edge';
      const row = /left|right/.test(side) && by[side] && by[side] !== b && rowItem(b, by[side]);
      add(row ? 'maybe' : 'cut', b, row ? `item in a row is partly cut off at the ${side} by ${who}` : `text cut off at the ${side} by ${who}`, hidden(side));
      continue;
    }

    for (let p = b, depth = 0; p && !isPage(p) && depth < 3; p = container(p), depth++) {
      const s = css(p);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.display === 'inline') break;
      if (isBox(p)) {
        const r = p.getBoundingClientRect();
        const spill = { left: r.left - full.left, right: full.right - r.right, top: r.top - full.top, bottom: full.bottom - r.bottom };
        const [out, px] = Object.entries(spill).filter(([k, v]) => v > (/left|right/.test(k) ? 2 : size / 4)).sort((x, y) => y[1] - x[1])[0] || [];
        if (out) add('spill', b, `text spills out of ${p === b ? 'its box' : part(p)} at the ${out}`, px);
        break;
      }
      if (/absolute|fixed/.test(s.position)) break; // badges and popups may sit outside a box on purpose
    }
  }

  // --- 3. Letter-spacing on Arabic ---
  const arabic = /[\p{Script=Arabic}&&\p{L}]/gv;
  const letters = (nodes, pattern) => nodes.reduce((n, t) => n + (t.data.match(pattern) || []).length, 0);
  const spacing = (e) => parseFloat(css(e).letterSpacing) || 0;
  const arabicTexts = texts.filter((e) => letters(ownText(e), arabic));
  const spaced = new Map(); // where the value starts -> how many Arabic elements inherit it
  for (const e of arabicTexts) {
    const value = spacing(e);
    if (value <= 0) continue;
    let from = e;
    for (let p = parentOf(e); p && spacing(p) === value; p = parentOf(p)) from = p;
    spaced.set(from, (spaced.get(from) || 0) + 1);
  }
  for (const [from, n] of spaced) {
    const value = `${+spacing(from).toFixed(2)}px${n > 1 ? ` on ${n} elements` : ''}`;
    add('spacing', from, 'positive letter-spacing on Arabic text', spacing(from), value);
  }

  // --- 4. lang and dir ---
  // Compares scripts, not languages: Persian and Urdu are as valid as Arabic on an Arabic-script page.
  const all = texts.flatMap(ownText);
  const total = letters(all, /\p{L}/gu);
  const share = (pattern) => letters(all, pattern) / total;
  const main = total < 20 ? null : share(arabic) >= 0.6 ? 'Arabic' : share(/\p{Script=Latin}/gu) >= 0.6 ? 'Latin' : null;
  const lang = (document.documentElement.getAttribute('lang') || '').trim();
  // Judge the text itself: a page may set dir on a container and leave <html> alone.
  const mainPattern = main === 'Arabic' ? arabic : /\p{Script=Latin}/gu;
  const count = (test) => texts.filter(test).reduce((n, e) => n + letters(ownText(e), mainPattern), 0);
  const dir = count((e) => css(e).direction === 'rtl') * 2 > count(() => true) ? 'rtl' : 'ltr';
  if (main) {
    let script = '';
    try { script = new Intl.Locale(lang).maximize().script; } catch {}
    const page = (problem, value) =>
      findings.push({ check: 'lang', selector: 'html', problem, value, px: 0, group: problem });
    if (!lang) page(`lang is missing on a page mainly in ${main} script`, 'no lang');
    else if (!script) page('lang is not a valid language code', `lang=${lang}`);
    else if ((script === 'Arab') !== (main === 'Arabic')) page(`lang does not match a page mainly in ${main} script`, `lang=${lang}`);
    if ((dir === 'rtl') !== (main === 'Arabic')) page(`wrong direction for a page mainly in ${main} script`, `direction ${dir}`);
    else if (dir === 'rtl' && !count((e) => e.closest('[dir]'))) page('no dir attribute, right-to-left is set only in CSS', 'no dir');
  }

  return {
    findings, leftExtra: leftward ? over : 0, blocks: blocks.size, arabic: arabicTexts.length, lang, dir,
    langSkipped: main ? null : total < 20 ? 'too little text' : 'no single main script',
  };
}

async function settle(page) {
  // Wait until the visible text stops changing, so pages rendered by JavaScript are measured after they render.
  await page.evaluate(async (limit) => {
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const end = Date.now() + limit;
    await Promise.race([document.fonts.ready, pause(limit)]);
    const jump = (top) => scrollTo({ top, behavior: 'instant' });
    for (let y = 0; y < document.documentElement.scrollHeight && Date.now() < end; y += innerHeight) {
      jump(y);
      await pause(60);
    }
    jump(0);
    let last = null;
    for (let same = 0; same < 3 && Date.now() < end; ) {
      await pause(200);
      const now = document.body.innerText.trim().length;
      same = now > 0 && now === last ? same + 1 : 0;
      last = now;
    }
  }, SETTLE_MS);
}

const host = (u) => new URL(u).host.replace(/^www\./, '');

async function view(browser, url, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    // The status comes first: an error page that never finishes loading is an HTTP error, not a timeout.
    const response = await page.goto(url, { waitUntil: 'commit', timeout: LOAD_MS });
    if (response && response.status() >= 400) throw new Error(`HTTP ${response.status()}`);
    if (host(page.url()) !== host(url)) throw new Error(`redirected to another site: ${host(page.url())}`);
    await page.waitForLoadState('load', { timeout: LOAD_MS });
    await settle(page);
    if (!(await page.evaluate(() => document.body.innerText.trim().length))) throw new Error('no measurable text on the page');
    const result = await page.evaluate(measure);
    const shot = await page.screenshot({ fullPage: true, timeout: LOAD_MS });
    return { url, width, final: page.url(), shot, ...result };
  } catch (e) {
    return { url, width, error: clean(e.message.split('\n')[0], 160) };
  } finally {
    await context.close();
  }
}

// One line per distinct problem: repeats of the same component are counted, not listed.
function grouped(findings) {
  const groups = new Map();
  for (const f of findings) {
    const g = groups.get(f.group);
    if (!g) groups.set(f.group, { ...f, count: 1 });
    else {
      g.count++;
      if (f.px > g.px) Object.assign(g, { px: f.px, value: f.value, selector: f.selector });
    }
  }
  return [...groups.values()];
}

async function combine(browser, views) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const tiles = views.map((v) => {
    const png = v.shot;
    const w = png.readUInt32BE(16), h = png.readUInt32BE(20); // PNG header
    const zoom = v.width < 800 ? 0.75 : 0.5;
    // Show at most half a screen of overflow: an element parked at -9999px would stretch the image.
    const shownW = Math.min(w, v.width * 1.5);
    const skip = v.leftExtra ? w - shownW : 0;
    const boxes = v.findings.filter((f) => f.rect).map(({ check, rect: [x, y, bw, bh] }) =>
      `<i style="${check === 'maybe' ? 'border-color:orange;' : ''}left:${(x + v.leftExtra - skip) * zoom - 3}px;top:${y * zoom - 3}px;width:${bw * zoom}px;height:${bh * zoom}px"></i>`);
    const label = `${v.width} ${clean(v.url, 1e4).slice(-60)}${h > CROP ? ` (cropped, page is ${h}px tall)` : ''}`;
    return `<figure><figcaption>${label.replace(/[&<]/g, (c) => (c === '&' ? '&amp;' : '&lt;'))}</figcaption>
      <div style="width:${shownW * zoom}px;height:${Math.min(h, CROP) * zoom}px"><img width="${w * zoom}" style="margin-left:${-skip * zoom}px" src="data:image/png;base64,${png.toString('base64')}">${boxes.join('')}</div></figure>`;
  });
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:12px;display:flex;gap:12px;align-items:flex-start;width:max-content;background:#ddd;font:13px sans-serif}
    figure{margin:0}figcaption{max-width:290px;margin-bottom:4px;overflow-wrap:anywhere}div{position:relative;overflow:hidden;background:#fff}
    img{display:block;max-width:none}i{position:absolute;border:3px solid red}</style>${tiles.join('')}`);
  await page.locator('body').screenshot({ path: out });
}

// Scrollbars take up space on desktop but not on phones, so only the wide view shows them.
const [narrow, wide] = await Promise.all([chromium.launch(), chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] })]).catch((e) => {
  console.log(`ERROR the browser did not start: ${clean(e.message.split('\n')[0], 160)}`);
  process.exit(2);
});
let failed = false, errored = false;
const shown = [];
try {
  for (let i = 0; i < argv.length; i += 4) {
    const batch = await Promise.all(argv.slice(i, i + 4).map((url) =>
      Promise.all(WIDTHS.map((w) => view(w < 800 ? narrow : wide, url, w)))));
    for (const views of batch) {
      const url = clean(views[0].url, 200);
      const lines = new Map(), notes = new Map();
      for (const v of views) {
        if (v.error) {
          errored = true;
          console.log(`ERROR ${url} ${v.width} ${v.error}`);
          continue;
        }
        shown.push(v);
        for (const f of grouped(v.findings)) {
          const text = `${clean(f.selector, 120, true)} | ${clean(f.problem)}${f.count > 1 ? ` (${f.count} places)` : ''} | ${clean(f.value, 40)}`;
          const to = f.check === 'maybe' ? notes : lines;
          to.set(text, new Set([...(to.get(text) || []), v.width]));
        }
      }
      for (const [text, widths] of lines) console.log(`FAIL ${url} ${[...widths].join('+')} ${text}`);
      if (lines.size) failed = true;
      else if (views.every((v) => !v.error)) {
        const v = views[0];
        console.log(`PASS ${url} ${WIDTHS.join('+')} no sideways scroll; no cut-off text (${v.blocks} text blocks); ` +
          (v.arabic ? `no letter-spacing on Arabic (${v.arabic} elements)` : 'no Arabic text to check for letter-spacing') +
          (v.langSkipped ? '' : `; lang=${clean(v.lang, 20)} dir=${v.dir}`));
      }
      for (const [text, widths] of notes) console.log(`NOTE ${url} ${[...widths].join('+')} ${text} | fine if this is a carousel; look at the image`);
      const unsure = views.find((v) => v.langSkipped);
      if (unsure) console.log(`NOTE ${url} lang and dir not checked: ${unsure.langSkipped}`);
      const moved = views.find((v) => v.final && v.final.split('#')[0] !== v.url.split('#')[0]);
      if (moved) console.log(`NOTE ${url} was redirected to ${clean(moved.final, 200)}`);
    }
  }
  if (shown.length) {
    await combine(narrow, shown);
    console.log(`IMAGE ${out}`);
  }
} catch (e) {
  errored = true;
  console.log(`ERROR the run did not finish: ${clean(e.message.split('\n')[0], 160)}`);
} finally {
  await Promise.all([narrow.close(), wide.close()]);
}
process.exitCode = errored ? 2 : failed ? 1 : 0;
