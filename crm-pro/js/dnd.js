// Small pointer-based drag & drop (works with mouse, trackpad and touch: long-press on touch).
export function draggable(root, { item, onDrop, canDrop = () => true }) {
  root.querySelectorAll(item).forEach(el => {
    let start = null, drag = null, timer = null;
    const begin = () => {
      const r = el.getBoundingClientRect();
      drag = { ghost: el.cloneNode(true), over: null, dx: start.x - r.left, dy: start.y - r.top };
      Object.assign(drag.ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', zIndex: 90, pointerEvents: 'none' });
      drag.ghost.classList.add('drag-ghost'); document.body.appendChild(drag.ghost);
      el.classList.add('drag-src'); root.classList.add('dragging');
      el.setPointerCapture(start.id);
      if (navigator.vibrate) navigator.vibrate(12);
    };
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('a,input,select,textarea,[data-nodrag]')) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId, touch: e.pointerType !== 'mouse' };
      if (start.touch) timer = setTimeout(begin, 320);
    });
    el.addEventListener('pointermove', e => {
      if (!start) return;
      if (!drag) {
        const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y);
        if (start.touch) { if (moved > 8) { clearTimeout(timer); start = null; } return; }
        if (moved < 6) return; begin();
      }
      e.preventDefault();
      drag.ghost.style.left = (e.clientX - drag.dx) + 'px'; drag.ghost.style.top = (e.clientY - drag.dy) + 'px';
      const t = document.elementsFromPoint(e.clientX, e.clientY).find(x => x.dataset && x.dataset.drop !== undefined && x.dataset.drop !== '');
      const ok = t && canDrop(el, t.dataset.drop) ? t : null;
      if (drag.over !== ok) { drag.over?.classList.remove('drop-on'); drag.over = ok; ok?.classList.add('drop-on'); }
      // auto-scroll horizontally scrolling boards
      const sc = root.querySelector('[data-hscroll]');
      if (sc) { const r = sc.getBoundingClientRect(); if (e.clientX > r.right - 40) sc.scrollLeft += 12; else if (e.clientX < r.left + 40) sc.scrollLeft -= 12; }
    });
    const end = () => {
      clearTimeout(timer);
      if (!drag) { start = null; return; }
      const { ghost, over } = drag; drag = null; start = null;
      ghost.remove(); el.classList.remove('drag-src'); root.classList.remove('dragging'); over?.classList.remove('drop-on');
      el.dataset.dragged = '1'; setTimeout(() => delete el.dataset.dragged, 60);
      if (over) onDrop(el, over.dataset.drop);
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('contextmenu', e => { if (drag || timer) e.preventDefault(); });
  });
}
