/* Lazy loader for the HiTEK PPF cinematic demo (#ppf-cinema): WebGL2 check, then loads the
 * bundle shortly before the section scrolls into view. */
(function () {
  var root = document.getElementById('ppf-cinema');
  if (!root) return;
  var ok = false;
  try { ok = !!document.createElement('canvas').getContext('webgl2'); } catch (e) { ok = false; }
  if (!ok) return;                        // section stays hidden on devices without WebGL2
  root.hidden = false;
  var loaded = false;
  function load() {
    if (loaded) return; loaded = true;
    var s = document.createElement('script');
    s.src = root.dataset.bundle; s.async = true;
    document.body.appendChild(s);
  }
  if (!('IntersectionObserver' in window) || /[?&]cinema=/.test(location.search)) return load();
  var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { io.disconnect(); load(); } }, { rootMargin: '350px 0px' });
  io.observe(root);
})();
