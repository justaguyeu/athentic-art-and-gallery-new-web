// Our Team: fills the home page grid (#teamGrid) and each member's page (#memberRoot).
// Data comes from the team_members table in Supabase (managed in keith-admin.html).
// Until Supabase is connected (or if it can't be reached) the three founding members below are shown,
// so the section never looks broken.
(function () {
  'use strict';

  var cfg = window.KEITH_SUPABASE || {};
  var BUCKET = cfg.bucket || 'keith-projects';
  var configured = !!(cfg.url && cfg.anonKey && !/YOUR-/.test(cfg.url + cfg.anonKey));

  // Members that have their own hand-built page instead of the generic team-member.html.
  var CUSTOM_PAGES = { 'keith-joachim': 'keith-joachim.html' };

  var FALLBACK = [
    { slug: 'keith-joachim', name: 'Keith Joachim', role: 'CEO & Founder', bio: '',
      instagram: 'https://www.instagram.com/keith_j.j/', behance: 'https://www.behance.net/keithjoachim' },
    { slug: 'justaguy', name: 'JustAGuy', role: 'Developer & Partner', bio: '' },
    { slug: 'magreth', name: 'Magreth', role: 'Sales Manager', bio: '' }
  ];

  // ---------- helpers ----------
  function lang() { return document.documentElement.getAttribute('lang') === 'sw' ? 'sw' : 'en'; }
  function t(key, fallback) {
    var e = window.I18N && window.I18N[key];
    return e ? (e[lang()] || e.en) : fallback;
  }
  function retranslate() { if (typeof window.aagApplyLang === 'function') window.aagApplyLang(lang()); }

  // Text always goes in through textContent, so admin-entered content can never inject HTML.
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

  function rest(query) {
    return fetch(cfg.url.replace(/\/+$/, '') + '/rest/v1/team_members?' + query, {
      headers: { apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey }
    }).then(function (r) {
      if (!r.ok) throw new Error('team_members ' + r.status);
      return r.json();
    });
  }

  function storageUrl(path) {
    return cfg.url.replace(/\/+$/, '') + '/storage/v1/object/public/' + BUCKET + '/' +
      String(path).split('/').map(encodeURIComponent).join('/');
  }
  function photoOf(m) {
    return m.photo_path && configured ? storageUrl(m.photo_path) : null;
  }
  function hrefOf(m) {
    return CUSTOM_PAGES[m.slug] || 'team-member.html?slug=' + encodeURIComponent(m.slug);
  }
  function initials(name) {
    // first letter of the first and last word, ignoring any non-letters
    var words = String(name || '').split(/\s+/).map(function (w) { return w.replace(/[^\p{L}\p{N}]/gu, ''); }).filter(Boolean);
    if (!words.length) return '?';
    var s = words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0];
    return s.toUpperCase();
  }

  // Only plain http(s) links are ever used, never javascript: or data: URLs.
  function safeUrl(u) {
    u = String(u || '').trim();
    return /^https?:\/\/[^\s]+$/i.test(u) ? u : null;
  }
  function waUrl(n) {
    var d = String(n || '').replace(/[^\d]/g, '');
    return d.length >= 7 && d.length <= 15 ? 'https://wa.me/' + d : null;
  }
  function mailUrl(e) {
    e = String(e || '').trim();
    return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e) ? 'mailto:' + e : null;
  }

  function loadAll() {
    if (!configured) return Promise.resolve(FALLBACK);
    return rest('select=*&order=sort_order.asc,created_at.asc').then(function (rows) {
      return rows && rows.length ? rows : FALLBACK;
    }).catch(function (e) { console.warn(e); return FALLBACK; });
  }
  // for live refreshes: resolves to null when the request fails, so a hiccup never wipes the page
  function loadLive() {
    return rest('select=*&order=sort_order.asc,created_at.asc').then(function (rows) {
      return rows && rows.length ? rows : FALLBACK;
    }).catch(function () { return null; });
  }
  function live(fn) { if (configured && typeof window.aagLive === 'function') window.aagLive(fn); }

  // ---------- home grid ----------
  var grid = document.getElementById('teamGrid');
  if (grid) {
    var gridSig = '';
    var drawGrid = function (members) {
      var sig = JSON.stringify(members);
      if (sig === gridSig) return;
      gridSig = sig;
      grid.textContent = '';
      members.forEach(function (m, i) {
        var photo = photoOf(m);
        var media = el('div', { class: 'team-photo' });
        if (photo) media.appendChild(el('img', { src: photo, alt: m.name, loading: 'lazy', decoding: 'async' }));
        else media.appendChild(el('span', { class: 'team-mono', 'aria-hidden': 'true', text: initials(m.name) }));

        var card = el('a', { class: 'team-card', href: hrefOf(m) }, [
          media,
          el('div', { class: 'team-info' }, [
            el('h3', { text: m.name }),
            m.role ? el('span', { class: 'team-role', text: m.role }) : null,
            el('span', { class: 'team-more', i18n: 'team_view', text: t('team_view', 'View profile') })
          ])
        ]);
        card.style.animationDelay = Math.min(i, 8) * 80 + 'ms';
        grid.appendChild(card);
      });
      retranslate();
    };
    loadAll().then(drawGrid);
    live(function () { loadLive().then(function (m) { if (m) drawGrid(m); }); });
  }

  // ---------- member page ----------
  var root = document.getElementById('memberRoot');
  if (root) {
    var slug = (new URLSearchParams(window.location.search).get('slug') || '').toLowerCase();

    var notFound = function () {
      root.textContent = '';
      root.appendChild(el('div', { class: 'wrap' }, [
        el('p', { class: 'tm-state', i18n: 'team_not_found', text: t('team_not_found', "We couldn't find this team member.") })
      ]));
      retranslate();
    };

    if (!/^[a-z0-9-]{1,80}$/.test(slug)) {
      notFound();
    } else if (CUSTOM_PAGES[slug]) {
      window.location.replace(CUSTOM_PAGES[slug]); // e.g. Keith has his own page with projects and prices
    } else {
      var find = configured
        ? rest('select=*&slug=eq.' + encodeURIComponent(slug)).then(function (rows) { return rows[0] || null; })
            .catch(function (e) { console.warn(e); return null; })
        : Promise.resolve(null);
      var shownSig = '';
      var showMember = function (m) {
        if (!m) m = FALLBACK.filter(function (f) { return f.slug === slug; })[0];
        if (!m) { notFound(); return; }
        var sig = JSON.stringify(m);
        if (sig === shownSig) return;
        shownSig = sig;
        renderMember(m);
      };
      find.then(showMember);
      live(function () {
        rest('select=*&slug=eq.' + encodeURIComponent(slug)).then(function (rows) { showMember(rows[0] || null); }).catch(function () { });
      });
    }
  }

  function socialButtons(m) {
    var defs = [
      ['instagram', 'Instagram', 'fab fa-instagram', safeUrl(m.instagram)],
      ['behance', 'Behance', 'fab fa-behance', safeUrl(m.behance)],
      ['linkedin', 'LinkedIn', 'fab fa-linkedin-in', safeUrl(m.linkedin)],
      ['github', 'GitHub', 'fab fa-github', safeUrl(m.github)],
      ['whatsapp', 'WhatsApp', 'fab fa-whatsapp', waUrl(m.whatsapp)],
      ['email', 'Email', 'fas fa-envelope', mailUrl(m.email)]
    ];
    return defs.filter(function (d) { return d[3]; }).map(function (d) {
      var external = d[3].indexOf('mailto:') !== 0;
      var attrs = { class: 'btn ghost-btn', href: d[3] };
      if (external) { attrs.target = '_blank'; attrs.rel = 'noopener noreferrer'; }
      return el('a', attrs, [el('i', { class: d[2], 'aria-hidden': 'true' }), document.createTextNode(' ' + d[1])]);
    });
  }

  function renderMember(m) {
    document.title = m.name + (m.role ? ' — ' + m.role : '') + ' | Authentic Art & Gallery';
    var photo = photoOf(m);
    var portrait = el('div', { class: 'kj-portrait' });
    if (photo) portrait.appendChild(el('img', { src: photo, alt: m.name, decoding: 'async' }));
    else portrait.appendChild(el('span', { class: 'kj-portrait-mono', 'aria-hidden': 'true', text: initials(m.name) }));

    var buttons = socialButtons(m);
    var bio = (m.bio || '').trim();

    var copy = el('div', { class: 'kj-hero-copy' }, [
      el('a', { class: 'kj-back', href: 'team.html' }, [
        document.createTextNode('← '), el('span', { i18n: 'team_back', text: t('team_back', 'Back to our team') })
      ]),
      m.role ? el('div', { class: 'eyebrow' }, [el('span', { text: m.role })]) : null,
      el('h1', { class: 'tm-name', text: m.name }),
      bio ? el('p', { class: 'kj-bio', text: bio }) : null,
      buttons.length ? el('p', { class: 'tm-links-label', i18n: 'team_connect', text: t('team_connect', 'Connect') }) : null,
      buttons.length ? el('div', { class: 'kj-actions' }, buttons) : null
    ]);

    root.textContent = '';
    root.appendChild(el('div', { class: 'wrap kj-hero-grid' }, [copy, portrait]));
    retranslate();
  }
})();
