// Keith Joachim admin: sign in, then manage projects (with images), prices and the profile.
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

  function pubUrl(path) { return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl; }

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
  async function compressImage(file) {
    try {
      var bmp;
      try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
      catch (e) { bmp = await createImageBitmap(file); }
      var max = 2000;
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

  async function uploadImage(file, folder) {
    var blob = await compressImage(file);
    var ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
    var path = folder + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
    var res = await sb.storage.from(BUCKET).upload(path, blob, {
      contentType: blob.type || 'image/jpeg', cacheControl: '31536000', upsert: false
    });
    if (res.error) throw res.error;
    return path;
  }

  function removeFiles(paths) {
    if (!paths || !paths.length) return Promise.resolve();
    return sb.storage.from(BUCKET).remove(paths).then(function () { }, function () { }); // best effort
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
      ['projects', 'prices', 'profile'].forEach(function (p) { $('tab-' + p).hidden = (p !== name); });
    });
  });

  // ---------- data loading ----------
  var projects = [], prices = [], profile = { bio: '', photo_path: null };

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
  function loadProfile() {
    return sb.from('keith_profile').select('*').eq('id', 1).maybeSingle()
      .then(function (r) { if (r.error) throw r.error; profile = r.data || { bio: '', photo_path: null }; renderProfile(); });
  }
  function loadAll() {
    Promise.all([loadProjects(), loadPrices(), loadProfile()]).catch(function (e) {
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
  // PROFILE (bio + portrait)
  // =====================================================================
  var pendingPhoto = null;      // File chosen but not saved yet
  var pendingPreview = null;    // object URL for it
  var removePhoto = false;

  function showPhotoPreview(src) {
    var img = $('profPhotoPrev');
    if (src) { img.src = src; img.hidden = false; } else { img.removeAttribute('src'); img.hidden = true; }
    $('profPhotoRemove').hidden = !src;
  }

  function renderProfile() {
    $('profBio').value = profile.bio || '';
    pendingPhoto = null; removePhoto = false;
    if (pendingPreview) { URL.revokeObjectURL(pendingPreview); pendingPreview = null; }
    showPhotoPreview(profile.photo_path ? pubUrl(profile.photo_path) : null);
  }

  $('profFile').addEventListener('change', function () {
    var files = validateFiles($('profFile').files);
    $('profFile').value = '';
    if (!files.length) return;
    if (pendingPreview) URL.revokeObjectURL(pendingPreview);
    pendingPhoto = files[0];
    pendingPreview = URL.createObjectURL(pendingPhoto);
    removePhoto = false;
    showPhotoPreview(pendingPreview);
  });

  $('profPhotoRemove').addEventListener('click', function () {
    pendingPhoto = null;
    if (pendingPreview) { URL.revokeObjectURL(pendingPreview); pendingPreview = null; }
    removePhoto = true;
    showPhotoPreview(null);
  });

  $('profileForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    var btn = $('profSaveBtn');
    btn.disabled = true; btn.textContent = 'Saving...';
    var newPath = null;
    try {
      var photoPath = profile.photo_path || null;
      if (pendingPhoto) { newPath = await uploadImage(pendingPhoto, 'profile'); photoPath = newPath; }
      else if (removePhoto) photoPath = null;

      var res = await sb.from('keith_profile').upsert({
        id: 1, bio: $('profBio').value.trim(), photo_path: photoPath, updated_at: new Date().toISOString()
      }).select();
      if (res.error) throw res.error;
      if (!res.data || !res.data.length) throw new Error('Nothing was saved. Please sign in again and retry.');

      if (profile.photo_path && profile.photo_path !== photoPath) await removeFiles([profile.photo_path]);
      toast('Profile saved.');
      await loadProfile();
    } catch (err) {
      if (newPath) await removeFiles([newPath]);
      toast('Could not save profile: ' + errMsg(err), true);
    } finally {
      btn.disabled = false; btn.textContent = 'Save profile';
    }
  });
})();
