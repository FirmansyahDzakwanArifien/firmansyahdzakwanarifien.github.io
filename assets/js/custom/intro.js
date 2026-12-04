/* Glitch intro. Whether it shows is decided in <head> (theme-variant.js adds html.intro-active,
   and CSS displays #intro), so this script can be deferred without the page flashing first. */
(function () {
  var root = document.getElementById('intro');
  if (!root) { return; }

  var html = document.documentElement;
  if (!html.classList.contains('intro-active')) { root.remove(); return; }

  try { sessionStorage.setItem('intro-seen', '1'); } catch (e) {}

  var LOAD_MS = 1600;
  var timers = [];
  var done = false;
  var frame = 0;

  function later(fn, ms) { timers.push(window.setTimeout(fn, ms)); }

  /* Data shards: a few dozen small blocks drifting off the right side, like the image is
     coming apart. Positions and timings are random, set once through CSS custom properties. */
  var field = root.querySelector('.intro-shards');
  var tones = ['#eef0f5', '#eef0f5', '#8ab4f8', '#ff3b5c', '#4fd1ff'];
  var count = window.innerWidth < 640 ? 26 : 56;
  for (var i = 0; i < count; i++) {
    var s = document.createElement('i');
    var row = Math.random();
    s.style.setProperty('--x', (Math.random() * 100).toFixed(1) + '%');
    s.style.setProperty('--y', (8 + row * 84).toFixed(1) + '%');
    s.style.setProperty('--w', Math.round(4 + Math.pow(Math.random(), 2) * 46) + 'px');
    s.style.setProperty('--h', Math.round(3 + Math.random() * 8) + 'px');
    s.style.setProperty('--c', tones[Math.floor(Math.random() * tones.length)]);
    s.style.setProperty('--d', Math.round(Math.random() * 900) + 'ms');
    s.style.setProperty('--t', Math.round(500 + Math.random() * 900) + 'ms');
    s.style.setProperty('--dx', Math.round(20 + Math.random() * 120) + 'px');
    field.appendChild(s);
  }

  /* Loading percentage follows the bar, which fills by CSS over LOAD_MS. */
  var pct = root.querySelector('[data-intro-pct]');
  var start = performance.now();
  (function tick(now) {
    var p = Math.min(1, (now - start) / LOAD_MS);
    var eased = 1 - Math.pow(1 - p, 3);
    pct.textContent = Math.round(eased * 100) + '%';
    if (p < 1 && !done) { frame = requestAnimationFrame(tick); }
  })(start);

  function finish() {
    if (done) { return; }
    done = true;
    cancelAnimationFrame(frame);
    timers.forEach(window.clearTimeout);
    root.classList.add('is-done');
    html.classList.add('intro-closing'); /* unlock scrolling now; the overlay glitches out */
    later(function () {
      root.remove();
      html.classList.remove('intro-active', 'intro-closing');
    }, 520);
    ['keydown', 'wheel', 'touchstart'].forEach(function (type) {
      window.removeEventListener(type, finish);
    });
  }

  root.addEventListener('click', finish);
  ['keydown', 'wheel', 'touchstart'].forEach(function (type) {
    window.addEventListener(type, finish, { passive: true });
  });

  later(finish, LOAD_MS + 380);
})();
