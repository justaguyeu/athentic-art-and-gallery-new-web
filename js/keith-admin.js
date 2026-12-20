// Keith Joachim admin: sign in, then manage projects (with images), prices and the team.
// Talks to Supabase through the official SDK. Permissions are enforced server-side by
// Row Level Security (supabase/schema.sql); this page is only the friendly front end.
(function () {
  'use strict';

  var cfg = window.KEITH_SUPABASE || {};
  var BUCKET = cfg.bucket || 'keith-projects';
  var MAX_IMAGES = 20;
  var MAX_INPUT_BYTES = 30 * 1024 * 1024; // refuse absurdly large originals before compressing
  var ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];

  function $(id) { return document.getElementById(id); }

  // Tiny DOM builder: text always goes through textContent so entered content is never treated as HTML.
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        if (k === 'text') n.textContent = props[k];
        else if (k === 'class') n.className = props[k];
        else if (k === 'onclick') n.addEventListener('click', props[k]);
        else if (k === 'disabled') { if (props[k]) n.disabled = true; }
        else n.setAttribute(k, props[k]);
      });
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  var toastTimer;
  function toast(msg, isErr) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'ka-toast' + (isErr ? ' err' : '');
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, isErr ? 6000 : 3200);
  }
  function errMsg(e) { return (e && e.message) ? e.message : 'Something went wrong. Please try again.'; }

  // ---------- connection checks ----------
  var configured = !!(cfg.url && cfg.anonKey && !/YOUR-/.test(cfg.url + cfg.anonKey));
  if (!configured) { $('configNotice').hidden = false; return; }
  if (!window.supabase || !window.supabase.createClient) {
    var n = $('configNotice');
    n.textContent = 'Could not load the Supabase library. Check your internet connection and reload.';
    n.hidden = false;
    return;
  }
  var sb = window.supabase.createClient(cfg.url, cfg.anonKey);

  function pubUrl(path, bucket) { return sb.storage.from(bucket || BUCKET).getPublicUrl(path).data.publicUrl; }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  // ---------- image handling ----------
  function toBlob(canvas, type, q) {
    return new Promise(function (resolve) { canvas.toBlob(resolve, type, q); });
  }

  // Shrinks big phone/camera photos before upload (max 2000px, WebP when the browser can).
  async function compressImage(file, maxSide) {
    try {
      var bmp;
      try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
      catch (e) { bmp = await createImageBitmap(file); }
      var max = maxSide || 2000;
      var scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
      var w = Math.max(1, Math.round(bmp.width * scale));
      var h = Math.max(1, Math.round(bmp.height * scale));
      var canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
      if (bmp.close) bmp.close();
      var blob = await toBlob(canvas, 'image/webp', 0.86);
      if (!blob || blob.type !== 'image/webp') {
        blob = await toBlob(canvas, file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88);
      }
      // If "compressing" somehow made it bigger and we did not resize, keep the original.
      if (!blob || (scale === 1 && blob.size > file.size)) return file;
      return blob;
    } catch (e) {
      return file;
    }
  }

  async function uploadImage(file, folder, bucket, maxSide) {
    var blob = await compressImage(file, maxSide);
    var ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
    var path = folder + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
    var res = await sb.storage.from(bucket || BUCKET).upload(path, blob, {
      contentType: blob.type || 'image/jpeg', cacheControl: '31536000', upsert: false
    });
    if (res.error) throw res.error;
    return path;
  }

  function removeFiles(paths, bucket) {
    if (!paths || !paths.length) return Promise.resolve();
    return sb.storage.from(bucket || BUCKET).remove(paths).then(function () { }, function () { }); // best effort
  }

  function validateFiles(fileList) {
    var ok = [];
    Array.prototype.forEach.call(fileList, function (f) {
      if (ALLOWED.indexOf(f.type) === -1) { toast('"' + f.name + '" is not a JPG, PNG or WebP image.', true); return; }
      if (f.size > MAX_INPUT_BYTES) { toast('"' + f.name + '" is too large (max 30 MB).', true); return; }
      ok.push(f);
    });
    return ok;
  }

  // ---------- auth ----------
  var signedInUid = null;

  function showLogin() {
    $('loginView').hidden = false;
    $('appView').hidden = true;
    $('signOutBtn').hidden = true;
  }
  function showApp() {
    $('loginView').hidden = true;
    $('appView').hidden = false;
    $('signOutBtn').hidden = false;
    loadAll();
  }
  function onSession(session) {
    if (session && session.user) {
      if (signedInUid !== session.user.id) { signedInUid = session.user.id; setTimeout(showApp, 0); }
    } else {
      signedInUid = null; showLogin();
    }
  }

  sb.auth.getSession().then(function (r) { onSession(r.data && r.data.session); });
  sb.auth.onAuthStateChange(function (evt, session) { onSession(session); });

  $('loginView').addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = $('loginBtn'), err = $('loginError');
    err.hidden = true; btn.disabled = true; btn.textContent = 'Signing in...';
    sb.auth.signInWithPassword({ email: $('loginEmail').value.trim(), password: $('loginPassword').value })
      .then(function (r) {
        if (r.error) { err.textContent = 'Could not sign in: ' + r.error.message; err.hidden = false; }
        else $('loginPassword').value = '';
      })
      .catch(function (ex) { err.textContent = errMsg(ex); err.hidden = false; })
      .then(function () { btn.disabled = false; btn.textContent = 'Sign in'; });
  });
  $('signOutBtn').addEventListener('click', function () { sb.auth.signOut(); });

  // ---------- tabs ----------
  document.querySelectorAll('.ka-tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      var name = tab.getAttribute('data-tab');
      document.querySelectorAll('.ka-tab').forEach(function (t) {
        t.setAttribute('aria-selected', t === tab ? 'true' : 'false');
      });
      ['projects', 'prices', 'team', 'reviews'].forEach(function (p) { $('tab-' + p).hidden = (p !== name); });
    });
  });

  // ---------- data loading ----------
  var projects = [], prices = [], members = [], reviews = [];

  function loadProjects() {
    return sb.from('keith_projects').select('*')
      .order('sort_order', { ascending: true }).order('created_at', { ascending: false })
      .then(function (r) { if (r.error) throw r.error; projects = r.data || []; renderProjectList(); });
  }
  function loadPrices() {
    return sb.from('keith_prices').select('*')
      .order('sort_order', { ascending: true }).order('created_at', { ascending: true })
      .then(function (r) { if (r.error) throw r.error; prices = r.data || []; renderPriceList(); });
  }
  function loadMembers() {
    return sb.from('team_members').select('*')
      .order('sort_order', { ascending: true }).order('created_at', { ascending: true })
      .then(function (r) { if (r.error) throw r.error; members = r.data || []; renderMemberList(); });
  }
  function loadAll() {
    Promise.all([loadProjects(), loadPrices(), loadMembers(), loadReviews()]).catch(function (e) {
      toast('Could not load data: ' + errMsg(e) + ' (did you run supabase/schema.sql?)', true);
    });
  }

  // Rewrites sort_order to match the new on-screen order.
  function reorder(table, list, idx, dir, reload) {
    var j = idx + dir;
    if (j < 0 || j >= list.length) return;
    var arr = list.slice();
    var tmp = arr[idx]; arr[idx] = arr[j]; arr[j] = tmp;
    var jobs = [];
    arr.forEach(function (row, i) {
      if (row.sort_order !== i) jobs.push(sb.from(table).update({ sort_order: i }).eq('id', row.id));
    });
    Promise.all(jobs).then(function (results) {
      for (var k = 0; k < results.length; k++) if (results[k].error) throw results[k].error;
      return reload();
    }).catch(function (e) { toast(errMsg(e), true); });
  }

  // =====================================================================
  // PROJECTS
  // =====================================================================
  var projectForm = $('projectForm');
  var form = { id: null, original: [], items: [] }; // items: {path} (already saved) or {file, preview} (new)
  var busy = false;

  function setBusy(b, label) {
    busy = b;
    $('projSaveBtn').disabled = b;
    $('projCancelBtn').disabled = b;
    $('projProgress').textContent = b ? (label || 'Saving...') : '';
  }

  function renderProjectList() {
    var box = $('projectList');
    box.textContent = '';
    if (!projects.length) {
      box.appendChild(el('div', { class: 'ka-empty', text: 'No projects yet. Click "Add project" to create the first one.' }));
      return;
    }
    projects.forEach(function (p, i) {
      var imgs = p.images || [];
      box.appendChild(el('div', { class: 'ka-row' }, [
        imgs[0] ? el('img', { class: 'ka-row-thumb', src: pubUrl(imgs[0]), alt: '', loading: 'lazy' }) : el('div', { class: 'ka-row-thumb' }),
        el('div', { class: 'ka-row-main' }, [
          el('b', { text: p.name }),
          el('span', { text: imgs.length + (imgs.length === 1 ? ' image' : ' images') })
        ]),
        el('div', { class: 'ka-row-actions' }, [
          el('button', { class: 'ka-mini', type: 'button', text: '↑', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: function () { reorder('keith_projects', projects, i, -1, loadProjects); } }),
          el('button', { class: 'ka-mini', type: 'button', text: '↓', title: 'Move down', 'aria-label': 'Move down', disabled: i === projects.length - 1, onclick: function () { reorder('keith_projects', projects, i, 1, loadProjects); } }),
          el('button', { class: 'ka-mini', type: 'button', text: 'Edit', onclick: function () { openProjectForm(p); } }),
          el('button', { class: 'ka-mini danger', type: 'button', text: 'Delete', onclick: function () { deleteProject(p); } })
        ])
      ]));
    });
  }

  function renderThumbs() {
    var box = $('projThumbs');
    box.textContent = '';
    form.items.forEach(function (it, i) {
      box.appendChild(el('div', { class: 'ka-thumb' }, [
        el('img', { src: it.path ? pubUrl(it.path) : it.preview, alt: 'Image ' + (i + 1) }),
        i === 0 ? el('span', { class: 'ka-thumb-tag', text: 'Cover' }) : null,
        el('div', { class: 'ka-thumb-bar' }, [
          el('button', { type: 'button', text: '◀', title: 'Move earlier', 'aria-label': 'Move earlier', disabled: i === 0, onclick: function () { moveItem(i, -1); } }),
          el('button', { type: 'button', text: '▶', title: 'Move later', 'aria-label': 'Move later', disabled: i === form.items.length - 1, onclick: function () { moveItem(i, 1); } }),
          el('button', { type: 'button', class: 'danger', text: '✕', title: 'Remove', 'aria-label': 'Remove image', onclick: function () { removeItem(i); } })
        ])
      ]));
    });
  }

  function moveItem(i, dir) {
    var j = i + dir;
    if (j < 0 || j >= form.items.length) return;
    var t = form.items[i]; form.items[i] = form.items[j]; form.items[j] = t;
    renderThumbs();
  }
  function removeItem(i) {
    var it = form.items[i];
    if (it && it.preview) URL.revokeObjectURL(it.preview);
    form.items.splice(i, 1);
    renderThumbs();
  }

  function addFiles(fileList) {
    var files = validateFiles(fileList);
    var room = MAX_IMAGES - form.items.length;
    if (files.length > room) { toast('A project can have up to ' + MAX_IMAGES + ' images.', true); files = files.slice(0, Math.max(0, room)); }
    files.forEach(function (f) { form.items.push({ file: f, preview: URL.createObjectURL(f) }); });
    renderThumbs();
  }

  function openProjectForm(p) {
    form.items.forEach(function (it) { if (it.preview) URL.revokeObjectURL(it.preview); });
    form = { id: p ? p.id : null, original: p ? (p.images || []).slice() : [], items: [] };
    form.items = form.original.map(function (path) { return { path: path }; });
    $('projectFormTitle').textContent = p ? 'Edit project' : 'New project';
    $('projName').value = p ? p.name : '';
    $('projDesc').value = p ? (p.description || '') : '';
    $('projProgress').textContent = '';
    renderThumbs();
    projectForm.hidden = false;
    projectForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('projName').focus();
  }

  function closeProjectForm() {
    form.items.forEach(function (it) { if (it.preview) URL.revokeObjectURL(it.preview); });
    form = { id: null, original: [], items: [] };
    projectForm.hidden = true;
    projectForm.reset();
    $('projThumbs').textContent = '';
  }

  $('addProjectBtn').addEventListener('click', function () { openProjectForm(null); });
  $('projCancelBtn').addEventListener('click', closeProjectForm);

  var projFiles = $('projFiles'), projDrop = $('projDrop');
  projFiles.addEventListener('change', function () { addFiles(projFiles.files); projFiles.value = ''; });
  ['dragenter', 'dragover'].forEach(function (ev) {
    projDrop.addEventListener(ev, function (e) { e.preventDefault(); projDrop.classList.add('over'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    projDrop.addEventListener(ev, function (e) { e.preventDefault(); projDrop.classList.remove('over'); });
  });
  projDrop.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files); });

  projectForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (busy) return;
    var name = $('projName').value.trim();
    if (!name) { toast('Please enter a project name.', true); return; }
    if (!form.items.length) { toast('Add at least one image.', true); return; }

    setBusy(true, 'Saving...');
    var uploaded = [];
    try {
      var id = form.id || uuid();
      var newTotal = form.items.filter(function (it) { return it.file; }).length;
      var done = 0, finalPaths = [];
      for (var i = 0; i < form.items.length; i++) {
        var it = form.items[i];
        if (it.path) { finalPaths.push(it.path); continue; }
        done++;
        $('projProgress').textContent = 'Uploading image ' + done + ' of ' + newTotal + '...';
        var path = await uploadImage(it.file, 'projects/' + id);
        uploaded.push(path);
        finalPaths.push(path);
      }
      $('projProgress').textContent = 'Saving...';
      var row = { name: name, description: $('projDesc').value.trim(), images: finalPaths };
      var res;
      if (form.id) {
        res = await sb.from('keith_projects').update(row).eq('id', form.id).select();
      } else {
        row.id = id;
        row.sort_order = projects.length ? Math.min.apply(null, projects.map(function (p) { return p.sort_order; })) - 1 : 0; // newest first
        res = await sb.from('keith_projects').insert(row).select();
      }
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) throw new Error('Nothing was saved. Please sign in again and retry.');

      var removed = form.original.filter(function (p) { return finalPaths.indexOf(p) === -1; });
      await removeFiles(removed);
      toast('Project saved.');
      closeProjectForm();
      await loadProjects();
    } catch (err) {
      await removeFiles(uploaded); // don't leave orphan uploads behind
      toast('Could not save project: ' + errMsg(err), true);
    } finally {
      setBusy(false);
    }
  });

  async function deleteProject(p) {
    if (!window.confirm('Delete "' + p.name + '" and all its images? This cannot be undone.')) return;
    try {
      var res = await sb.from('keith_projects').delete().eq('id', p.id).select();
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) throw new Error('Nothing was deleted. Please sign in again and retry.');
      await removeFiles(p.images || []);
      toast('Project deleted.');
      await loadProjects();
    } catch (err) {
      toast('Could not delete: ' + errMsg(err), true);
    }
  }

  // =====================================================================
  // PRICES
  // =====================================================================
  var priceForm = $('priceForm');
  var editingPriceId = null;

  function renderPriceList() {
    var box = $('priceList');
    box.textContent = '';
    if (!prices.length) {
      box.appendChild(el('div', { class: 'ka-empty', text: 'No prices yet. Click "Add package" to list the first one.' }));
      return;
    }
    prices.forEach(function (p, i) {
      box.appendChild(el('div', { class: 'ka-row' }, [
        el('div', { class: 'ka-row-main' }, [
          el('b', { text: p.title }),
          el('span', { text: p.price })
        ]),
        el('div', { class: 'ka-row-actions' }, [
          el('button', { class: 'ka-mini', type: 'button', text: '↑', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: function () { reorder('keith_prices', prices, i, -1, loadPrices); } }),
          el('button', { class: 'ka-mini', type: 'button', text: '↓', title: 'Move down', 'aria-label': 'Move down', disabled: i === prices.length - 1, onclick: function () { reorder('keith_prices', prices, i, 1, loadPrices); } }),
          el('button', { class: 'ka-mini', type: 'button', text: 'Edit', onclick: function () { openPriceForm(p); } }),
          el('button', { class: 'ka-mini danger', type: 'button', text: 'Delete', onclick: function () { deletePrice(p); } })
        ])
      ]));
    });
  }

  function openPriceForm(p) {
    editingPriceId = p ? p.id : null;
    $('priceFormTitle').textContent = p ? 'Edit package' : 'New package';
    $('priceTitle').value = p ? p.title : '';
    $('priceValue').value = p ? p.price : '';
    $('priceDesc').value = p ? (p.description || '') : '';
    $('priceFeatures').value = p ? (p.features || []).join('\n') : '';
    priceForm.hidden = false;
    priceForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('priceTitle').focus();
  }
  function closePriceForm() { editingPriceId = null; priceForm.hidden = true; priceForm.reset(); }

  $('addPriceBtn').addEventListener('click', function () { openPriceForm(null); });
  $('priceCancelBtn').addEventListener('click', closePriceForm);

  priceForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    var btn = $('priceSaveBtn');
    var title = $('priceTitle').value.trim(), price = $('priceValue').value.trim();
    if (!title || !price) { toast('Please enter a package name and a price.', true); return; }
    var row = {
      title: title,
      price: price,
      description: $('priceDesc').value.trim(),
      features: $('priceFeatures').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean)
    };
    btn.disabled = true;
    try {
      var res;
      if (editingPriceId) {
        res = await sb.from('keith_prices').update(row).eq('id', editingPriceId).select();
      } else {
        row.sort_order = prices.length ? Math.max.apply(null, prices.map(function (p) { return p.sort_order; })) + 1 : 0;
        res = await sb.from('keith_prices').insert(row).select();
      }
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) throw new Error('Nothing was saved. Please sign in again and retry.');
      toast('Package saved.');
      closePriceForm();
      await loadPrices();
    } catch (err) {
      toast('Could not save package: ' + errMsg(err), true);
    } finally {
      btn.disabled = false;
    }
  });

  async function deletePrice(p) {
    if (!window.confirm('Delete the "' + p.title + '" package?')) return;
    try {
      var res = await sb.from('keith_prices').delete().eq('id', p.id).select();
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) throw new Error('Nothing was deleted. Please sign in again and retry.');
      toast('Package deleted.');
      await loadPrices();
    } catch (err) {
      toast('Could not delete: ' + errMsg(err), true);
    }
  }

  // =====================================================================
  // TEAM
  // =====================================================================
  var FOUNDER_SLUG = 'keith-joachim'; // his row can't be deleted (the database enforces this too)
  var memberForm = $('memberForm');
  var editingMember = null;     // the row being edited, or null when adding
  var pendingPhoto = null;      // File chosen but not saved yet
  var pendingPreview = null;    // object URL for it
  var removePhoto = false;
  var LINK_FIELDS = ['instagram', 'behance', 'linkedin', 'github'];

  function slugify(name) {
    var base = String(name).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'member';
    var slug = base, n = 2;
    var taken = members.map(function (m) { return m.slug; });
    while (taken.indexOf(slug) !== -1) { slug = base + '-' + n++; }
    return slug;
  }

  function renderMemberList() {
    var box = $('memberList');
    box.textContent = '';
    if (!members.length) {
      box.appendChild(el('div', { class: 'ka-empty', text: 'No team members yet. Run supabase/schema.sql to add the starting team.' }));
      return;
    }
    members.forEach(function (m, i) {
      var founder = m.slug === FOUNDER_SLUG;
      box.appendChild(el('div', { class: 'ka-row' }, [
        m.photo_path ? el('img', { class: 'ka-row-thumb', src: pubUrl(m.photo_path), alt: '', loading: 'lazy' }) : el('div', { class: 'ka-row-thumb' }),
        el('div', { class: 'ka-row-main' }, [
          el('b', { text: m.name }),
          el('span', { text: m.role || 'No role set' })
        ]),
        el('div', { class: 'ka-row-actions' }, [
          el('button', { class: 'ka-mini', type: 'button', text: '\u2191', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: function () { reorder('team_members', members, i, -1, loadMembers); } }),
          el('button', { class: 'ka-mini', type: 'button', text: '\u2193', title: 'Move down', 'aria-label': 'Move down', disabled: i === members.length - 1, onclick: function () { reorder('team_members', members, i, 1, loadMembers); } }),
          el('button', { class: 'ka-mini', type: 'button', text: 'Edit', onclick: function () { openMemberForm(m); } }),
          el('button', { class: 'ka-mini danger', type: 'button', text: 'Delete', disabled: founder, title: founder ? 'The founder cannot be deleted' : '', onclick: function () { deleteMember(m); } })
        ])
      ]));
    });
  }

  function showPhotoPreview(src) {
    var img = $('memPhotoPrev');
    if (src) { img.src = src; img.hidden = false; } else { img.removeAttribute('src'); img.hidden = true; }
    $('memPhotoRemove').hidden = !src;
  }
  function dropPendingPreview() {
    if (pendingPreview) { URL.revokeObjectURL(pendingPreview); pendingPreview = null; }
    pendingPhoto = null; removePhoto = false;
  }

  function openMemberForm(m) {
    dropPendingPreview();
    editingMember = m || null;
    $('memberFormTitle').textContent = m ? 'Edit ' + m.name : 'New member';
    $('memName').value = m ? m.name : '';
    $('memRole').value = m ? (m.role || '') : '';
    $('memBio').value = m ? (m.bio || '') : '';
    LINK_FIELDS.forEach(function (k) { $('mem' + k.charAt(0).toUpperCase() + k.slice(1)).value = m ? (m[k] || '') : ''; });
    $('memWhatsapp').value = m ? (m.whatsapp || '') : '';
    $('memEmail').value = m ? (m.email || '') : '';
    showPhotoPreview(m && m.photo_path ? pubUrl(m.photo_path) : null);
    memberForm.hidden = false;
    memberForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('memName').focus();
  }
  function closeMemberForm() {
    dropPendingPreview();
    editingMember = null;
    memberForm.hidden = true;
    memberForm.reset();
    showPhotoPreview(null);
  }

  $('addMemberBtn').addEventListener('click', function () { openMemberForm(null); });
  $('memCancelBtn').addEventListener('click', closeMemberForm);

  $('memFile').addEventListener('change', function () {
    var files = validateFiles($('memFile').files);
    $('memFile').value = '';
    if (!files.length) return;
    if (pendingPreview) URL.revokeObjectURL(pendingPreview);
    pendingPhoto = files[0];
    pendingPreview = URL.createObjectURL(pendingPhoto);
    removePhoto = false;
    showPhotoPreview(pendingPreview);
  });
  $('memPhotoRemove').addEventListener('click', function () {
    if (pendingPreview) { URL.revokeObjectURL(pendingPreview); pendingPreview = null; }
    pendingPhoto = null;
    removePhoto = true;
    showPhotoPreview(null);
  });

  function cleanLink(value, label) {
    value = value.trim();
    if (!value) return null;
    if (!/^https?:\/\/[^\s]+$/i.test(value)) throw new Error(label + ' must be a full link starting with https://');
    return value;
  }

  memberForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    var btn = $('memSaveBtn');
    var name = $('memName').value.trim();
    if (!name) { toast('Please enter a name.', true); return; }

    var row, newPath = null;
    try {
      row = {
        name: name,
        role: $('memRole').value.trim(),
        bio: $('memBio').value.trim(),
        instagram: cleanLink($('memInstagram').value, 'Instagram'),
        behance: cleanLink($('memBehance').value, 'Behance'),
        linkedin: cleanLink($('memLinkedin').value, 'LinkedIn'),
        github: cleanLink($('memGithub').value, 'GitHub'),
        whatsapp: null,
        email: null
      };
      var wa = $('memWhatsapp').value.replace(/[^\d]/g, '');
      if (wa) {
        if (wa.length < 7 || wa.length > 15) throw new Error('WhatsApp number should be 7 to 15 digits, with the country code.');
        row.whatsapp = wa;
      }
      var mail = $('memEmail').value.trim();
      if (mail) {
        if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(mail)) throw new Error('That email address does not look right.');
        row.email = mail;
      }
    } catch (v) { toast(v.message, true); return; }

    btn.disabled = true; btn.textContent = 'Saving...';
    try {
      var oldPhoto = editingMember ? (editingMember.photo_path || null) : null;
      row.photo_path = oldPhoto;
      if (pendingPhoto) { newPath = await uploadImage(pendingPhoto, 'team'); row.photo_path = newPath; }
      else if (removePhoto) row.photo_path = null;

      var res;
      if (editingMember) {
        res = await sb.from('team_members').update(row).eq('id', editingMember.id).select();
      } else {
        row.slug = slugify(name);
        row.sort_order = members.length ? Math.max.apply(null, members.map(function (m) { return m.sort_order; })) + 1 : 0;
        res = await sb.from('team_members').insert(row).select();
      }
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) throw new Error('Nothing was saved. Please sign in again and retry.');

      if (oldPhoto && oldPhoto !== row.photo_path) await removeFiles([oldPhoto]);
      toast('Team member saved.');
      closeMemberForm();
      await loadMembers();
    } catch (err) {
      if (newPath) await removeFiles([newPath]);
      toast('Could not save member: ' + errMsg(err), true);
    } finally {
      btn.disabled = false; btn.textContent = 'Save member';
    }
  });

  async function deleteMember(m) {
    if (m.slug === FOUNDER_SLUG) return;
    if (!window.confirm('Remove ' + m.name + ' from the team? Their page will stop working.')) return;
    try {
      var res = await sb.from('team_members').delete().eq('id', m.id).select();
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) throw new Error('Nothing was deleted. Please sign in again and retry.');
      if (m.photo_path) await removeFiles([m.photo_path]);
      toast('Member removed.');
      await loadMembers();
    } catch (err) {
      toast('Could not delete: ' + errMsg(err), true);
    }
  }

  // ---------- reviews (home page "What Clients Say") ----------
  var RV_BUCKET = 'testimonial-photos';
  var rvFilter = 'all', editingReview = null, rvPendingPhoto = null, rvPendingPreview = null, rvRemovePhoto = false, rvRating = 5;

  function loadReviews() {
    return sb.from('testimonials').select('*').order('created_at', { ascending: false })
      .then(function (r) { if (r.error) throw r.error; reviews = r.data || []; renderReviewList(); });
  }
  function rvPhotoSrc(r) {
    if (r.photo_path) return pubUrl(r.photo_path, RV_BUCKET);
    if (r.photo_url && /^(images\/|https:\/\/)/.test(r.photo_url)) return r.photo_url;
    return '';
  }
  function stars(n) { var v = Math.max(0, Math.min(5, n | 0)); return '★'.repeat(v) + '☆'.repeat(5 - v); }
  function renderReviewList() {
    var box = $('reviewList');
    box.textContent = '';
    var pending = reviews.filter(function (r) { return r.status === 'pending'; }).length;
    var badge = $('rvPendingBadge');
    badge.textContent = pending ? ' (' + pending + ')' : '';
    var list = reviews.filter(function (r) {
      return rvFilter === 'all' || (rvFilter === 'pending' ? r.status === 'pending' : r.status === 'approved');
    });
    document.querySelectorAll('[data-rvfilter]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-rvfilter') === rvFilter ? 'true' : 'false');
    });
    if (!list.length) {
      box.appendChild(el('div', { class: 'ka-empty', text: reviews.length ? 'No reviews in this view.' : 'No reviews yet. Run supabase/schema.sql, then reviews from visitors will show up here.' }));
      return;
    }
    list.forEach(function (r) {
      var src = rvPhotoSrc(r);
      var msg = r.message.length > 140 ? r.message.slice(0, 140) + '…' : r.message;
      var pend = r.status === 'pending';
      box.appendChild(el('div', { class: 'ka-row' }, [
        src ? el('img', { class: 'ka-row-thumb rv-thumb', src: src, alt: '', loading: 'lazy' }) : el('div', { class: 'ka-row-thumb rv-thumb' }),
        el('div', { class: 'ka-row-main' }, [
          el('b', { text: r.name + (r.company ? ' · ' + r.company : '') }),
          el('span', { text: stars(r.rating) + '  ' + new Date(r.created_at).toLocaleDateString() }),
          el('span', { class: 'rv-msg', text: msg })
        ]),
        el('span', { class: 'rv-pill ' + (pend ? 'pending' : 'live'), text: pend ? 'Pending' : 'Published' }),
        el('div', { class: 'ka-row-actions' }, [
          el('button', { class: 'ka-mini', type: 'button', text: pend ? 'Approve' : 'Unpublish', onclick: function () { setReviewStatus(r, pend ? 'approved' : 'pending'); } }),
          el('button', { class: 'ka-mini', type: 'button', text: 'Edit', onclick: function () { openReviewForm(r); } }),
          el('button', { class: 'ka-mini danger', type: 'button', text: 'Delete', onclick: function () { deleteReview(r); } })
        ])
      ]));
    });
  }
  async function setReviewStatus(r, status) {
    try {
      var res = await sb.from('testimonials').update({ status: status }).eq('id', r.id).select();
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) throw new Error('Nothing was changed. Please sign in again and retry.');
      toast(status === 'approved' ? 'Review published.' : 'Review hidden from the site.');
      await loadReviews();
    } catch (e) { toast('Could not update: ' + errMsg(e), true); }
  }
  function setRvRating(v) {
    rvRating = v;
    document.querySelectorAll('#rvfStars .rv-star').forEach(function (b) {
      var on = +b.getAttribute('data-v') <= v;
      b.classList.toggle('on', on); b.setAttribute('aria-checked', +b.getAttribute('data-v') === v ? 'true' : 'false');
    });
  }
  function showRvPhoto(src) {
    var img = $('rvfPhotoPrev');
    if (src) { img.src = src; img.hidden = false; } else { img.removeAttribute('src'); img.hidden = true; }
    $('rvfPhotoRemove').hidden = !src;
  }
  function dropRvPending() {
    if (rvPendingPreview) { URL.revokeObjectURL(rvPendingPreview); rvPendingPreview = null; }
    rvPendingPhoto = null; rvRemovePhoto = false; $('rvfFile').value = '';
  }
  function openReviewForm(r) {
    dropRvPending();
    editingReview = r || null;
    $('reviewFormTitle').textContent = r ? 'Edit review' : 'New review';
    $('rvfName').value = r ? r.name : '';
    $('rvfCompany').value = r ? (r.company || '') : '';
    $('rvfMessage').value = r ? r.message : '';
    $('rvfStatus').value = r ? r.status : 'approved';
    setRvRating(r ? r.rating : 5);
    showRvPhoto(r ? rvPhotoSrc(r) : '');
    $('reviewForm').hidden = false;
    $('reviewForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('rvfName').focus();
  }
  function closeReviewForm() { dropRvPending(); editingReview = null; $('reviewForm').hidden = true; }
  async function deleteReview(r) {
    if (!window.confirm('Delete the review from ' + r.name + '? This cannot be undone.')) return;
    try {
      var res = await sb.from('testimonials').delete().eq('id', r.id).select();
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) throw new Error('Nothing was deleted. Please sign in again and retry.');
      if (r.photo_path) await removeFiles([r.photo_path], RV_BUCKET);
      toast('Review deleted.');
      await loadReviews();
    } catch (e) { toast('Could not delete: ' + errMsg(e), true); }
  }

  // new visitor reviews show up here on their own (no refresh needed)
  setInterval(function () {
    if (!document.hidden && !$('appView').hidden) loadReviews().catch(function () { });
  }, 8000);

  var reviewUrl = new URL('review.html', window.location.href).href;
  $('rvLink').value = reviewUrl;
  $('rvOpen').href = reviewUrl;
  $('rvLink').addEventListener('focus', function () { this.select(); });
  $('rvCopy').addEventListener('click', function () {
    var done = function () { toast('Link copied. Send it to your clients.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(reviewUrl).then(done, function () { $('rvLink').select(); toast('Press Ctrl+C to copy the link.'); });
    else { $('rvLink').select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Press Ctrl+C to copy the link.'); } }
  });
  $('addReviewBtn').addEventListener('click', function () { openReviewForm(null); });
  $('rvfCancel').addEventListener('click', closeReviewForm);
  $('rvfStars').addEventListener('click', function (e) {
    var b = e.target.closest('.rv-star'); if (b) setRvRating(+b.getAttribute('data-v'));
  });
  document.querySelectorAll('[data-rvfilter]').forEach(function (b) {
    b.addEventListener('click', function () { rvFilter = b.getAttribute('data-rvfilter'); renderReviewList(); });
  });
  $('rvfFile').addEventListener('change', function () {
    var ok = validateFiles(this.files);
    if (!ok.length) { this.value = ''; return; }
    if (rvPendingPreview) URL.revokeObjectURL(rvPendingPreview);
    rvPendingPhoto = ok[0]; rvRemovePhoto = false;
    rvPendingPreview = URL.createObjectURL(ok[0]);
    showRvPhoto(rvPendingPreview);
  });
  $('rvfPhotoRemove').addEventListener('click', function () {
    if (rvPendingPreview) { URL.revokeObjectURL(rvPendingPreview); rvPendingPreview = null; }
    rvPendingPhoto = null; rvRemovePhoto = true; $('rvfFile').value = ''; showRvPhoto('');
  });
  $('reviewForm').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var name = $('rvfName').value.trim(), company = $('rvfCompany').value.trim(), message = $('rvfMessage').value.trim();
    if (!name) return toast('Please enter a name.', true);
    if (message.length < 10) return toast('The review needs at least 10 characters.', true);
    if (message.length > 1000) return toast('The review is too long (max 1000 characters).', true);
    var btn = $('rvfSave'); btn.disabled = true; btn.textContent = 'Saving...';
    var newPath = null;
    try {
      var row = { name: name, company: company, rating: rvRating, message: message, status: $('rvfStatus').value };
      var oldPath = editingReview ? editingReview.photo_path : null;
      if (rvPendingPhoto) {
        newPath = await uploadImage(rvPendingPhoto, 'photos', RV_BUCKET, 480);
        row.photo_path = newPath; row.photo_url = null;
      } else if (rvRemovePhoto) { row.photo_path = null; row.photo_url = null; }
      var res = editingReview
        ? await sb.from('testimonials').update(row).eq('id', editingReview.id).select()
        : await sb.from('testimonials').insert(row).select();
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) throw new Error('Nothing was saved. Please sign in again and retry.');
      if (oldPath && (rvPendingPhoto || rvRemovePhoto)) await removeFiles([oldPath], RV_BUCKET);
      toast('Review saved.');
      closeReviewForm();
      await loadReviews();
    } catch (e) {
      if (newPath) await removeFiles([newPath], RV_BUCKET);
      toast('Could not save: ' + errMsg(e), true);
    } finally { btn.disabled = false; btn.textContent = 'Save review'; }
  });
})();
