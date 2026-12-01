/* ===== 대전 유성구 맛집·술집 지도 — app ===== */
(function () {
  'use strict';

  var DATA = JSON.parse(document.getElementById('venue-data').textContent);
  var HOODS = DATA.hoods;
  var VENUES = DATA.venues;
  var BUCKETS = DATA.buckets;
  var CHECKED_AT = DATA.checkedAt;
  var CANVAS = DATA.canvas || { w: 1000, h: 1480 };
  var NS = 'http://www.w3.org/2000/svg';
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var mapEl = document.getElementById('map');
  var pinsLayer = document.getElementById('pins');
  var stripEl = document.getElementById('strip');
  var hintEl = document.getElementById('hint');
  var hdrSub = document.getElementById('hdrSub');
  var backdrop = document.getElementById('backdrop');
  var sheet = document.getElementById('sheet');
  var sheetScroll = document.getElementById('sheetScroll');
  var toastEl = document.getElementById('toast');
  var sidebarList = document.getElementById('sidebarList');
  var sidebarEmpty = document.getElementById('sidebarEmpty');
  var backBtn = document.getElementById('backBtn');

  var state = { hood: null, type: 'all', bucket: null, count: VENUES.length };
  var view = { x: 0, y: 0, w: 1000, h: 1400 };
  var animId = 0;
  var lastFocus = null;
  var byId = {};
  VENUES.forEach(function (v) { byId[v.id] = v; });
  var hoodById = {};
  HOODS.forEach(function (h) { hoodById[h.id] = h; });

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
  function svgEl(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    if (attrs) { for (var k in attrs) { if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]); } }
    return e;
  }
  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1700);
  }

  /* ---------- pins ---------- */
  var BOWL = 'M-5.6 -1.5 a5.6 5.6 0 0 0 11.2 0 z';
  var MUG = 'M-4.9 -3.4 h6.7 a1.2 1.2 0 0 1 1.2 1.2 v5.5 a1.2 1.2 0 0 1 -1.2 1.2 h-6.7 a1.2 1.2 0 0 1 -1.2 -1.2 v-5.5 a1.2 1.2 0 0 1 1.2 -1.2 z ' +
            'M3.4 -2.1 a2.6 2.6 0 0 1 0 5.1 v-1.35 a1.25 1.25 0 0 0 0 -2.4 z';
  var pinEls = {};

  VENUES.forEach(function (v) {
    var g = svgEl('g', {
      'class': 'pin', 'data-id': v.id, role: 'button', tabindex: '0',
      'aria-label': v.name + ', ' + v.type + ', ' + v.hood
    });
    g.setAttribute('transform', 'translate(' + v.x + ' ' + v.y + ')');
    g.appendChild(svgEl('ellipse', { 'class': 'pin-shade', cx: 0, cy: 4.5, rx: 10, ry: 4 }));
    g.appendChild(svgEl('circle', { 'class': 'pin-dot', r: 11.5, fill: v.color }));
    g.appendChild(svgEl('path', { 'class': 'pin-glyph', d: v.type === '맛집' ? BOWL : MUG }));
    var label = svgEl('text', { 'class': 'pin-label', x: 0, y: 36 });
    label.textContent = v.pin || v.short;
    g.appendChild(label);
    v._label = label;
    pinsLayer.appendChild(g);
    pinEls[v.id] = g;
  });

  pinsLayer.addEventListener('click', function (e) {
    var g = e.target.closest ? e.target.closest('.pin') : null;
    if (!g) return;
    tapVenue(g.getAttribute('data-id'));
  });
  pinsLayer.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var g = e.target.closest ? e.target.closest('.pin') : null;
    if (!g) return;
    e.preventDefault();
    tapVenue(g.getAttribute('data-id'));
  });

  /* ---------- hood interactions ---------- */
  var hoodEls = {};
  Array.prototype.forEach.call(document.querySelectorAll('.hood'), function (g) {
    var id = g.getAttribute('data-hood');
    hoodEls[id] = g;
    g.addEventListener('click', function () { zoomTo(id); });
    g.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); zoomTo(id); }
    });
  });

  /* ---------- view / zoom ---------- */
  function mapSize() {
    var r = mapEl.getBoundingClientRect();
    return { w: Math.max(1, r.width), h: Math.max(1, r.height) };
  }
  function overviewRect() {
    return { x: 0, y: 0, w: CANVAS.w, h: CANVAS.h };
  }
  function hoodRect(h) {
    var s = mapSize();
    var ar = s.w / Math.max(1, s.h);
    var padX = 1.02, padY = 1.12;
    var w = h.rx * 2 * padX;
    var hh = h.ry * 2 * padY;
    if (ar > w / hh) { w = hh * ar; } else { hh = w / ar; }
    return { x: h.cx - w / 2, y: h.cy - hh * 0.43, w: w, h: hh };
  }
  function applyView(r) { mapEl.setAttribute('viewBox', r.x + ' ' + r.y + ' ' + r.w + ' ' + r.h); }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  function unitScale(r) {
    var m = mapSize();
    return Math.min(m.w / r.w, m.h / r.h);
  }
  var curPinR = 6;
  function applyPinScale(r, rPx) {
    var k = rPx / (11.5 * unitScale(r));
    var t = ' scale(' + k.toFixed(3) + ')';
    for (var i = 0; i < VENUES.length; i++) {
      var v = VENUES[i];
      pinEls[v.id].setAttribute('transform', 'translate(' + v.x + ' ' + v.y + ')' + t);
    }
  }
  function targetPinR(r) { return r.w < CANVAS.w * 0.92 ? 9.2 : 5.4; }

  function animateView(to, ms, done) {
    if (animId) cancelAnimationFrame(animId);
    var from = { x: view.x, y: view.y, w: view.w, h: view.h };
    var r0 = curPinR, r1 = targetPinR(to);
    if (reduced) {
      view = { x: to.x, y: to.y, w: to.w, h: to.h };
      applyView(view);
      curPinR = r1; applyPinScale(view, r1);
      if (done) done();
      return;
    }
    var t0 = 0;
    function step(t) {
      if (!t0) t0 = t;
      var p = Math.min(1, (t - t0) / ms);
      var e = easeOut(p);
      view = {
        x: from.x + (to.x - from.x) * e,
        y: from.y + (to.y - from.y) * e,
        w: from.w + (to.w - from.w) * e,
        h: from.h + (to.h - from.h) * e
      };
      applyView(view);
      curPinR = r0 + (r1 - r0) * e;
      applyPinScale(view, curPinR);
      if (p < 1) { animId = requestAnimationFrame(step); }
      else { animId = 0; if (done) done(); }
    }
    animId = requestAnimationFrame(step);
  }

  function labelWidth(txt) { return txt.length * 20.5 + 10; }
  function rectOverlap(a, b) {
    var ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    var oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return (ox > 0 && oy > 0) ? ox * oy : 0;
  }

  function layoutLabels(rect) {
    var hood = state.hood ? hoodById[state.hood] : null;
    if (!hood) return;
    var m = mapSize();
    var s = unitScale(rect);
    var k = targetPinR(rect) / (11.5 * s);
    var f = k * s;                       // screen px per pin-local unit
    var items = VENUES.filter(function (v) { return v.hoodId === state.hood; }).map(function (v) {
      return {
        v: v,
        sx: (v.x - rect.x) * s,
        sy: (v.y - rect.y) * s,
        w: labelWidth(v.pin || v.short) * f
      };
    });
    // even pins put the name under the dot, odd pins above: neighbours stop stacking
    var BELOW = [30, -26, 60, -56, 90, -86, 0];
    var ABOVE = [-26, 30, -56, 60, -86, 90, 0];
    var placed = [];
    var dots = items.map(function (it) { return { x: it.sx - 11, y: it.sy - 11, w: 22, h: 22 }; });
    items.sort(function (a, b) { return (a.sx - b.sx) || (a.sy - b.sy); });
    items.forEach(function (it, idx) {
      // pins near the top edge get their name below, near the bottom edge above
      var ny = (it.v.y - hood.cy) / hood.ry;
      var order = ny < -0.34 ? BELOW : (ny > 0.34 ? ABOVE : ((idx % 2) ? ABOVE : BELOW));
      var best = null;
      for (var i = 0; i < order.length; i++) {
        var dy = order[i];
        var cx = Math.min(Math.max(it.sx, 8 + it.w / 2), m.w - 8 - it.w / 2);
        var box = { x: cx - it.w / 2 - 2, y: it.sy + dy - 18, w: it.w + 4, h: 24 };
        if (box.y < 2 || box.y + box.h > m.h - 2) continue;
        var ov = 0;
        for (var j = 0; j < placed.length; j++) ov += rectOverlap(box, placed[j]);
        for (var d = 0; d < dots.length; d++) ov += rectOverlap(box, dots[d]);
        if (!ov) { best = { dy: dy, cx: cx }; break; }
        if (!best || ov < best.ov) best = { dy: dy, cx: cx, ov: ov };
      }
      if (!best) {
        var cx0 = Math.min(Math.max(it.sx, 8 + it.w / 2), m.w - 8 - it.w / 2);
        best = { dy: order[0], cx: cx0 };
      }
      placed.push({ x: best.cx - it.w / 2 - 2, y: it.sy + best.dy - 18, w: it.w + 4, h: 24 });
      var lbl = it.v._label;
      lbl.setAttribute('x', (best.cx - it.sx) / f);
      lbl.setAttribute('y', best.dy / f);
    });
  }

  function setActiveHood(id) {
    HOODS.forEach(function (h) {
      var g = hoodEls[h.id];
      if (g) g.classList.toggle('active', h.id === id);
    });
    VENUES.forEach(function (v) {
      pinEls[v.id].classList.toggle('show-label', v.hoodId === id);
    });
  }

  function renderHeader() {
    if (state.hood) {
      var h = hoodById[state.hood];
      var vibe = h.vibe.split('.')[0];
      hdrSub.innerHTML = '<span class="hn">' + esc(h.name) + '</span> \u00b7 ' + esc(vibe);
    } else {
      hdrSub.innerHTML = '\ubd09\uba85\ub3d9 \u00b7 \uad00\ud3c9\ub3d9 \u00b7 \uc8fd\ub3d9 \u00b7 \uad81\ub3d9 \u00b7 <b>' + (state.count || 0) + '\uacf3</b>';
    }
  }

  function zoomTo(id, opts) {
    var hood = byId && hoodById[id];
    if (!hood) return;
    state.hood = id;
    document.body.classList.add('zoomed');
    backBtn.classList.add('show');
    setActiveHood(id);
    renderHeader();
    hintEl.classList.add('gone');
    buildStrip();
    var rect = hoodRect(hood);
    layoutLabels(rect);
    animateView(rect, opts && opts.fast ? 260 : 620);
    syncHash();
    Sound.whoosh();
    if (opts && opts.venue) {
      setTimeout(function () { openCard(opts.venue); }, opts.fast ? 300 : 680);
    }
  }

  function goOverview(fast) {
    state.hood = null;
    document.body.classList.remove('zoomed');
    backBtn.classList.remove('show');
    setActiveHood(null);
    renderHeader();
    var rect = overviewRect();
    animateView(rect, fast ? 260 : 620);
    syncHash();
    Sound.whoosh();
  }

  function tapVenue(id) {
    var v = byId[id];
    if (!v) return;
    if (state.hood !== v.hoodId) { zoomTo(v.hoodId, { venue: id }); }
    else { openCard(id); }
  }

  backBtn.addEventListener('click', function () { goOverview(); });

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      var rect = state.hood ? hoodRect(hoodById[state.hood]) : overviewRect();
      view = rect; applyView(rect);
      curPinR = targetPinR(rect); applyPinScale(rect, curPinR);
      if (state.hood) layoutLabels(rect);
    }, 140);
  });

  /* ---------- filters ---------- */
  var tabsEl = document.getElementById('tabs');
  var tabPill = document.getElementById('tabPill');
  var chipsEl = document.getElementById('chips');

  BUCKETS.forEach(function (b) {
    var c = el('button', 'chip');
    c.type = 'button';
    c.setAttribute('aria-pressed', 'false');
    c.dataset.bucket = b.key;
    c.innerHTML = '<i style="background:' + b.color + '"></i>' + esc(b.label) +
      '<em data-c="' + b.key + '">0</em>';
    c.addEventListener('click', function () {
      state.bucket = state.bucket === b.key ? null : b.key;
      applyFilter();
      Sound.pop();
    });
    chipsEl.appendChild(c);
  });

  Array.prototype.forEach.call(tabsEl.querySelectorAll('button'), function (btn) {
    btn.addEventListener('click', function () {
      state.type = btn.dataset.type;
      applyFilter();
      Sound.pop();
    });
  });

  function matches(v) {
    if (state.type !== 'all' && v.type !== state.type) return false;
    if (state.bucket && v.bucket !== state.bucket) return false;
    return true;
  }

  function applyFilter() {
    var visible = VENUES.filter(matches);
    var visIds = {};
    visible.forEach(function (v) { visIds[v.id] = true; });
    VENUES.forEach(function (v) {
      var on = !!visIds[v.id];
      pinEls[v.id].classList.toggle('dim', !on);
      pinEls[v.id].setAttribute('aria-hidden', on ? 'false' : 'true');
    });
    // tab pill position
    var idx = state.type === 'all' ? 0 : (state.type === '맛집' ? 1 : 2);
    tabPill.style.transform = 'translateX(' + (idx * 100) + '%)';
    Array.prototype.forEach.call(tabsEl.querySelectorAll('button'), function (b) {
      b.setAttribute('aria-selected', b.dataset.type === state.type ? 'true' : 'false');
    });
    Array.prototype.forEach.call(chipsEl.querySelectorAll('.chip'), function (c) {
      c.setAttribute('aria-pressed', c.dataset.bucket === state.bucket ? 'true' : 'false');
    });
    // counts
    BUCKETS.forEach(function (b) {
      var n = visible.filter(function (v) { return v.bucket === b.key; }).length;
      var t = chipsEl.querySelector('[data-c="' + b.key + '"]');
      if (t) {
        t.textContent = n;
        var host = t.parentNode;
        if (host) host.setAttribute('aria-label', b.label + ' ' + n + '\uacf3');
      }
    });
    // hood badges
    HOODS.forEach(function (h) {
      var n = visible.filter(function (v) { return v.hoodId === h.id; }).length;
      var node = document.getElementById('cnt-' + h.id);
      if (node) node.textContent = n;
      var blob = document.getElementById('hood-' + h.id);
      if (blob) blob.classList.toggle('empty', !n);
    });
    state.count = visible.length;
    renderHeader();
    buildStrip();
    buildSidebar();
  }

  /* ---------- strip ---------- */
  function buildStrip() {
    if (!state.hood) { stripEl.innerHTML = ''; return; }
    var items = VENUES.filter(function (v) { return v.hoodId === state.hood && matches(v); })
      .slice().sort(function (a, b) { return a.rank - b.rank; });
    if (!items.length) {
      stripEl.innerHTML = '<div style="padding:10px 6px;font-size:11.5px;color:#7C6552;' +
        'background:rgba(255,251,240,.92);border-radius:12px;border:1px solid #E0CDAE">' +
        '이 동네에는 조건에 맞는 곳이 없어요</div>';
      return;
    }
    stripEl.innerHTML = items.map(function (v) {
      return '<button class="mini" data-id="' + v.id + '">' +
        '<span class="mini-media"><img src="' + v.thumb + '" alt="" loading="lazy">' +
        '<span class="' + rankClass(v) + '">' + v.rank + '위</span></span>' +
        '<span class="mini-t"><span class="mini-n">' + esc(v.short) + '</span>' +
        '<span class="mini-c"><i style="background:' + v.color + '"></i>' + esc(v.bucketLabel) + '</span></span></button>';
    }).join('');
  }
  stripEl.addEventListener('click', function (e) {
    var b = e.target.closest('.mini');
    if (b) openCard(b.dataset.id);
  });

  /* ---------- sidebar ---------- */
  function rankClass(v) { return 'rank-badge r' + (v.rank <= 3 ? v.rank : 'n'); }

  function buildSidebar() {
    var worn = false;
    var html = VENUES.map(function (v) {
      var on = matches(v);
      if (!on) worn = true;
      return '<button class="row' + (on ? '' : ' dim') + '" data-id="' + v.id + '">' +
        '<span class="row-media"><img src="' + v.thumb + '" alt="" loading="lazy">' +
        '<span class="' + rankClass(v) + ' sm">' + v.rank + '위</span></span>' +
        '<span class="row-t"><span class="row-n">' + esc(v.name) + '</span>' +
        '<span class="row-m"><i style="width:7px;height:7px;border-radius:50%;background:' + v.color + '"></i>' +
        esc(v.hood) + ' · ' + esc(v.bucketLabel) + (v.ratingValue ? ' · ★ ' + v.ratingValue.toFixed(2) : '') +
        '</span><span class="row-price">' + esc(v.signature) + '</span></span></button>';
    }).join('');
    sidebarList.innerHTML = html;
    sidebarEmpty.style.display = VENUES.filter(matches).length ? 'none' : 'block';
  }
  sidebarList.addEventListener('click', function (e) {
    var b = e.target.closest('.row');
    if (b) tapVenue(b.dataset.id);
  });

  /* ---------- venue card ---------- */
  function ratingHTML(v) {
    var r = v.ratingValue;
    var src = esc(v.ratingSource || '');
    var cnt = v.reviews ? fmt(v.reviews) + '개' : '';
    if (r) {
      return '<span class="star">★ ' + r.toFixed(2) + '</span> <small>' + src + (cnt ? ' · 리뷰 ' + cnt : '') + '</small>';
    }
    return (cnt ? '리뷰 ' + cnt : '평점 없음') + ' <small>' + src + '</small>';
  }

  function openCard(id) {
    var v = byId[id];
    if (!v) return;
    if (state.hood !== v.hoodId) { zoomTo(v.hoodId, { venue: id }); return; }
    lastFocus = document.activeElement;

    var menus = v.menus.slice(0, 5).map(function (m) {
      return '<li><span>' + esc(m.name) + '</span><span class="dots"></span><b>' + esc(m.price) + '</b></li>';
    }).join('');

    var facts = '';
    facts += '<div class="fact"><span class="k">영업시간</span><span class="v">' + esc(v.hours) + '</span></div>';
    facts += '<div class="fact"><span class="k">휴무</span><span class="v">' + esc(v.closed || '없음') + '</span></div>';
    facts += '<div class="fact"><span class="k">가격대</span><span class="v">' + esc(v.price) + '</span></div>';
    facts += '<div class="fact"><span class="k">동네 순위</span><span class="v"><b class="rank-num">' + v.rank + '위</b> / ' + v.rankTotal + '곳 <small>네이버 별점·리뷰 기준</small></span></div>';
    facts += '<div class="fact"><span class="k">평점</span><span class="v">' + ratingHTML(v) + '</span></div>';
    facts += '<div class="fact"><span class="k">주소</span><span class="v">' + esc(v.addr) +
      (v.addrJib ? '<small>' + esc(v.addrJib) + '</small>' : '') + '</span></div>';
    if (v.phone) {
      facts += '<div class="fact"><span class="k">전화</span><span class="v">' +
        '<a href="tel:' + esc(v.phone.replace(/[^0-9+]/g, '')) + '" style="color:#8A4A2C;text-decoration:none">' +
        esc(v.phone) + '</a></span></div>';
    }

    sheetScroll.innerHTML =
      '<div class="card-media">' +
        '<img src="' + v.img + '" alt="' + esc(v.name) + ' 일러스트">' +
        '<button class="card-close" id="cardClose" aria-label="닫기">✕</button>' +
        '<span class="card-grip"></span>' +
      '</div>' +
      '<div class="card-body">' +
        '<div class="card-top">' +
          '<h2 class="card-name">' + esc(v.name) + '</h2>' +
          '<span class="type-badge ' + (v.type === '맛집' ? 'matjip' : 'suljip') + '">' + esc(v.type) + '</span>' +
        '</div>' +
        '<p class="card-sub"><span class="' + rankClass(v) + ' lg">' + esc(v.hood) + ' ' + v.rank + '위</span>' +
          '<span class="cat"><i style="background:' + v.color + '"></i>' +
          esc(v.bucketLabel) + '</span><span>·</span><span>' + esc(v.subShort) + '</span></p>' +
        '<p class="card-desc">' + esc(v.desc) + '</p>' +
        '<div class="menu"><p class="menu-title">대표 메뉴</p><ul style="margin:0;padding:0;list-style:none">' + menus + '</ul></div>' +
        '<div class="facts">' + facts + '</div>' +
        '<p class="disclaimer">영업시간·휴무는 방문 전 한번 더 확인해 주세요 (' + esc(CHECKED_AT) + ' 기준)</p>' +
      '</div>';

    document.getElementById('cardFooter').innerHTML =
      '<a class="btn-naver" href="' + esc(v.naver) + '" target="_blank" rel="noopener">' +
        '<svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 4h5.2l4.9 7.3V4H20v16h-5.2L9.9 12.7V20H4z"/></svg>네이버 지도</a>' +
      '<a class="btn-kakao" href="' + esc(v.kakao) + '" target="_blank" rel="noopener">' +
        '<svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3C6.9 3 3 6.3 3 10.3c0 2.5 1.5 4.7 3.8 6.1l-.9 3.3 3.7-2.1c.8.2 1.6.3 2.4.3 5.1 0 9-3.3 9-7.3S17.1 3 12 3z"/></svg>카카오맵</a>';

    sheet.classList.add('show');
    backdrop.classList.add('show');
    sheet.setAttribute('aria-hidden', 'false');
    sheetScroll.scrollTop = 0;
    document.getElementById('cardClose').addEventListener('click', closeCard);
    setTimeout(function () { sheet.focus({ preventScroll: true }); }, 30);
    Sound.chime();
    syncHash();
  }

  function closeCard() {
    sheet.classList.remove('show');
    backdrop.classList.remove('show');
    sheet.setAttribute('aria-hidden', 'true');
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus({ preventScroll: true }); } catch (e) {} }
    syncHash();
  }
  backdrop.addEventListener('click', closeCard);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (sheet.classList.contains('show')) closeCard();
      else if (state.hood) goOverview();
    }
  });

  /* ---------- hash sync ---------- */
  function syncHash() {
    var h = '';
    if (state.hood) h = '#/hood/' + state.hood;
    try {
      if (h) history.replaceState(null, '', h);
      else history.replaceState(null, '', location.pathname + location.search);
    } catch (e) {}
  }
  function readHash() {
    var m = /^#\/(hood|venue)\/(.+)$/.exec(location.hash || '');
    if (!m) return;
    if (m[1] === 'venue' && byId[m[2]]) { zoomTo(byId[m[2]].hoodId, { venue: m[2], fast: true }); }
    else if (m[1] === 'hood' && hoodById[m[2]]) { zoomTo(m[2], { fast: true }); }
  }

  /* ---------- sound ---------- */
  var Sound = (function () {
    var ctx = null, master = null, on = false, ambTimer = null, noiseBuf = null, step = 0;
    var CHORDS = [
      [220.00, 277.18, 329.63, 415.30],
      [185.00, 220.00, 277.18, 329.63],
      [146.83, 185.00, 220.00, 277.18],
      [164.81, 220.00, 246.94, 293.66]
    ];
    var BELLS = [440, 493.88, 554.37, 659.25];

    function ensure() {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0;
        master.connect(ctx.destination);
      }
      if (ctx.state === 'suspended' && ctx.resume) { try { ctx.resume(); } catch (e) {} }
      return ctx;
    }
    function note(freq, t0, dur, type, peak, detune) {
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      var f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 2600; f.Q.value = 0.4;
      o.type = type || 'sine';
      o.frequency.value = freq;
      if (detune) o.detune.value = detune;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.35, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(f); f.connect(g); g.connect(master);
      o.start(t0); o.stop(t0 + dur + 0.05);
    }
    function noise() {
      if (noiseBuf) return noiseBuf;
      var len = Math.floor(ctx.sampleRate * 0.9);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < len; i++) { d[i] = (Math.random() * 2 - 1) * (1 - i / len); }
      return noiseBuf;
    }
    function chord() {
      var t = ctx.currentTime + 0.05;
      var set = CHORDS[step % CHORDS.length];
      step++;
      set.forEach(function (f, i) {
        note(f, t, 7.4, i % 2 ? 'triangle' : 'sine', 0.05 - i * 0.006, i % 2 ? 4 : -4);
      });
      if (Math.random() < 0.6) {
        var b = BELLS[Math.floor(Math.random() * BELLS.length)];
        note(b, t + 1.6 + Math.random(), 1.7, 'sine', 0.035);
      }
    }
    return {
      isOn: function () { return on; },
      toggle: function () {
        if (!ensure()) return false;
        on = !on;
        var now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
        master.gain.exponentialRampToValueAtTime(on ? 0.85 : 0.0001, now + (on ? 0.9 : 0.45));
        if (on) {
          if (!ambTimer) { chord(); ambTimer = setInterval(chord, 6800); }
          note(523.25, now + 0.06, 1.1, 'sine', 0.05);
          note(783.99, now + 0.16, 1.3, 'sine', 0.035);
        } else if (ambTimer) {
          clearInterval(ambTimer); ambTimer = null;
        }
        try { localStorage.setItem('yuseong-sound', on ? '1' : '0'); } catch (e) {}
        return on;
      },
      chime: function () {
        if (!on || !ctx) return;
        var t = ctx.currentTime + 0.01;
        note(880, t, 0.42, 'sine', 0.07);
        note(1318.5, t + 0.055, 0.5, 'sine', 0.045);
      },
      whoosh: function () {
        if (!on || !ctx) return;
        var t = ctx.currentTime;
        var src = ctx.createBufferSource();
        src.buffer = noise();
        var f = ctx.createBiquadFilter();
        f.type = 'bandpass'; f.Q.value = 1.1;
        f.frequency.setValueAtTime(340, t);
        f.frequency.exponentialRampToValueAtTime(1500, t + 0.42);
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.16, t + 0.1);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
        src.connect(f); f.connect(g); g.connect(master);
        src.start(t); src.stop(t + 0.6);
      },
      pop: function () {
        if (!on || !ctx) return;
        var t = ctx.currentTime;
        note(620, t, 0.14, 'sine', 0.05);
        note(930, t + 0.03, 0.16, 'sine', 0.03);
      }
    };
  })();

  var soundBtn = document.getElementById('soundBtn');
  function paintSound() {
    var on = Sound.isOn();
    soundBtn.setAttribute('data-on', on ? 'true' : 'false');
    soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    soundBtn.innerHTML = '<span class="snd-ico">' + (on ? '🔇' : '🔊') + '</span>' +
      '<span class="snd-txt">' + (on ? '소리 끄기' : '소리 켜기') + '</span>';
  }
  soundBtn.addEventListener('click', function () {
    var on = Sound.toggle();
    paintSound();
    toast(on ? '잔잔한 소리를 켰어요' : '소리를 껐어요');
  });
  paintSound();

  /* ---------- share ---------- */
  var shareBtn = document.getElementById('shareBtn');
  shareBtn.addEventListener('click', function () {
    var url = location.href;
    function ok() { toast('링크를 복사했어요'); }
    function fail() { toast('주소창의 주소를 복사해 주세요'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(ok, fail);
    } else if (navigator.share) {
      navigator.share({ title: document.title, url: url }).then(ok, function () {});
    } else { fail(); }
  });

  /* ---------- boot ---------- */
  function boot() {
    var nAll = VENUES.length;
    var nMat = VENUES.filter(function (v) { return v.type === '맛집'; }).length;
    var nums = { all: nAll, '맛집': nMat, '술집': nAll - nMat };
    Array.prototype.forEach.call(tabsEl.querySelectorAll('button'), function (b) {
      var n = nums[b.dataset.type];
      var em = b.querySelector('em');
      if (em) em.textContent = n;
      b.setAttribute('aria-label', (b.dataset.type === 'all' ? '전체' : b.dataset.type) + ' ' + n + '곳');
    });
    var r = overviewRect();
    view = r;
    applyView(r);
    curPinR = targetPinR(r);
    applyPinScale(r, curPinR);
    applyFilter();
    buildSidebar();
    readHash();
    setTimeout(function () { hintEl.classList.remove('gone'); }, 200);
    setTimeout(function () { hintEl.classList.add('gone'); }, 6500);
  }
  window.addEventListener('hashchange', function () {
    if (!location.hash) { if (state.hood) goOverview(true); }
    else readHash();
  });

  boot();
})();
