/* Loads the HiTEK PPF 3D configurator only when it is enabled, the browser has WebGL2,
 * and the visitor scrolls near the PPF section. Keeps the 3D bundle off the critical path. */
(function () {
  var root = document.getElementById('ppf-3d');
  if (!root || root.dataset.enabled !== 'true') return;
  try {
    var c = document.createElement('canvas');
    if (!(c.getContext('webgl2'))) return;
  } catch (e) { return; }
  var anchor = document.getElementById('ppf-showcase') || root.parentNode;
  var loaded = false;
  function load() {
    if (loaded) return;
    loaded = true;
    var s = document.createElement('script');
    s.src = root.dataset.bundle;
    s.async = true;
    document.body.appendChild(s);
  }
  if (!('IntersectionObserver' in window)) return load();
  var io = new IntersectionObserver(function (es) {
    if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); load(); }
  }, { rootMargin: '900px 0px' });
  io.observe(anchor);
})();
