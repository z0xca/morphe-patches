/* ============================================================================
   Omnivox — always-dark theme, colour engine.

   The vendor pages are server-rendered Intraflex + a React SPA. Between them
   they carry thousands of hardcoded light colours: <body bgcolor="#ffffff"
   text="#000000">, inline style="color:#000", #FFF table cells, light grey
   panels painted from CssGlobal.min.css / App.css. No selector list written by
   hand stays correct across modules, so the theme is applied by reading the
   computed style of every element and repainting only the colour channels.

   What it touches:
     background-color   light  -> dark surface, hue hint kept
     background-image   near-white gradients -> removed (colour only)
     color              very dark text -> pastel of the same hue; links -> blue
     border-color       light borders -> #2f343b
     bgcolor/text/link/vlink/alink attributes -> removed (legacy HTML)

   What it never touches: layout, box model, font, size, spacing, viewport,
   position, vendor chrome, photographs. Monochrome artwork is filtered, never
   repainted: sprite layers by dark.css, icons and inline SVG here.

   Timing: the first pass runs when the script is inserted (onPageFinished) and
   the document is revealed at the end of it. After that the SPA swaps views in
   place, so every mutation repaints only the mutated subtree, on the next
   animation frame — no rescan of the whole page for an ordinary mutation, no
   visible light frame.
   ========================================================================== */

(function () {
  'use strict';

  function reveal() {
    try {
      document.documentElement.style.removeProperty('visibility');
    } catch (e) {}
  }

  if (window.__omnivoxDark) {
    // second injection into the same document (re-fired onPageFinished)
    reveal();
    return;
  }
  window.__omnivoxDark = true;

  var PANEL = '#15171b'; // gradient panels are raised surfaces, not page background
  var LINK = '#8fb6ff';
  var BORDER = '#2f343b';

  // --- colour helpers ------------------------------------------------------

  function parse(c) {
    if (!c) return null;
    var hex = /^#([0-9a-f]{3,8})$/i.exec(c.trim());
    if (hex) {
      var s = hex[1];
      if (s.length === 3 || s.length === 4) {
        s = s.split('').map(function (ch) { return ch + ch; }).join('');
      }
      var r = parseInt(s.slice(0, 2), 16);
      var g = parseInt(s.slice(2, 4), 16);
      var b = parseInt(s.slice(4, 6), 16);
      var a = s.length >= 8 ? parseInt(s.slice(6, 8), 16) / 255 : 1;
      if (isNaN(r) || isNaN(g) || isNaN(b)) return null;
      return { r: r, g: g, b: b, a: a };
    }
    var m = /rgba?\(([^)]+)\)/.exec(c);
    if (!m) return null;
    var p = m[1].split(',').map(function (v) { return parseFloat(v); });
    if (p.length < 3 || isNaN(p[0])) return null;
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }

  function lin(v) {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }

  function lum(c) {
    return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  }

  function toHsl(c) {
    var r = c.r / 255, g = c.g / 255, b = c.b / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h = 0, s = 0, l = (max + min) / 2;
    var d = max - min;
    if (d) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: h, s: s, l: l };
  }

  function hsl(h, s, l, a) {
    h = ((h % 360) + 360) % 360;
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    var m = l - c / 2;
    var r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    r = Math.round((r + m) * 255);
    g = Math.round((g + m) * 255);
    b = Math.round((b + m) * 255);
    return a === undefined || a >= 1
      ? 'rgb(' + r + ',' + g + ',' + b + ')'
      : 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  // A light surface becomes a dark one; the darker the original, the higher
  // the step, so a page's own hierarchy survives (page < card < row).
  function darkSurface(c) {
    if (c.a < 0.95) return 'rgba(255,255,255,' + Math.min(0.08, 0.03 + c.a * 0.05).toFixed(3) + ')';
    var l = lum(c);
    var step = l >= 0.96 ? 0.035 : l >= 0.88 ? 0.07 : l >= 0.72 ? 0.10 : 0.13;
    var h = toHsl(c);
    return hsl(h.h, Math.min(h.s, 0.16), step);
  }

  // Dark text becomes light text. Only two kinds keep their hue:
  //   links            -> the theme's own link blue
  //   red/orange/green -> errors, warnings, success, schedule categories
  // Everything else, including the vendor's blue page titles (.Gen_TitrePageModule
  // #0169b0), goes neutral off-white: on a dark page a blue heading reads as a
  // link, which is exactly the confusion this rule removes.
  var TEXT = '#e6e8eb';

  function keepHue(h) {
    return h < 45 || h > 330 || (h > 80 && h < 170);
  }

  function lightText(c) {
    var h = toHsl(c);
    if (!keepHue(h.h) || h.s < 0.15) return TEXT;
    return hsl(h.h, Math.min(h.s, 0.55), 0.80);
  }

  // A gradient is a light surface when every visible colour stop is light.
  // The vendor writes them in every notation there is - #fff, rgb(255,255,255),
  // rgba(237, 241, 247, 0.5) - so the decision is made on the stops, not on a
  // string match.
  function gradientIsLight(image) {
    var tokens = image.match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}/g);
    if (!tokens || !tokens.length) return false;
    var light = 0, dark = 0;
    for (var i = 0; i < tokens.length; i++) {
      var c = parse(tokens[i]);
      if (!c || c.a < 0.2) continue; // a transparent stop does not lighten anything
      if (lum(c) > 0.5) light++;
      else dark++;
    }
    return light > 0 && dark === 0;
  }

  var SKIP_TAGS = {
    HTML: 1, HEAD: 1, SCRIPT: 1, STYLE: 1, LINK: 1, META: 1, TITLE: 1,
    IMG: 1, VIDEO: 1, CANVAS: 1, IFRAME: 1, OBJECT: 1, EMBED: 1,
    SVG: 1, PATH: 1, G: 1, RECT: 1, CIRCLE: 1, ELLIPSE: 1, LINE: 1, POLYGON: 1,
    POLYLINE: 1, USE: 1, TEXT: 1, DEFS: 1, LINEARGRADIENT: 1,
  };

  // --- monochrome artwork --------------------------------------------------
  // Icons and illustrations are painted dark (they were designed for a white
  // page) and would vanish on a dark canvas. Invert only the ones that are
  // actually monochrome: inline SVG whose fills are dark, and images whose own
  // pixels are dark and flat (sampled on a canvas, same-origin only).

  var INVERT = 'invert(1) hue-rotate(180deg) brightness(1.05)';

  // --- placeholder avatars -------------------------------------------------
  // A member without a profile photo gets the vendor's default tile: a bright
  // blue silhouette on a light blue square. Blue is an accent in this theme, so
  // a missing photo must not read as one. The tile carries no photograph, so it
  // is treated as artwork: desaturated and inverted into a dark grey tile with a
  // grey silhouette, the same value steps the theme uses for raised surfaces.
  // The tile keeps its box, so the vendor's float-and-margin row layout does not
  // move and rows with and without a photo stay aligned.
  var AVATAR_PLACEHOLDER = 'grayscale(1) invert(1) brightness(1.7)';

  // Images this script painted as a placeholder, so a node the vendor reuses can be
  // given back to the vendor when it stops being one (the photo overlay copies a row's
  // data-src onto its own image and is never rebuilt).
  var avatarPainted = typeof WeakSet === 'function' ? new WeakSet() : null;

  function isPlaceholderAvatar(img) {
    var fallback;
    try {
      fallback = img.getAttribute('data-default-image');
    } catch (e) {
      return false;
    }
    if (!fallback) return false;
    // The SPA points data-src at the fallback itself when the sender has no
    // photo, and at GetPhotoEtudiant when they do.
    var wanted = img.getAttribute('data-src');
    return !wanted || wanted === fallback;
  }

  function unpaintAvatar(img) {
    if (!avatarPainted || !avatarPainted.has(img)) return 0;
    avatarPainted.delete(img);
    if (img.style.getPropertyValue('filter') === AVATAR_PLACEHOLDER) {
      img.style.removeProperty('filter');
    }
    return 1;
  }

  function alreadyInverted(cs) {
    return /invert\(/.test(cs.filter || 'none');
  }

  function svgIsMonochromeDark(svg, view) {
    var shapes;
    try {
      shapes = svg.querySelectorAll('path,circle,rect,polygon,ellipse,line,polyline,use');
    } catch (e) {
      return false;
    }
    if (!shapes.length) return false;
    var dark = 0, light = 0;
    for (var i = 0; i < shapes.length && i < 200; i++) {
      var cs;
      try {
        cs = view.getComputedStyle(shapes[i]);
      } catch (e) {
        continue;
      }
      var paints = [cs.fill, cs.stroke];
      for (var p = 0; p < 2; p++) {
        var c = parse(paints[p]);
        if (!c || c.a < 0.1) continue;
        if (lum(c) < 0.45) dark++;
        else light++;
      }
    }
    return dark > 0 && dark >= light * 2;
  }

  function imgIsIcon(img) {
    var src = (img.currentSrc || img.src || '').toLowerCase();
    if (!src) return false;
    if (/\.svg(\?|$)/.test(src)) return true;
    return /(icone|icon|glyph|picto|symbole|sprite|fleche|chevron)/.test(src);
  }

  var imgStatsCache = {};
  var imgWatch = typeof WeakSet === 'function' ? new WeakSet() : null;

  function imgStats(img) {
    var src = img.currentSrc || img.src || '';
    if (!src) return null;
    if (src in imgStatsCache) return imgStatsCache[src];
    var out = null;
    try {
      var w = img.naturalWidth, h = img.naturalHeight;
      if (w > 0 && h > 0) {
        var c = document.createElement('canvas');
        c.width = Math.min(w, 48);
        c.height = Math.min(h, 48);
        var ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, c.width, c.height);
        var d = ctx.getImageData(0, 0, c.width, c.height).data;
        var lumSum = 0, satSum = 0, n = 0;
        for (var i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 40) continue; // transparent: not painted
          var r = d[i], g = d[i + 1], b = d[i + 2];
          lumSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
          var max = Math.max(r, g, b), min = Math.min(r, g, b);
          satSum += max ? (max - min) / max : 0;
          n++;
        }
        if (n > 4) out = { lum: lumSum / n / 255, sat: satSum / n };
      }
    } catch (e) {
      // tainted canvas or decode failure: leave the image alone
      out = null;
    }
    // Cache only a real sample: an image that is not decoded yet is retried by a
    // later pass instead of falling back to the name guess for good.
    if (out) imgStatsCache[src] = out;
    return out;
  }

  function imgShouldInvert(img) {
    var s = imgStats(img);
    if (s) return s.lum < 0.42 && s.sat < 0.25;
    // Not decoded yet, or the canvas refused the pixels. The name is the only signal left,
    // so it decides now; a load we have not seen yet re-runs the pass for this element.
    if (imgWatch && !imgWatch.has(img)) {
      imgWatch.add(img);
      try {
        img.addEventListener('load', function () { schedule(img); }, false);
      } catch (e) {}
    }
    return imgIsIcon(img);
  }

  // --- one element ---------------------------------------------------------

  function paintElement(el, view) {
    var tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (SKIP_TAGS[tag]) return 0;

    var cs;
    try {
      cs = view.getComputedStyle(el);
    } catch (e) {
      return 0;
    }
    if (!cs || cs.display === 'none') return 0;
    // mask layers are painted by background-color with the theme colour:
    // recolouring them would break the vendor's iconography
    if (cs.webkitMaskImage && cs.webkitMaskImage !== 'none') return 0;

    var changed = 0;
    var bg = parse(cs.backgroundColor);
    var bgImage = cs.backgroundImage || 'none';

    if (bg && bg.a > 0.05 && lum(bg) > 0.42) {
      el.style.setProperty('background-color', darkSurface(bg), 'important');
      changed = 1;
    }

    // a light gradient is a light surface; photos and sprites are not
    if (bgImage !== 'none' && /gradient/i.test(bgImage) && gradientIsLight(bgImage)) {
      el.style.setProperty('background-image', 'none', 'important');
      el.style.setProperty('background-color', PANEL, 'important');
      changed = 1;
    }

    var fg = parse(cs.color);
    if (fg && fg.a > 0.05 && lum(fg) < 0.30) {
      el.style.setProperty('color', tag === 'A' ? LINK : lightText(fg), 'important');
    }

    var sides = ['Top', 'Right', 'Bottom', 'Left'];
    for (var s = 0; s < 4; s++) {
      var w = cs['border' + sides[s] + 'Width'];
      if (!w || w === '0px') continue;
      var bc = parse(cs['border' + sides[s] + 'Color']);
      if (bc && bc.a > 0.05 && lum(bc) > 0.5) {
        el.style.setProperty('border-' + sides[s].toLowerCase() + '-color', BORDER, 'important');
      }
    }

    return changed;
  }

  function paintArtwork(el, view) {
    var tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (tag !== 'SVG' && tag !== 'IMG') return 0;
    var cs;
    try {
      cs = view.getComputedStyle(el);
    } catch (e) {
      return 0;
    }
    if (!cs) return 0;

    if (tag === 'IMG') {
      if (isPlaceholderAvatar(el)) {
        if (avatarPainted) avatarPainted.add(el);
        if (/grayscale\(/.test(cs.filter || 'none')) return 0;
        el.style.setProperty('filter', AVATAR_PLACEHOLDER, 'important');
        return 1;
      }
      if (unpaintAvatar(el)) return 1;
    }

    if (alreadyInverted(cs)) return 0;
    if (tag === 'SVG' ? svgIsMonochromeDark(el, view) : imgShouldInvert(el)) {
      el.style.setProperty('filter', INVERT, 'important');
      return 1;
    }
    return 0;
  }

  // A document inside <iframe>/<frame>: reachable only when same-site (these
  // pages set document.domain=omnivox.ca, so the -lea host's cvir tables are).
  // Painting the iframe element alone does nothing - its children live in
  // another document - so the frame document is painted and watched on its own.
  // A frame can navigate after we first see it: about:blank already has a body, so a
  // loaded-looking document is not proof. One load listener per frame element, once,
  // repaints whatever document the frame holds at that moment.
  var watchedFrames = typeof WeakSet === 'function' ? new WeakSet() : null;

  function watchFrame(el) {
    if (watchedFrames) {
      if (watchedFrames.has(el)) return;
      watchedFrames.add(el);
    }
    try {
      el.addEventListener('load', function () { schedule(el); }, false);
    } catch (e) {}
  }

  function paintFrameEl(el) {
    var d = null;
    try {
      d = el.contentDocument;
    } catch (e) {
      return 0; // cross-origin: not ours to repaint
    }
    watchFrame(el);
    if (!d || !d.documentElement) {
      return 0;
    }
    stripAttributes(d);
    var n = paintSubtree(d.documentElement);
    watchDoc(d);
    return n;
  }

  function paintSubtree(root) {
    if (!root) return 0;
    var doc = root.ownerDocument || root;
    var view = (doc.defaultView || window);
    var nodes;
    try {
      nodes = root.querySelectorAll ? root.querySelectorAll('*') : [];
    } catch (e) {
      return 0;
    }
    var n = 0;
    if (root.nodeType === 1) n += paintElement(root, view) + paintArtwork(root, view);
    var limit = Math.min(nodes.length, 8000);
    for (var i = 0; i < limit; i++) {
      n += paintElement(nodes[i], view) + paintArtwork(nodes[i], view);
    }
    // frames inside the painted range: the SPA creates them on route changes
    var tag = root.tagName ? root.tagName.toUpperCase() : '';
    if (tag === 'IFRAME' || tag === 'FRAME') n += paintFrameEl(root);
    var inner;
    try {
      inner = root.querySelectorAll ? root.querySelectorAll('iframe,frame') : [];
    } catch (e) {
      inner = [];
    }
    for (var f = 0; f < inner.length && f < 8; f++) n += paintFrameEl(inner[f]);
    return n;
  }

  function stripAttributes(doc) {
    var els;
    try {
      els = doc.querySelectorAll('[bgcolor],[text],[link],[vlink],[alink]');
    } catch (e) {
      return;
    }
    for (var i = 0; i < els.length; i++) {
      els[i].removeAttribute('bgcolor');
      els[i].removeAttribute('text');
      els[i].removeAttribute('link');
      els[i].removeAttribute('vlink');
      els[i].removeAttribute('alink');
    }
  }

  // Paint a window and every same-origin frame under it, once per document.
  var watchedDocs = typeof WeakSet === 'function' ? new WeakSet() : null;

  function paintDocTree(win, depth) {
    if (!win || depth > 4) return 0;
    var d;
    try {
      d = win.document;
    } catch (e) {
      return 0;
    }
    if (!d || !d.documentElement) return 0;
    var n = paintDocument(d);
    watchDoc(d);
    var frames = 0;
    try {
      frames = win.frames.length;
    } catch (e) {
      frames = 0;
    }
    for (var i = 0; i < frames; i++) {
      try {
        n += paintDocTree(win.frames[i], depth + 1);
      } catch (e) {
        /* cross-origin frame: skip */
      }
    }
    return n;
  }

  function paintDocument(doc) {
    if (!doc || !doc.documentElement) return 0;
    stripAttributes(doc);
    return paintSubtree(doc.documentElement);
  }

  // Every document gets its own observer: a change inside an iframe never
  // reaches the parent's observer.
  function watchDoc(doc) {
    if (!doc || !doc.documentElement) return;
    if (watchedDocs) {
      if (watchedDocs.has(doc)) return;
      watchedDocs.add(doc);
    }
    try {
      var mo = new MutationObserver(queueRecords);
      mo.observe(doc.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class', 'bgcolor', 'text', 'src', 'data-src'],
      });
    } catch (e) {
      /* older WebView: the settled pass still covers the first render */
    }
  }

  function queueRecords(records) {
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.type === 'attributes') {
        schedule(r.target);
      } else {
        for (var j = 0; j < r.addedNodes.length; j++) {
          if (r.addedNodes[j].nodeType === 1) schedule(r.addedNodes[j]);
        }
      }
    }
  }

  // --- scheduling ----------------------------------------------------------
  // The SPA re-renders in place, so a mutation costs one subtree pass on the
  // next animation frame: the new view is painted dark before it is shown.

  var queued = [];
  var raf = 0;

  function isCovered(el) {
    for (var i = 0; i < queued.length; i++) {
      if (queued[i] === el || (queued[i].contains && queued[i].contains(el))) return true;
    }
    return false;
  }

  function flush() {
    raf = 0;
    var roots = queued;
    queued = [];
    for (var i = 0; i < roots.length; i++) {
      var doc = roots[i].ownerDocument || document;
      if (roots[i].isConnected === false && doc.documentElement !== roots[i]) continue;
      paintSubtree(roots[i]);
    }
  }

  function schedule(root) {
    if (!root || root.nodeType !== 1) return;
    if (!isCovered(root)) queued.push(root);
    if (queued.length > 64) {          // pathological DOM churn: one full pass instead
      queued = [document.documentElement];
    }
    if (!raf) {
      raf = (window.requestAnimationFrame || function (f) { return setTimeout(f, 16); })(flush);
    }
  }

  // --- run -----------------------------------------------------------------

  // Registered before any painting below, so a throw cannot leave the document hidden.
  // Watchdog: reveal even if the pass never finishes.
  setTimeout(reveal, 1200);

  var t0 = (window.performance && performance.now) ? performance.now() : 0;
  paintDocTree(window, 0);
  reveal();
  try {
    if (window.console && console.log && t0) {
      console.log('OMNIVOX-DARK first paint ' + Math.round(performance.now() - t0) + 'ms');
    }
  } catch (e) {}

  // One settled pass for content that arrives after onPageFinished (fonts,
  // images, a second render of the SPA shell, an iframe that loaded late).
  setTimeout(function () {
    paintDocTree(window, 0);
  }, 1200);

  watchDoc(document);

  window.addEventListener('hashchange', function () {
    schedule(document.documentElement);
  }, false);
  window.addEventListener('load', function () {
    schedule(document.documentElement);
  }, false);

  // Read by the Java side to tell a pass that ran from one that threw before finishing.
  window.__omnivoxReady = true;
})();
