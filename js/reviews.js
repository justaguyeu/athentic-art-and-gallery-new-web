/* Home page: live client reviews + "Write a review" form (Supabase REST, no SDK). */
(function () {
  'use strict';
  var cfg = window.KEITH_SUPABASE || {};
  var URL_ = (cfg.url || '').replace(/\/+$/, '');
  var KEY = cfg.anonKey || '';
  var configured = /^https:\/\//.test(URL_) && KEY && KEY.indexOf('YOUR') === -1;
  var BUCKET = 'testimonial-photos';
  var grid = document.getElementById('testiGrid');
  var openBtn = document.getElementById('reviewOpen');
  var dlg = document.getElementById('reviewDialog');
  var standalone = document.getElementById('reviewPage');
  if (!grid && !standalone) return;

  function t(key, fb) {
    var lang = (document.documentElement.lang || 'en').slice(0, 2);
    var d = window.I18N && window.I18N[key];
    return (d && (d[lang] || d.en)) || fb;
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function retranslate() { if (window.aagApplyLang) { try { window.aagApplyLang(); } catch (e) {} } }
  function initials(name) {
    var p = String(name || '').trim().split(/\s+/).filter(Boolean);
    return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  function headers(extra) {
    var h = { apikey: KEY, Authorization: 'Bearer ' + KEY };
    for (var k in extra) h[k] = extra[k];
    return h;
  }

  /* ---------- two-row carousel ---------- */
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function buildRow(cards, reverse) {
    var row = el('div', 'testi-row' + (reverse ? ' rev' : ''));
    var track = el('div', 'testi-track');
    row.appendChild(track);
    cards.forEach(function (c) { track.appendChild(c); });
    // after layout: repeat the set until it is wider than the screen, doubled for a seamless loop
    if (!reduce) requestAnimationFrame(function () {
      var base = track.scrollWidth;
      if (!base) return;
      var need = (grid.clientWidth || window.innerWidth) + 40;
      var copies = Math.max(1, Math.ceil(need / base));
      var frag = document.createDocumentFragment();
      for (var k = 1; k < copies * 2; k++) cards.forEach(function (c) {
        var n = c.cloneNode(true);
        n.setAttribute('aria-hidden', 'true');
        n.querySelectorAll('img').forEach(function (i) { i.alt = ''; });
        frag.appendChild(n);
      });
      track.appendChild(frag);
      row.style.setProperty('--rv-dur', Math.max(40, cards.length * copies * 8) + 's');
      retranslate();
    });
    return row;
  }
  function mount(cards) {
    if (!cards.length) return;
    var a = [], b = [];
    cards.forEach(function (c, i) { (i % 2 ? b : a).push(c); });
    if (!b.length) b = a.map(function (c) { var n = c.cloneNode(true); n.setAttribute('aria-hidden', 'true'); return n; });
    grid.className = 'testi-marquee';
    grid.textContent = '';
    grid.appendChild(buildRow(a, false));
    grid.appendChild(buildRow(b, true));
  }
  // the original static cards become the two-row carousel straight away
  if (grid) mount([].slice.call(grid.querySelectorAll('.testi-card')));

  /* ---------- display ---------- */
  function photoSrc(r) {
    if (r.photo_path && /^photos\/[A-Za-z0-9._-]{1,120}$/.test(r.photo_path))
      return URL_ + '/storage/v1/object/public/' + BUCKET + '/' + r.photo_path;
    if (r.photo_url && /^(images\/|https:\/\/)/.test(r.photo_url)) return r.photo_url;
    return '';
  }
  function card(r) {
    var c = el('article', 'testi-card');
    var rating = Math.max(1, Math.min(5, parseInt(r.rating, 10) || 5));
    var stars = el('div', 'testi-stars');
    stars.setAttribute('role', 'img');
    stars.setAttribute('aria-label', rating + ' / 5');
    for (var i = 1; i <= 5; i++) {
      var s = el('span', i <= rating ? '' : 'off', '★');
      s.setAttribute('aria-hidden', 'true');
      stars.appendChild(s);
    }
    c.appendChild(stars);
    var q = el('p', 'testi-quote');
    q.appendChild(el('span', '', r.message));
    c.appendChild(q);
    var person = el('div', 'testi-person');
    var src = photoSrc(r);
    if (src) {
      var img = document.createElement('img');
      img.src = src; img.alt = r.name; img.loading = 'lazy'; img.width = 46; img.height = 46;
      img.onerror = function () { img.replaceWith(el('div', 'testi-avatar', initials(r.name))); };
      person.appendChild(img);
    } else person.appendChild(el('div', 'testi-avatar', initials(r.name)));
    var who = el('div', 'who');
    who.appendChild(el('b', '', r.name));
    if (r.company) who.appendChild(el('span', '', r.company));
    person.appendChild(who);
    c.appendChild(person);
    return c;
  }
  var lastSig = '';
  function load() {
    if (!configured || !grid) return Promise.resolve();
    return fetch(URL_ + '/rest/v1/testimonials?select=id,name,company,rating,message,photo_path,photo_url' +
      '&status=eq.approved&order=created_at.desc&limit=60', { headers: headers({}), cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (rows) {
        if (!Array.isArray(rows)) return;
        var sig = JSON.stringify(rows);
        if (sig === lastSig) return; // nothing new: leave the carousel running undisturbed
        lastSig = sig;
        if (!rows.length) {
          grid.className = 'testi-grid';
          grid.textContent = '';
          var e = el('p', 'rv-empty'); var sp = el('span', '', t('rv_empty', 'No reviews yet. Be the first to write one!'));
          sp.setAttribute('data-i18n', 'rv_empty'); e.appendChild(sp); grid.appendChild(e);
        } else mount(rows.map(card));
      })
      .catch(function () { /* keep what is on screen */ });
  }
  if (typeof window.aagLive === 'function') window.aagLive(load);

  /* ---------- form ---------- */
  if (standalone && !configured) {
    var fv = document.getElementById('rvFormView'); if (fv) fv.hidden = true;
    document.getElementById('rvOffline').hidden = false;
    return;
  }
  if (!configured || (!standalone && (!dlg || !openBtn || typeof dlg.showModal !== 'function'))) { load(); return; }
  if (openBtn) openBtn.hidden = false;

  var form = document.getElementById('reviewForm');
  var $ = function (id) { return document.getElementById(id); };
  var nameI = $('rvName'), compI = $('rvCompany'), msgI = $('rvMessage'), cnt = $('rvCount');
  var starsBox = $('rvStars'), err = $('rvError'), submit = $('rvSubmit');
  var fileI = $('rvPhoto'), prev = $('rvPhotoPrev'), clearBtn = $('rvPhotoClear');
  var rating = 0, photo = null, openedAt = 0, previewUrl = '';

  function setRating(v) {
    rating = v;
    [].forEach.call(starsBox.querySelectorAll('.rv-star'), function (b) {
      var n = +b.dataset.v;
      b.classList.toggle('on', n <= v);
      b.setAttribute('aria-checked', n === v ? 'true' : 'false');
      b.tabIndex = (v ? n === v : n === 1) ? 0 : -1;
    });
  }
  starsBox.addEventListener('click', function (e) {
    var b = e.target.closest('.rv-star'); if (b) setRating(+b.dataset.v);
  });
  starsBox.addEventListener('keydown', function (e) {
    var d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    var v = Math.max(1, Math.min(5, (rating || 0) + d));
    setRating(v);
    starsBox.querySelector('[data-v="' + v + '"]').focus();
  });
  msgI.addEventListener('input', function () { cnt.textContent = msgI.value.length + ' / 500'; });

  function showErr(key, fb) {
    err.textContent = t(key, fb); err.hidden = false;
  }
  function clearPhoto() {
    photo = null; fileI.value = ''; prev.hidden = true; clearBtn.hidden = true;
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = ''; }
  }
  clearBtn.addEventListener('click', clearPhoto);
  fileI.addEventListener('change', function () {
    err.hidden = true;
    var f = fileI.files && fileI.files[0];
    if (!f) return clearPhoto();
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { clearPhoto(); return showErr('rv_err_photo_type', 'Please choose a JPG, PNG or WebP image.'); }
    if (f.size > 15 * 1024 * 1024) { clearPhoto(); return showErr('rv_err_photo_big', 'That photo is too large (max 15 MB).'); }
    photo = f;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(f);
    prev.src = previewUrl; prev.hidden = false; clearBtn.hidden = false;
  });

  function compress(file, max) {
    return new Promise(function (resolve, reject) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var k = Math.min(1, max / Math.max(im.width, im.height));
        var cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k));
        cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(u);
        cv.toBlob(function (b) { b ? resolve(b) : reject(new Error('blob')); }, 'image/webp', 0.85);
      };
      im.onerror = function () { URL.revokeObjectURL(u); reject(new Error('img')); };
      im.src = u;
    });
  }

  /* limits: 1 per minute, 3 per day, per browser (soft; real protection is moderation + RLS) */
  function rateOk() {
    try {
      var l = JSON.parse(localStorage.getItem('aag_reviews') || '[]').filter(function (x) { return Date.now() - x < 864e5; });
      if (l.length >= 3 || (l.length && Date.now() - l[l.length - 1] < 60000)) return false;
    } catch (e) {}
    return true;
  }
  function rateMark() {
    try {
      var l = JSON.parse(localStorage.getItem('aag_reviews') || '[]').filter(function (x) { return Date.now() - x < 864e5; });
      l.push(Date.now()); localStorage.setItem('aag_reviews', JSON.stringify(l));
    } catch (e) {}
  }

  function reset() {
    form.reset(); setRating(0); clearPhoto(); err.hidden = true;
    cnt.textContent = '0 / 500';
    $('rvFormView').hidden = false; $('rvThanks').hidden = true;
    submit.disabled = false; submit.firstElementChild.setAttribute('data-i18n', 'rv_submit');
    submit.firstElementChild.textContent = t('rv_submit', 'Send review');
  }
  function openDlg() { reset(); openedAt = Date.now(); dlg.showModal(); nameI.focus(); }
  function closeDlg() { dlg.close(); }
  if (standalone) { openedAt = Date.now(); }
  else {
    openBtn.addEventListener('click', openDlg);
    $('reviewClose').addEventListener('click', closeDlg);
    $('rvCancel').addEventListener('click', closeDlg);
    $('rvDone').addEventListener('click', closeDlg);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) closeDlg(); });
  }
  setRating(0);

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    err.hidden = true;
    var name = nameI.value.trim(), company = compI.value.trim(), msg = msgI.value.trim();
    if (!name) { nameI.focus(); return showErr('rv_err_name', 'Please enter your name.'); }
    if (!rating) return showErr('rv_err_rating', 'Please choose a star rating.');
    if (msg.length < 10) { msgI.focus(); return showErr('rv_err_message', 'Please write at least 10 characters.'); }
    // spam traps: filled honeypot or form submitted impossibly fast -> pretend success, send nothing
    var bot = $('rvWebsite').value || Date.now() - openedAt < 2500;
    if (!bot && !rateOk()) return showErr('rv_err_wait', 'You have sent a review very recently. Please try again a little later.');

    submit.disabled = true;
    submit.firstElementChild.removeAttribute('data-i18n');
    submit.firstElementChild.textContent = t('rv_sending', 'Sending...');

    function done() {
      $('rvFormView').hidden = true; $('rvThanks').hidden = false; retranslate();
    }
    function fail(key, fb) {
      submit.disabled = false;
      submit.firstElementChild.setAttribute('data-i18n', 'rv_submit');
      submit.firstElementChild.textContent = t('rv_submit', 'Send review');
      showErr(key, fb);
    }
    if (bot) return done();

    var upload = photo ? compress(photo, 480).then(function (blob) {
      var path = 'photos/' + Date.now() + '-' + Math.random().toString(36).slice(2, 10) + '.webp';
      return fetch(URL_ + '/storage/v1/object/' + BUCKET + '/' + path, {
        method: 'POST', headers: headers({ 'Content-Type': 'image/webp', 'x-upsert': 'false' }), body: blob
      }).then(function (r) { if (!r.ok) throw new Error('upload'); return path; });
    }).catch(function () { throw { photo: true }; }) : Promise.resolve(null);

    upload.then(function (path) {
      var body = { name: name, company: company, rating: rating, message: msg };
      if (path) body.photo_path = path;
      return fetch(URL_ + '/rest/v1/testimonials', {
        method: 'POST', headers: headers({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
        body: JSON.stringify(body)
      }).then(function (r) { if (!r.ok) throw new Error('insert'); });
    }).then(function () { rateMark(); done(); load(); })
      .catch(function (x) {
        if (x && x.photo) fail('rv_err_photo_upload', "We couldn't upload your photo. Try again, or remove it and send without a photo.");
        else fail('rv_err_generic', "Sorry, we couldn't send your review. Please try again.");
      });
  });

  load();
})();
