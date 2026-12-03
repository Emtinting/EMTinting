/* EM Tinting: film comparison tabs (window tint page). Content is in the HTML; this only switches panels. */
(function () {
  var root = document.getElementById('tint-compare');
  if (!root) return;
  var tabs = [].slice.call(root.querySelectorAll('[role=tab]'));
  var cards = tabs.map(function (t) { return document.getElementById(t.getAttribute('aria-controls')); });
  function show(i, focus) {
    tabs.forEach(function (t, k) {
      var on = k === i;
      t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
      cards[k].hidden = !on; cards[k].classList.remove('is-in');
    });
    void cards[i].offsetWidth; // restart the bar animation
    cards[i].classList.add('is-in');
    if (focus) tabs[i].focus();
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { show(i); });
    t.addEventListener('keydown', function (e) {
      var d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (d) { e.preventDefault(); show((i + d + tabs.length) % tabs.length, true); }
      else if (e.key === 'Home') { e.preventDefault(); show(0, true); }
      else if (e.key === 'End') { e.preventDefault(); show(tabs.length - 1, true); }
    });
  });
  var start = Math.max(0, tabs.findIndex(function (t) { return t.getAttribute('aria-selected') === 'true'; }));
  if ('IntersectionObserver' in window) {
    cards.forEach(function (c) { c.classList.remove('is-in'); });
    var io = new IntersectionObserver(function (es) {
      if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); show(tabs.findIndex(function (t) { return t.getAttribute('aria-selected') === 'true'; })); }
    }, { rootMargin: '0px 0px -40px 0px' });
    io.observe(root.querySelector('.tcx-panels'));
  } else show(start);
})();
