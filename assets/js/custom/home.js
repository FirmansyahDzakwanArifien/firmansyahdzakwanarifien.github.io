/* Home page: experience filter, featured GIF previews, and uptime badges. */
(function() {
  /* Experience filter; the cards themselves are native <details name="exp"> accordions. */
  var filters = document.querySelector('.exp-filters');
  var cards = document.querySelectorAll('.exp-card');

  filters.addEventListener('click', function(e) {
    var btn = e.target.closest('.exp-filter-btn');
    if (!btn) return;
    var cat = btn.dataset.filter;
    filters.querySelector('.active').classList.remove('active');
    btn.classList.add('active');
    cards.forEach(function(card) {
      var hide = cat !== 'all' && card.dataset.cat !== cat;
      card.hidden = hide;
      if (hide) card.open = false;
    });
  });

  /* Swap a featured screenshot for its animated GIF on hover; the GIF only loads on first hover. */
  document.querySelectorAll('.feat-card img[data-gif]').forEach(function(img) {
    var card = img.closest('.feat-card');
    var still = img.src;
    var stillSet = img.getAttribute('srcset');
    /* srcset would win over src, so it is removed while the animation plays. */
    card.addEventListener('mouseenter', function() { img.removeAttribute('srcset'); img.src = img.dataset.gif; });
    card.addEventListener('mouseleave', function() { if (stillSet) { img.setAttribute('srcset', stillSet); } img.src = still; });
  });

  /* Uptime badges: read the Upptime summary; badges stay invisible (space kept) if it cannot be loaded. */
  var badges = document.querySelectorAll('[data-uptime]');
  if (badges.length && window.fetch) {
    fetch('https://raw.githubusercontent.com/FirmansyahDzakwanArifien/upptime/master/history/summary.json')
      .then(function(res) { return res.ok ? res.json() : []; })
      .then(function(sites) {
        badges.forEach(function(badge) {
          var site = sites.filter(function(s) { return s.name === badge.dataset.uptime; })[0];
          if (!site) { return; }
          var up = site.status === 'up';
          badge.classList.toggle('down', !up);
          badge.textContent = (up ? 'Online' : 'Down') + ' · ' + site.uptime + ' uptime';
          badge.title = 'Monitored by status.cyphera.my.id';
          badge.classList.remove('is-pending');
        });
      })
      .catch(function() {});
  }
})();

/* GitHub heatmap: one shared caption shows the hovered day (cheaper than a <title> per cell). */
(function() {
  var cal = document.querySelector('.gh-calendar');
  var tip = document.getElementById('gh-tip');
  if (!cal || !tip) { return; }
  var fmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  cal.addEventListener('mouseover', function(e) {
    var d = e.target.getAttribute && e.target.getAttribute('data-d');
    if (d) { tip.textContent = fmt.format(new Date(d + 'T00:00:00')); }
  });
})();

/* Hero CTF line: show this visitor's progress (stored by /ctf/ in localStorage). */
(function() {
  var banner = document.querySelector('.hero-ctf');
  if (!banner) { return; }
  var total = Number(banner.dataset.ctfTotal) || 0;
  var found = 0;
  try { found = (JSON.parse(localStorage.getItem('ctf-solved')) || []).length; } catch (e) { found = 0; }
  if (!found || !total) { return; }
  var label = banner.querySelector('[data-ctf-progress]');
  if (found >= total) {
    banner.classList.add('is-done');
    label.textContent = 'All ' + total + ' found ✓';
  } else {
    label.textContent = found + '/' + total + ' found →';
  }
})();

/* Hero carousel: scroll-snap does the swiping; this adds mouse drag, the arrow buttons,
   the position counter, and starts centred on the middle card. */
(function() {
  var strip = document.querySelector('[data-arc]');
  if (!strip) { return; }
  var items = strip.querySelectorAll('li');
  var count = document.querySelector('[data-arc-count]');
  var prev = document.querySelector('[data-arc-prev]');
  var next = document.querySelector('[data-arc-next]');
  var total = items.length;
  var current = -1;

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function centreOf(el) { return el.offsetLeft + el.offsetWidth / 2 - strip.clientWidth / 2; }

  function go(i, smooth) {
    i = Math.max(0, Math.min(total - 1, i));
    strip.scrollTo({ left: centreOf(items[i]), behavior: smooth ? 'smooth' : 'auto' });
  }

  function update() {
    var mid = strip.scrollLeft + strip.clientWidth / 2;
    var best = 0;
    var dist = Infinity;
    items.forEach(function(el, i) {
      var d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid);
      if (d < dist) { dist = d; best = i; }
    });
    if (best === current) { return; }
    current = best;
    count.innerHTML = '<b>' + pad(best + 1) + '</b> / ' + pad(total);
    prev.disabled = best === 0;
    next.disabled = best === total - 1;
  }

  var ticking = false;
  strip.addEventListener('scroll', function() {
    if (ticking) { return; }
    ticking = true;
    requestAnimationFrame(function() { ticking = false; update(); });
  }, { passive: true });

  prev.addEventListener('click', function() { go(current - 1, true); });
  next.addEventListener('click', function() { go(current + 1, true); });

  /* Mouse drag (touch and trackpads already scroll natively). A drag never opens a card. */
  var startX = 0;
  var startLeft = 0;
  var moved = false;
  var down = false;
  strip.addEventListener('pointerdown', function(e) {
    if (e.pointerType !== 'mouse' || e.button !== 0) { return; }
    down = true;
    moved = false;
    startX = e.clientX;
    startLeft = strip.scrollLeft;
  });
  window.addEventListener('pointermove', function(e) {
    if (!down) { return; }
    var dx = e.clientX - startX;
    if (!moved && Math.abs(dx) > 4) { moved = true; strip.classList.add('is-dragging'); }
    if (moved) { strip.scrollLeft = startLeft - dx; }
  });
  window.addEventListener('pointerup', function() {
    if (!down) { return; }
    down = false;
    if (!moved) { return; }
    var left = strip.scrollLeft;
    strip.classList.remove('is-dragging');
    strip.scrollLeft = left;
    update();
    go(current, true);
  });
  strip.addEventListener('click', function(e) {
    if (moved) { e.preventDefault(); e.stopImmediatePropagation(); moved = false; }
  }, true);
  strip.addEventListener('dragstart', function(e) { e.preventDefault(); });

  go(Math.floor((total - 1) / 2), false);
  update();
})();
