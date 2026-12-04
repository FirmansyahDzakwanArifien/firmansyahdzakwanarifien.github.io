/* Site-wide behaviour that used to live in inline event handlers (kept out of the HTML for the CSP),
   plus a small toast helper shared by the other scripts. */
(function () {
  /* window.siteToast(message): brief notice at the bottom of the screen. */
  var toastEl = null;
  var toastTimer = null;
  window.siteToast = function (message) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'site-toast';
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('is-on'); }, 2200);
  };

  /* [data-print]: print the page (CV "Print / Save as PDF" button); ?print=1 prints on load. */
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-print]')) {
      window.print();
    }
  });
  if (/[?&]print=1\b/.test(location.search) && document.querySelector('[data-print]')) {
    window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 300); });
  }

  /* [data-qris-open]: open the "Traktir kopi" QRIS dialog (_includes/qris-dialog.html). */
  window.openQris = function () {
    var dialog = document.getElementById('qris-dialog');
    if (!dialog) { return false; }
    if (dialog.showModal) { dialog.showModal(); } else { dialog.setAttribute('open', ''); }
    return true;
  };
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-qris-open]')) { e.preventDefault(); window.openQris(); return; }
    /* A click on the dialog's backdrop (outside its box) closes it. */
    if (e.target.id === 'qris-dialog') { e.target.close(); }
  });

  /* Sidebar minimize / maximize (desktop). State and API live in theme-variant.js (runs before paint). */
  var sidebar = document.getElementById('sidebar');
  if (sidebar && window.SiteSidebar) {
    window.SiteSidebar.sync();
    sidebar.addEventListener('mouseleave', function () { sidebar.classList.remove('no-peek'); });
    /* Leaving a link inside the minimized sidebar should not leave it stuck open on touch screens. */
    sidebar.addEventListener('click', function (e) {
      if (e.target.closest('a[href]') && window.SiteSidebar.collapsed()) { sidebar.classList.add('no-peek'); }
    });
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-sidebar-toggle]') && window.SiteSidebar) {
      e.preventDefault();
      var collapsed = window.SiteSidebar.toggle();
      if (!e.target.closest('#sidebar')) {
        window.siteToast(collapsed ? 'Sidebar minimized: hover it to peek' : 'Sidebar maximized');
      }
    }
  });

  /* [data-hide-on-error]: hide an image that fails to load (sidebar avatar). */
  document.querySelectorAll('img[data-hide-on-error]').forEach(function (img) {
    function hide() { img.style.display = 'none'; }
    if (img.complete && img.naturalWidth === 0) {
      hide();
    } else {
      img.addEventListener('error', hide);
    }
  });
})();

/* Lock-on cards (_sass/components/_lockon.scss): corner brackets close in on a card when it is
   hovered or focused, its image tears once in an RGB split, and opening an internal page plays a
   short terminal-style beat first. New-tab, external, modified, and reduced-motion clicks are left alone. */
(function () {
  var CARDS = '.card-wrapper > a.post-preview, .lab-card, .hof-link, .guide-links a';
  var OPEN = '.arc-card, .feat-shot, .feat-btn, .has-lock';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  document.querySelectorAll(CARDS).forEach(function (card) {
    card.classList.add('has-lock');
    var lock = document.createElement('i');
    lock.className = 'lock';
    lock.setAttribute('aria-hidden', 'true');
    card.appendChild(lock);
    var img = card.querySelector('img');
    if (!img || !img.parentElement || img.parentElement === card) { return; }
    var host = img.parentElement;
    host.classList.add('glitch-host');
    /* The image may be lazy or responsive: read the file actually shown, on first hover. */
    card.addEventListener('pointerenter', function () {
      if (!host.style.getPropertyValue('--shot') && (img.currentSrc || img.src)) {
        host.style.setProperty('--shot', 'url("' + (img.currentSrc || img.src).replace(/"/g, '%22') + '")');
      }
    });
  });

  if (reduce) { return; }
  var overlay = null;

  function show(path) {
    overlay = document.createElement('div');
    overlay.className = 'open-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    var lock = document.createElement('i');
    lock.className = 'lock';
    var box = document.createElement('div');
    var line = document.createElement('p');
    line.className = 'open-line';
    var cmd = document.createElement('span');
    cmd.textContent = '> open ';
    line.appendChild(cmd);
    var shown = path;
    try { shown = decodeURI(path); } catch (err) { shown = path; }
    line.appendChild(document.createTextNode(shown));
    var bar = document.createElement('div');
    bar.className = 'open-bar';
    box.appendChild(line);
    box.appendChild(bar);
    overlay.appendChild(lock);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
  }

  document.addEventListener('click', function (e) {
    var link = e.target.closest && e.target.closest(OPEN);
    if (!link || link.tagName !== 'A' || !link.href) { return; }
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) { return; }
    if (link.target === '_blank' || link.origin !== location.origin || link.hasAttribute('download')) { return; }
    if (link.pathname === location.pathname && link.hash) { return; }
    e.preventDefault();
    show(link.pathname + link.hash);
    setTimeout(function () { location.href = link.href; }, 380);
  });

  /* Coming back with the back button restores the page from cache: clear the overlay. */
  window.addEventListener('pageshow', function (e) {
    if (e.persisted && overlay) { overlay.remove(); overlay = null; }
  });
})();
