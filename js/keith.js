// Keith Joachim public page: loads bio, projects and prices from Supabase and renders them.
// Needs js/supabase-config.js. Uses plain fetch (no SDK) — reads are public by design (see supabase/schema.sql).
(function () {
  'use strict';

  var cfg = window.KEITH_SUPABASE || {};
  var BUCKET = cfg.bucket || 'keith-projects';
  var WA_NUMBER = '255756414824';
  var configured = !!(cfg.url && cfg.anonKey && !/YOUR-/.test(cfg.url + cfg.anonKey));

  var projectGrid = document.getElementById('kjProjectGrid');
  var priceGrid = document.getElementById('kjPriceGrid');
  var bioEl = document.getElementById('kjBio');
  var portraitEl = document.getElementById('kjPortrait');

  // ---------- helpers ----------
  function lang() { return document.documentElement.getAttribute('lang') === 'sw' ? 'sw' : 'en'; }
  function t(key, fallback) {
    var e = window.I18N && window.I18N[key];
    return e ? (e[lang()] || e.en) : fallback;
  }

  // Tiny DOM builder. Text always goes in via textContent, so admin-entered content can never inject HTML.
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        if (k === 'text') n.textContent = props[k];
        else if (k === 'class') n.className = props[k];
        else if (k === 'i18n') n.setAttribute('data-i18n', props[k]);
        else n.setAttribute(k, props[k]);
      });
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  function imgUrl(path) {
    return cfg.url.replace(/\/+$/, '') + '/storage/v1/object/public/' + BUCKET + '/' +
      String(path).split('/').map(encodeURIComponent).join('/');
  }

  function rest(table, query) {
    return fetch(cfg.url.replace(/\/+$/, '') + '/rest/v1/' + table + '?' + query, {
      headers: { apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey }
    }).then(function (r) {
      if (!r.ok) throw new Error(table + ' ' + r.status);
      return r.json();
    });
  }

  function message(container, key, fallback) {
    container.textContent = '';
    container.appendChild(el('p', { class: 'kj-state' }, [el('span', { i18n: key, text: t(key, fallback) })]));
  }

  function retranslate() {
    if (typeof window.aagApplyLang === 'function') window.aagApplyLang(lang());
  }

  // ---------- profile ----------
  function renderProfile(rows) {
    var p = rows && rows[0];
    if (!p) return;
    var roleEl = document.getElementById('kjRole');
    if (roleEl && p.role && p.role.trim()) roleEl.textContent = p.role.trim() + ' \u00b7 ';
    if (p.bio && p.bio.trim()) {
      bioEl.removeAttribute('data-i18n'); // stop the language switch from overwriting Keith's own words
      bioEl.textContent = p.bio.trim();
    }
    if (p.photo_path) {
      var img = el('img', { src: imgUrl(p.photo_path), alt: 'Keith Joachim', decoding: 'async' });
      portraitEl.textContent = '';
      portraitEl.removeAttribute('aria-hidden');
      portraitEl.appendChild(img);
    }
  }

  // ---------- projects ----------
  function renderProjects(rows) {
    if (!rows.length) { message(projectGrid, 'keith_projects_empty', 'Projects are coming soon.'); return; }
    projectGrid.textContent = '';
    rows.forEach(function (p, i) {
      var images = Array.isArray(p.images) ? p.images : [];
      var media = el('div', { class: 'kj-card-media' });
      if (images[0]) {
        media.appendChild(el('img', { src: imgUrl(images[0]), alt: p.name, loading: 'lazy', decoding: 'async' }));
      }
      if (images.length > 1) media.appendChild(el('span', { class: 'kj-card-count', text: images.length + ' images' }));

      var card = el('button', { class: 'kj-card', type: 'button' }, [
        media,
        el('div', { class: 'kj-card-body' }, [
          el('h3', { text: p.name }),
          p.description ? el('p', { text: p.description }) : null,
          el('span', { class: 'kj-card-link', i18n: 'keith_view_project', text: t('keith_view_project', 'View project') })
        ])
      ]);
      card.style.animationDelay = Math.min(i, 8) * 70 + 'ms';
      card.addEventListener('click', function () { openProject(p, card); });
      projectGrid.appendChild(card);
    });
  }

  // ---------- pricing ----------
  function waLink(text) {
    return 'https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(text);
  }

  function renderPrices(rows) {
    if (!rows.length) { message(priceGrid, 'keith_pricing_empty', 'Prices will be listed here soon.'); return; }
    priceGrid.textContent = '';
    rows.forEach(function (p, i) {
      var feats = (Array.isArray(p.features) ? p.features : []).filter(function (f) { return f && f.trim(); });
      var card = el('article', { class: 'kj-price-card' }, [
        el('h3', { text: p.title }),
        el('div', { class: 'kj-price', text: p.price }),
        p.description ? el('p', { class: 'kj-price-desc', text: p.description }) : null,
        feats.length ? el('ul', { class: 'kj-features' }, feats.map(function (f) { return el('li', { text: f }); })) : null,
        el('a', {
          class: 'btn ghost-btn',
          href: waLink('Hello, I am interested in Keith Joachim\'s "' + p.title + '" brand identity package.'),
          target: '_blank', rel: 'noopener noreferrer'
        }, [el('span', { i18n: 'keith_ask_package', text: t('keith_ask_package', 'Ask about this package') })])
      ]);
      card.style.animationDelay = Math.min(i, 8) * 70 + 'ms';
      priceGrid.appendChild(card);
    });
  }

  // ---------- project viewer ----------
  var modal = document.getElementById('kjModal');
  var modalTitle = document.getElementById('kjModalTitle');
  var modalDesc = document.getElementById('kjModalDesc');
  var modalImages = document.getElementById('kjModalImages');
  var modalScroll = document.getElementById('kjModalScroll');
  var closeBtn = document.getElementById('kjModalClose');
  var lastFocus = null;

  function openProject(p, opener) {
    lastFocus = opener || document.activeElement;
    modalTitle.textContent = p.name;
    modalDesc.textContent = p.description || '';
    modalDesc.hidden = !p.description;
    modalImages.textContent = '';
    (Array.isArray(p.images) ? p.images : []).forEach(function (path, i) {
      modalImages.appendChild(el('img', {
        src: imgUrl(path), alt: p.name + ' — ' + (i + 1), loading: i < 2 ? 'eager' : 'lazy', decoding: 'async'
      }));
    });
    modalScroll.scrollTop = 0;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    closeBtn.focus();
  }

  function closeProject() {
    if (modal.hidden) return;
    modal.hidden = true;
    document.body.style.overflow = '';
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }

  modal.addEventListener('click', function (e) {
    if (e.target.hasAttribute('data-close')) closeProject();
  });
  document.addEventListener('keydown', function (e) {
    if (modal.hidden) return;
    if (e.key === 'Escape') { closeProject(); return; }
    if (e.key === 'Tab') { // keep focus inside the viewer
      e.preventDefault();
      closeBtn.focus();
    }
  });

  // ---------- load ----------
  if (!configured) {
    message(projectGrid, 'keith_projects_empty', 'Projects are coming soon.');
    message(priceGrid, 'keith_pricing_empty', 'Prices will be listed here soon.');
    retranslate();
    if (window.console) console.info('Keith page: add your Supabase keys in js/supabase-config.js to load projects and prices.');
    return;
  }

  var sigs = {};
  function changed(key, rows) {
    var sig = JSON.stringify(rows);
    if (sigs[key] === sig) return false;
    sigs[key] = sig; return true;
  }
  function loadAll(first) {
    var warn = function (e) { if (window.console) console.warn(e); };
    return Promise.all([
      rest('team_members', 'select=role,bio,photo_path&slug=eq.keith-joachim')
        .then(function (r) { if (changed('p', r)) renderProfile(r); }).catch(warn),
      rest('keith_projects', 'select=id,name,description,images&order=sort_order.asc,created_at.desc')
        .then(function (r) { if (changed('j', r)) renderProjects(r); })
        .catch(function (e) { warn(e); if (first) message(projectGrid, 'keith_load_error', 'Could not load projects right now.'); }),
      rest('keith_prices', 'select=id,title,price,description,features&order=sort_order.asc,created_at.asc')
        .then(function (r) { if (changed('c', r)) renderPrices(r); })
        .catch(function (e) { warn(e); if (first) message(priceGrid, 'keith_load_error', 'Could not load prices right now.'); })
    ]).then(retranslate);
  }
  loadAll(true);
  if (typeof window.aagLive === 'function') window.aagLive(function () { loadAll(false); });
})();
