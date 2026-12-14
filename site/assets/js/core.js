/* PDF Tools Studio — shared browser-only PDF engine.
   One engine drives every tool page via <body data-tool="...">. */
(function () {
  'use strict';

  var PDFLib = window.PDFLib;
  var Store = window.SmallStore;
  var Toast = window.SmallToast || function (m) { if (window.console) console.log(m); };
  var MAX_FILE = 25 * 1024 * 1024;
  var MAX_TOTAL = 50 * 1024 * 1024;

  var CFG = {
    compress: { multiple: false, min: 1, accept: '.pdf,application/pdf', run: 'Compress PDF', name: 'compressed.pdf', mime: 'application/pdf', lib: true },
    merge: { multiple: true, min: 2, accept: '.pdf,application/pdf', run: 'Merge PDFs', name: 'merged.pdf', mime: 'application/pdf', lib: true },
    split: { multiple: false, min: 1, accept: '.pdf,application/pdf', run: 'Extract pages', name: 'split-pages.pdf', mime: 'application/pdf', lib: true },
    rotate: { multiple: false, min: 1, accept: '.pdf,application/pdf', run: 'Rotate PDF', name: 'rotated.pdf', mime: 'application/pdf', lib: true },
    'jpg-to-pdf': { multiple: true, min: 1, accept: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp', run: 'Create PDF', name: 'images-to-pdf.pdf', mime: 'application/pdf', lib: true },
    'pdf-to-jpg': { multiple: false, min: 1, accept: '.pdf,application/pdf', run: 'Export PNG', name: 'pdf-page-1.png', mime: 'image/png', lib: false }
  };

  var S = {
    tool: '',
    files: [],
    busy: false,
    canvas: null,
    dragIndex: -1,
    result: null,
    seq: 0
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function uid() { S.seq += 1; return 'f' + Date.now() + '-' + S.seq; }
  function fmtSize(n) {
    n = Number(n) || 0;
    return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function isPDF(file) { return /\.pdf$/i.test(file.name) || file.type === 'application/pdf'; }

  function bytesOf(file) {
    return file.arrayBuffer().then(function (buf) { return new Uint8Array(buf); });
  }

  function parseRange(input, total) {
    var out = [];
    var seen = {};
    function push(n) {
      if (!isFinite(n)) return;
      var i = Math.floor(n);
      if (i < 1) i = 1;
      if (i > total) i = total;
      if (i >= 1 && i <= total && !seen[i]) { seen[i] = true; out.push(i - 1); }
    }
    var raw = String(input || '').trim().toLowerCase();
    if (!raw || raw === 'all' || raw === 'all pages') {
      for (var a = 1; a <= total; a++) push(a);
      return out;
    }
    raw.split(',').forEach(function (part) {
      var p = part.trim();
      if (!p) return;
      var m = p.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) {
        var from = parseInt(m[1], 10), to = parseInt(m[2], 10);
        if (from > to) { var t = from; from = to; to = t; }
        for (var i = from; i <= to; i++) push(i);
        return;
      }
      var openEnd = p.match(/^(\d+)\s*-$/);
      if (openEnd) {
        for (var j = parseInt(openEnd[1], 10); j <= total; j++) push(j);
        return;
      }
      var openStart = p.match(/^-\s*(\d+)$/);
      if (openStart) {
        for (var k = 1; k <= parseInt(openStart[1], 10); k++) push(k);
        return;
      }
      if (/^\d+$/.test(p)) push(parseInt(p, 10));
    });
    return out.sort(function (x, y) { return x - y; });
  }

  function setProgress(v) {
    var fill = $('#progress-fill');
    var wrap = $('#progress-wrap');
    if (wrap) wrap.hidden = false;
    if (fill) fill.style.width = Math.max(0, Math.min(100, v)) + '%';
    if (v >= 100 && wrap) setTimeout(function () { wrap.hidden = true; }, 700);
  }

  function showErrors(list) {
    var box = $('#file-errors');
    if (!box) return;
    var errors = list.filter(Boolean);
    box.innerHTML = errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('');
    box.hidden = errors.length === 0;
  }

  function removeFile(id, reason) {
    S.files = S.files.filter(function (f) { return f.id !== id; });
    renderFiles();
    if (reason) showErrors([reason]);
    refreshPreview();
  }

  function inspect(item) {
    var self = item;
    if (item.kind === 'pdf') {
      item.file.slice(0, 5).arrayBuffer().then(function (buf) {
        var head = '';
        try { head = new TextDecoder().decode(new Uint8Array(buf)); } catch (e) { head = String.fromCharCode.apply(null, new Uint8Array(buf)); }
        if (head.indexOf('%PDF') !== 0) {
          removeFile(self.id, self.name + ': this file is not a valid PDF (missing %PDF header).');
          return null;
        }
        if (!PDFLib) { self.pages = '—'; renderFiles(); return null; }
        return bytesOf(self.file).then(function (bytes) {
          return PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
        }).then(function (doc) {
          self.pages = doc.getPageCount();
          renderFiles();
        }).catch(function () { self.pages = '—'; renderFiles(); });
      }).catch(function () {
        removeFile(self.id, self.name + ': unable to read this file.');
      });
    } else {
      var url = URL.createObjectURL(item.file);
      var img = new Image();
      img.onload = function () {
        item.meta = img.naturalWidth + '×' + img.naturalHeight;
        URL.revokeObjectURL(url);
        renderFiles();
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        removeFile(item.id, item.name + ': this image could not be decoded.');
      };
      img.src = url;
    }
  }

  function addFiles(fileList) {
    var cfg = CFG[S.tool];
    if (!cfg) return;
    var incoming = Array.prototype.slice.call(fileList || []);
    if (!incoming.length) return;
    var errors = [];
    var total = S.files.reduce(function (n, f) { return n + f.size; }, 0);

    if (!cfg.multiple && (S.files.length > 0 || incoming.length > 1)) {
      errors.push('This tool works on one file at a time. Extra files were skipped.');
      incoming = S.files.length ? [] : incoming.slice(0, 1);
    }

    incoming.forEach(function (file) {
      if (file.size > MAX_FILE) { errors.push(file.name + ': exceeds the 25 MB per-file limit.'); return; }
      if (total + file.size > MAX_TOTAL) { errors.push(file.name + ': total batch exceeds the 50 MB limit.'); return; }
      if (S.tool === 'jpg-to-pdf' && !/^image\/(jpeg|png|webp)$/.test(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
        errors.push(file.name + ': only JPG, PNG and WebP images are supported.');
        return;
      }
      if (S.tool !== 'jpg-to-pdf' && !isPDF(file)) {
        errors.push(file.name + ': only PDF files are supported here.');
        return;
      }
      total += file.size;
      var item = { id: uid(), file: file, name: file.name, size: file.size, kind: isPDF(file) ? 'pdf' : 'image', pages: isPDF(file) ? null : 1, meta: '' };
      S.files.push(item);
      inspect(item);
    });

    renderFiles();
    showErrors(errors);
    refreshPreview();
    updateUsageUI();
  }

  function renderFiles() {
    var list = $('#file-list');
    if (!list) return;
    var cfg = CFG[S.tool];
    if (!S.files.length) {
      list.innerHTML = '<p class="empty-hint">No files added yet. Drop files above or click the upload area.</p>';
      return;
    }
    list.innerHTML = S.files.map(function (f, i) {
      var pages = f.kind === 'pdf' ? (f.pages === null ? 'reading…' : f.pages + (f.pages === 1 ? ' page' : ' pages')) : (f.meta || 'image');
      var movable = cfg.multiple && S.files.length > 1;
      return '<div class="file-item" draggable="' + (movable ? 'true' : 'false') + '" data-id="' + f.id + '">' +
        '<div class="file-order">' + (i + 1) + '</div>' +
        '<div class="file-info"><strong>' + esc(f.name) + '</strong><span>' + fmtSize(f.size) + ' · ' + esc(pages) + '</span></div>' +
        '<div class="file-actions">' +
        (movable ? '<button type="button" class="mini-btn" data-file-action="up" data-id="' + f.id + '" aria-label="Move up">↑</button>' +
          '<button type="button" class="mini-btn" data-file-action="down" data-id="' + f.id + '" aria-label="Move down">↓</button>' : '') +
        '<button type="button" class="mini-btn danger" data-file-action="remove" data-id="' + f.id + '" aria-label="Remove file">×</button>' +
        '</div></div>';
    }).join('');
    var count = $('#file-count');
    if (count) count.textContent = S.files.length + (S.files.length === 1 ? ' file ready' : ' files ready');
    document.dispatchEvent(new Event('pdf-files-changed'));
  }

  function moveFile(id, dir) {
    var i = S.files.findIndex(function (f) { return f.id === id; });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= S.files.length) return;
    var tmp = S.files[i]; S.files[i] = S.files[j]; S.files[j] = tmp;
    renderFiles();
    refreshPreview();
  }

  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
  }

  function canvasToBlob(canvas) {
    return new Promise(function (resolve, reject) {
      if (canvas.toBlob) canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('Canvas export failed')); }, 'image/png');
      else {
        try {
          var data = atob(canvas.toDataURL('image/png').split(',')[1]);
          var arr = new Uint8Array(data.length);
          for (var i = 0; i < data.length; i++) arr[i] = data.charCodeAt(i);
          resolve(new Blob([arr], { type: 'image/png' }));
        } catch (e) { reject(e); }
      }
    });
  }

  function pdfjsReady() { return !!(window.pdfjsLib && window.pdfjsLib.getDocument); }

  function renderPreview(item) {
    var holder = $('#preview-holder');
    if (!holder || !item) return Promise.resolve(null);
    if (!pdfjsReady() || item.kind !== 'pdf') { showFallback(); return Promise.resolve(null); }
    var scale = 1.4;
    return bytesOf(item.file).then(function (data) {
      return window.pdfjsLib.getDocument({ data: data }).promise;
    }).then(function (pdf) {
      return pdf.getPage(1).then(function (page) {
        var base = page.getViewport({ scale: 1 });
        var fit = Math.min(scale, 640 / Math.max(1, base.width));
        var viewport = page.getViewport({ scale: fit });
        var canvas = document.createElement('canvas');
        canvas.className = 'pdf-preview-canvas';
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        var ctx = canvas.getContext('2d');
        return page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function () {
          holder.innerHTML = '';
          holder.appendChild(canvas);
          S.canvas = canvas;
          var fb = $('#fallback-btn'); if (fb) fb.hidden = true;
          return canvas;
        });
      });
    }).catch(function () { showFallback(); return null; });
  }

  function showFallback() {
    S.canvas = null;
    var holder = $('#preview-holder');
    if (holder && !holder.querySelector('.fallback-note')) {
      holder.innerHTML = '<p class="fallback-note">Preview renderer is unavailable offline. You can still use your browser print dialog to save a PDF.</p>';
    }
    var fb = $('#fallback-btn'); if (fb) fb.hidden = false;
  }

  function refreshPreview() {
    if (S.tool === 'pdf-to-jpg' || S.tool === 'rotate') {
      var first = S.files[0];
      if (!first) {
        var holder = $('#preview-holder');
        if (holder) holder.innerHTML = '<p class="empty-hint">Your page preview will appear here.</p>';
        var fb = $('#fallback-btn'); if (fb) fb.hidden = true;
        S.canvas = null;
      } else { renderPreview(first); }
    }
  }

  function showUpgrade() {
    var card = $('#upgrade-card');
    if (!card) { Toast('Free limit reached — 2 operations per day. Activate the Pro demo on the pricing page.'); return; }
    card.hidden = false;
    if (card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function showResult(info) {
    var box = $('#result');
    if (!box) return;
    var body = $('#result-body');
    if (body) {
      body.innerHTML = '<p class="result-message">' + esc(info.message) + '</p>' +
        '<div class="result-stats">' +
        '<span><b>' + esc(info.pages) + '</b><small>page' + (info.pages === 1 ? '' : 's') + '</small></span>' +
        '<span><b>' + esc(fmtSize(info.original)) + '</b><small>input</small></span>' +
        '<span><b>' + esc(fmtSize(info.result)) + '</b><small>output</small></span>' +
        '<span><b>' + esc(info.ms) + ' ms</b><small>time</small></span>' +
        '</div>';
    }
    var dl = $('#download-btn');
    if (dl) dl.textContent = 'Download ' + info.name;
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function updateUsageUI() {
    var used = Store.usage().count;
    var pro = Store.pro();
    var left = Math.max(0, 2 - used);
    $$('[data-usage-left]').forEach(function (el) { el.textContent = pro ? 'unlimited (demo)' : String(left); });
    $$('[data-usage-count]').forEach(function (el) { el.textContent = String(used); });
    $$('[data-demo-banner]').forEach(function (el) { el.hidden = !pro; });
    $$('[data-demo-status]').forEach(function (el) { el.textContent = pro ? 'Demo active' : 'Demo inactive'; });
    var run = $('#run-btn');
    if (run) {
      var blocked = !pro && used >= 2;
      run.disabled = blocked || S.busy;
      var label = CFG[S.tool] ? CFG[S.tool].run : 'Run tool';
      run.textContent = blocked ? 'Daily limit reached — upgrade' : (S.busy ? 'Working…' : label);
    }
    if (!pro && used >= 2 && S.tool) showUpgrade();
  }

  function options() {
    return {
      orientation: ($('#orientation') && $('#orientation').value) || 'portrait',
      margin: parseInt(($('#margin') && $('#margin').value) || '20', 10),
      rotation: parseInt(($('#rotation .active') && $('#rotation .active').getAttribute('data-angle')) || '90', 10),
      quality: ($('#quality') && $('#quality').value) || 'balanced'
    };
  }

  function webpToPngBytes(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        var c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        URL.revokeObjectURL(url);
        var bin = atob(c.toDataURL('image/png').split(',')[1]);
        var arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        resolve(arr);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('WebP decode failed')); };
      img.src = url;
    });
  }

  async function doOperation() {
    var tool = S.tool;
    var cfg = CFG[tool];
    var first = S.files[0];
    var original = S.files.reduce(function (n, f) { return n + f.size; }, 0);
    var opt = options();
    var out = { name: cfg.name, mime: cfg.mime, pages: 0, message: '', bytes: null };

    if (tool === 'merge') {
      var target = await PDFLib.PDFDocument.create();
      for (var i = 0; i < S.files.length; i++) {
        var src = await PDFLib.PDFDocument.load(await bytesOf(S.files[i].file), { ignoreEncryption: true });
        var copied = await target.copyPages(src, src.getPageIndices());
        copied.forEach(function (p) { target.addPage(p); });
        setProgress(15 + Math.round(70 * (i + 1) / S.files.length));
      }
      out.bytes = await target.save({ useObjectStreams: true });
      out.pages = target.getPageCount();
      out.message = 'Merged ' + out.pages + ' pages from ' + S.files.length + ' files in document order.';
    } else if (tool === 'split') {
      var indices = parseRange($('#page-range') ? $('#page-range').value : 'all', first.pages || 1);
      if (!indices.length) throw new Error('No valid page numbers were found in that range.');
      var doc = await PDFLib.PDFDocument.load(await bytesOf(first.file), { ignoreEncryption: true });
      var picked = await doc.copyPages(doc, indices);
      var sub = await PDFLib.PDFDocument.create();
      picked.forEach(function (p) { sub.addPage(p); });
      setProgress(80);
      out.bytes = await sub.save({ useObjectStreams: true });
      out.pages = indices.length;
      out.name = 'split-pages-' + indices.map(function (n) { return n + 1; }).join('-') + '.pdf';
      out.message = 'Extracted ' + indices.length + ' page(s) into a new PDF.';
    } else if (tool === 'compress') {
      var cdoc = await PDFLib.PDFDocument.load(await bytesOf(first.file), { updateMetadata: false, ignoreEncryption: true });
      out.bytes = await cdoc.save({ useObjectStreams: true, updateFieldAppearances: false });
      out.pages = cdoc.getPageCount();
      setProgress(85);
      var ratio = original ? Math.round((1 - out.bytes.length / original) * 100) : 0;
      out.message = ratio > 0
        ? 'Object streams and metadata cleanup reduced this file by ' + ratio + '%. Demo mode: no image stream was re-encoded.'
        : 'Demo mode: this file could not be reduced by local cleanup (object streams and metadata only). Professional compression requires image re-encoding; Pro subscription is a demo here.';
    } else if (tool === 'rotate') {
      var rdoc = await PDFLib.PDFDocument.load(await bytesOf(first.file), { ignoreEncryption: true });
      rdoc.getPages().forEach(function (p) {
        p.setRotation(PDFLib.degrees((p.getRotation().asDegrees() + opt.rotation) % 360));
      });
      out.pages = rdoc.getPageCount();
      out.bytes = await rdoc.save({ useObjectStreams: true });
      out.message = 'Rotated all ' + out.pages + ' page(s) by ' + opt.rotation + ' degrees clockwise.';
    } else if (tool === 'jpg-to-pdf') {
      var pdf = await PDFLib.PDFDocument.create();
      var landscape = opt.orientation === 'landscape';
      var w = landscape ? 841.89 : 595.28;
      var h = landscape ? 595.28 : 841.89;
      var margin = Math.max(0, Math.min(40, opt.margin));
      for (var k = 0; k < S.files.length; k++) {
        var item = S.files[k];
        var isPng = /png/i.test(item.file.type) || /\.png$/i.test(item.name);
        var bytes = isPng || !/webp/i.test(item.file.type) ? await bytesOf(item.file) : await webpToPngBytes(item.file);
        var img = isPng || /webp/i.test(item.file.type) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
        var scale = Math.min((w - 2 * margin) / img.width, (h - 2 * margin) / img.height);
        var dw = img.width * scale, dh = img.height * scale;
        var page = pdf.addPage([w, h]);
        page.drawImage(img, { x: (w - dw) / 2, y: (h - dh) / 2, width: dw, height: dh });
        setProgress(15 + Math.round(70 * (k + 1) / S.files.length));
      }
      out.bytes = await pdf.save({ useObjectStreams: true });
      out.pages = pdf.getPageCount();
      out.message = 'Created ' + out.pages + ' A4 page(s) from your images with centered, uncropped placement.';
    } else if (tool === 'pdf-to-jpg') {
      if (!pdfjsReady()) throw new Error('PDF preview library unavailable. Use the browser print fallback below.');
      if (!S.canvas) await renderPreview(first);
      if (!S.canvas) throw new Error('The first page could not be rendered.');
      out.bytes = await canvasToBlob(S.canvas);
      out.pages = 1;
      out.name = 'pdf-page-1.png';
      out.message = 'Free version exports the first page only as a PNG preview.';
      if (Store.pro()) {
        var data = await bytesOf(first.file);
        var pdfDoc = await window.pdfjsLib.getDocument({ data: data }).promise;
        var count = Math.min(pdfDoc.numPages, 10);
        for (var n = 2; n <= count; n++) {
          var pg = await pdfDoc.getPage(n);
          var vp = pg.getViewport({ scale: 1.4 });
          var cv = document.createElement('canvas');
          cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
          await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
          (function (blobPromise, idx) {
            setTimeout(function () { blobPromise.then(function (b) { download(b, 'pdf-page-' + idx + '.png'); }); }, idx * 250);
          })(canvasToBlob(cv), n);
        }
        out.pages = count;
        out.message = 'Demo mode: exported up to 10 pages as separate PNG files. No real subscription was charged.';
      }
    }
    return out;
  }

  async function run() {
    var cfg = CFG[S.tool];
    if (!cfg || S.busy) return;
    if (S.files.length < cfg.min) { Toast('Add ' + cfg.min + (cfg.min === 1 ? ' file' : ' files') + ' before running this tool.'); return; }
    if (!Store.pro() && Store.usage().count >= 2) { showUpgrade(); return; }
    var need = cfg.lib ? !!PDFLib : pdfjsReady();
    if (!need) { Toast('Local PDF library unavailable. Use the browser print fallback.'); showFallback(); return; }

    S.busy = true;
    updateUsageUI();
    setProgress(10);
    var started = Date.now();
    var original = S.files.reduce(function (n, f) { return n + f.size; }, 0);
    try {
      var out = await doOperation();
      setProgress(100);
      var blob = out.bytes instanceof Blob ? out.bytes : new Blob([out.bytes], { type: out.mime });
      S.result = { blob: blob, name: out.name };
      download(blob, out.name);
      var elapsed = Date.now() - started;
      showResult({ message: out.message, pages: out.pages, original: original, result: blob.size, ms: elapsed, name: out.name });
      Store.consume();
      Store.addHistory({
        tool: S.tool,
        fileName: S.files.map(function (f) { return f.name; }).join(', '),
        fileSize: original,
        pages: out.pages,
        resultSize: blob.size,
        createdAt: new Date().toISOString()
      });
      updateUsageUI();
    } catch (err) {
      Toast('Processing failed: ' + ((err && err.message) || 'unknown error'));
      setProgress(0);
    } finally {
      S.busy = false;
      updateUsageUI();
    }
  }

  function clearFiles() {
    S.files = [];
    S.result = null;
    var result = $('#result'); if (result) result.hidden = true;
    showErrors([]);
    renderFiles();
    refreshPreview();
  }

  function bindGlobal() {
    $$('[data-demo-banner]').forEach(function (el) { el.hidden = !Store.pro(); });
    $$('[data-demo-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var next = !Store.pro();
        Store.setPro(next);
        Toast(next ? 'Pro demo activated — no payment was made.' : 'Pro demo deactivated.');
        updateUsageUI();
      });
    });
    $$('[data-usage-count]').forEach(function (el) { el.textContent = String(Store.usage().count); });
    $$('[data-history-count]').forEach(function (el) { el.textContent = String(Store.history().length); });
  }

  function bindTool() {
    var cfg = CFG[S.tool];
    if (!cfg) return;
    var input = $('#file-input');
    var dz = $('#dropzone');
    if (input) {
      input.setAttribute('accept', cfg.accept);
      input.setAttribute('multiple', cfg.multiple ? 'multiple' : 'false');
      input.addEventListener('change', function (e) { addFiles(e.target.files); input.value = ''; });
    }
    if (dz) {
      dz.addEventListener('click', function (e) { if (e.target.closest('button')) return; if (input) input.click(); });
      dz.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (input) input.click(); }
      });
      ['dragenter', 'dragover'].forEach(function (ev) {
        dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('dragover'); });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('dragover'); });
      });
      dz.addEventListener('drop', function (e) { addFiles(e.dataTransfer && e.dataTransfer.files); });
    }
    document.addEventListener('dragover', function (e) { e.preventDefault(); });
    document.addEventListener('drop', function (e) {
      if (dz && dz.contains(e.target)) return;
      e.preventDefault();
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
    });

    var runBtn = $('#run-btn'); if (runBtn) runBtn.addEventListener('click', run);
    var clearBtn = $('#clear-btn'); if (clearBtn) clearBtn.addEventListener('click', clearFiles);
    var resetBtn = $('#result-reset'); if (resetBtn) resetBtn.addEventListener('click', clearFiles);
    var dlBtn = $('#download-btn'); if (dlBtn) dlBtn.addEventListener('click', function () {
      if (S.result) download(S.result.blob, S.result.name); else Toast('Nothing to download yet.');
    });
    var fbBtn = $('#fallback-btn'); if (fbBtn) fbBtn.addEventListener('click', function () { window.print(); });

    var list = $('#file-list');
    if (list) {
      list.addEventListener('click', function (e) {
        var b = e.target.closest('[data-file-action]');
        if (!b) return;
        var id = b.getAttribute('data-id');
        var act = b.getAttribute('data-file-action');
        if (act === 'remove') removeFile(id);
        else if (act === 'up') moveFile(id, -1);
        else if (act === 'down') moveFile(id, 1);
      });
      if (cfg.multiple) {
        list.addEventListener('dragstart', function (e) {
          var item = e.target.closest('.file-item');
          if (!item) return;
          S.dragIndex = S.files.findIndex(function (f) { return f.id === item.getAttribute('data-id'); });
          e.dataTransfer.effectAllowed = 'move';
        });
        list.addEventListener('dragover', function (e) { e.preventDefault(); });
        list.addEventListener('drop', function (e) {
          e.preventDefault();
          var item = e.target.closest('.file-item');
          if (!item || S.dragIndex < 0) return;
          var to = S.files.findIndex(function (f) { return f.id === item.getAttribute('data-id'); });
          if (to < 0 || to === S.dragIndex) return;
          var moved = S.files.splice(S.dragIndex, 1)[0];
          S.files.splice(to, 0, moved);
          S.dragIndex = -1;
          renderFiles();
          refreshPreview();
        });
      }
    }

    var rotation = $('#rotation');
    if (rotation) rotation.addEventListener('click', function (e) {
      var b = e.target.closest('[data-angle]');
      if (!b) return;
      $$('[data-angle]', rotation).forEach(function (x) { x.classList.remove('active'); });
      b.classList.add('active');
    });

    var range = $('#page-range');
    if (range) {
      function previewRange() {
        var first = S.files[0];
        var total = first && typeof first.pages === 'number' ? first.pages : 0;
        var out = $('#range-preview');
        if (!out) return;
        if (!total) { out.textContent = 'Add a PDF to see the page list.'; return; }
        var idx = parseRange(range.value, total);
        out.textContent = idx.length
          ? 'Selected pages: ' + idx.map(function (n) { return n + 1; }).join(', ') + ' (' + idx.length + ' of ' + total + ')'
          : 'No valid pages selected.';
      }
      range.addEventListener('input', previewRange);
      document.addEventListener('pdf-files-changed', previewRange);
    }

    document.addEventListener('keydown', function (e) {
      var typing = /input|textarea|select/i.test((e.target && e.target.tagName) || '');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') { e.preventDefault(); if (input) input.click(); }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
      if (e.key === 'Escape' && !typing) clearFiles();
    });
    if (!PDFLib && cfg.lib) Toast('Local PDF engine failed to load. Print-to-PDF fallback is still available.');
    if (pdfjsReady()) window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'assets/vendor/pdf.worker.min.js';
  }

  function boot() {
    var tool = document.body.getAttribute('data-tool') || '';
    S.tool = tool;
    bindGlobal();
    if (CFG[tool]) {
      bindTool();
      renderFiles();
      refreshPreview();
    }
    updateUsageUI();
  }

  window.SmallPDF = { boot: boot, parseRange: parseRange, state: S, config: CFG };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
