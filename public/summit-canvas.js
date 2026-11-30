export function mountAnimatedCanvas(root, board, draw) {
  const canvas = root.querySelector('canvas');
  const toggle = root.querySelector('button');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const animation = toggle.dataset.animation || 'schematic';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = null;
  let previous;
  let elapsed = 0;
  let viewport;
  let inView = false;
  let paused = false;

  function paint() {
    if (!viewport) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(viewport.scale, 0, 0, viewport.scale, viewport.x, viewport.y);
    ctx.lineCap = 'square';
    ctx.lineJoin = 'bevel';
    draw(ctx, elapsed / 1000);
  }

  function tick(timestamp) {
    if (previous !== undefined) elapsed += Math.min(50, timestamp - previous);
    previous = timestamp;
    paint();
    frame = requestAnimationFrame(tick);
  }

  function syncMotion() {
    toggle.hidden = reducedMotion.matches || typeof IntersectionObserver !== 'function';
    const play = viewport && !reducedMotion.matches && !paused && inView && !document.hidden;
    if (play && frame === null) frame = requestAnimationFrame(tick);
    if (!play && frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
      previous = undefined;
    }
  }

  function resize() {
    const { width, height } = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const scale = Math.min(canvas.width / board.width, canvas.height / board.height);
    viewport = scale ? { scale, x: (canvas.width - board.width * scale) / 2, y: (canvas.height - board.height * scale) / 2 } : null;
    paint();
    syncMotion();
  }

  toggle.addEventListener('click', () => {
    paused = !paused;
    toggle.toggleAttribute('data-paused', paused);
    toggle.setAttribute('aria-label', `${paused ? 'Play' : 'Pause'} ${animation} animation`);
    syncMotion();
  });
  reducedMotion.addEventListener('change', syncMotion);
  document.addEventListener('visibilitychange', syncMotion);
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      syncMotion();
    }).observe(root);
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(canvas);
  else window.addEventListener('resize', resize);
  resize();
  return paint;
}
