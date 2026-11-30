const board = { width: 408, height: 232, coreX: 204, coreY: 116 };
const moduleWidth = 106;
const moduleHeight = 42;
const modules = [
  { label: 'AI / ML', interest: 'AI & Data Science', x: 16, y: 32, trace: [[122, 53], [136, 53], [151, 68], [151, 91], [164, 104]] },
  { label: 'SOFTWARE', interest: 'Software Development', x: 286, y: 32, trace: [[286, 53], [272, 53], [257, 68], [257, 91], [244, 104]] },
  { label: 'SECURITY', interest: 'Cybersecurity', x: 16, y: 158, trace: [[122, 179], [136, 179], [151, 164], [151, 141], [164, 128]] },
  { label: 'ROBOTICS', interest: 'Robotics & Engineering', x: 286, y: 158, trace: [[286, 179], [272, 179], [257, 164], [257, 141], [244, 128]] },
].map((module, index) => ({
  ...module,
  index,
  length: module.trace.slice(1).reduce((distance, [x, y], position) => {
    const [previousX, previousY] = module.trace[position];
    return distance + Math.hypot(x - previousX, y - previousY);
  }, 0),
}));

const ink = {
  grid: '#557264',
  line: '#749a84',
  soft: '#4e705e',
  signal: '#d2f48e',
  text: '#e2eee1',
  panel: '#16281f',
};

function path(ctx, [[startX, startY], ...points], offset = 0) {
  ctx.beginPath();
  ctx.moveTo(startX, startY + offset);
  for (const [x, y] of points) ctx.lineTo(x, y + offset);
}

function drawOutline(ctx) {
  ctx.strokeStyle = ink.grid;
  ctx.lineWidth = 1;
  ctx.strokeRect(8, 14, 392, 204);
  ctx.beginPath();
  for (const y of [14, 218]) {
    for (let x = 24; x < 400; x += 24) {
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + (y === 14 ? 4 : -4));
    }
  }
  ctx.moveTo(195, 24);
  ctx.lineTo(213, 24);
  ctx.moveTo(204, 18);
  ctx.lineTo(204, 30);
  ctx.moveTo(195, 208);
  ctx.lineTo(213, 208);
  ctx.moveTo(204, 202);
  ctx.lineTo(204, 214);
  ctx.stroke();
}

function drawTrace(ctx, module, selection, elapsed) {
  const active = module.interest === selection;
  ctx.lineWidth = 1;
  ctx.strokeStyle = active ? ink.signal : ink.line;
  path(ctx, module.trace);
  ctx.stroke();

  ctx.strokeStyle = ink.soft;
  path(ctx, module.trace, module.y < board.coreY ? 6 : -6);
  ctx.stroke();

  if (selection && !active) return;
  const period = module.length + 92;
  const position = (elapsed * 42 + module.index * 45) % period - 21;
  ctx.setLineDash([21, period - 21]);
  ctx.lineDashOffset = -position;
  ctx.lineWidth = 2.3;
  ctx.strokeStyle = ink.signal;
  path(ctx, module.trace);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
}

function drawModule(ctx, module, selection) {
  const { x, y, label, interest } = module;
  const active = interest === selection;
  ctx.fillStyle = ink.panel;
  ctx.fillRect(x, y, moduleWidth, moduleHeight);
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = active ? ink.signal : ink.line;
  ctx.strokeRect(x + .5, y + .5, moduleWidth - 1, moduleHeight - 1);
  ctx.fillStyle = active ? ink.signal : ink.text;
  ctx.font = '600 11px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + moduleWidth / 2, y + moduleHeight / 2 + 1);
  ctx.fillRect(x + 6, y + 6, 3, 3);
  ctx.fillRect(x + moduleWidth - 9, y + moduleHeight - 9, 3, 3);
}

function drawCore(ctx) {
  const { coreX: x, coreY: y } = board;
  ctx.lineWidth = 1.15;
  ctx.strokeStyle = ink.line;
  ctx.beginPath();
  for (const pin of [-24, -16, -8, 0, 8, 16, 24]) {
    ctx.moveTo(x + pin, y - 35);
    ctx.lineTo(x + pin, y - 44);
    ctx.moveTo(x + pin, y + 35);
    ctx.lineTo(x + pin, y + 44);
    ctx.moveTo(x - 40, y + pin);
    ctx.lineTo(x - 47, y + pin);
    ctx.moveTo(x + 40, y + pin);
    ctx.lineTo(x + 47, y + pin);
  }
  ctx.stroke();
  ctx.fillStyle = ink.panel;
  ctx.fillRect(x - 40, y - 35, 80, 70);
  ctx.strokeStyle = ink.signal;
  ctx.strokeRect(x - 40, y - 35, 80, 70);
  ctx.strokeStyle = ink.soft;
  ctx.strokeRect(x - 33, y - 28, 66, 56);

  ctx.fillStyle = ink.signal;
  ctx.font = '700 25px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GS', x, y - 4);
  ctx.fillStyle = ink.text;
  ctx.font = '500 9px ui-monospace, Consolas, monospace';
  ctx.fillText('CORE', x, y + 16);
}

function mountSchematic(root) {
  const canvas = root.querySelector('canvas');
  const toggle = root.querySelector('button');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const interest = document.querySelector('#details select[name="interest"]');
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
    const selection = modules.some(module => module.interest === interest?.value) ? interest.value : '';
    drawOutline(ctx);
    for (const module of modules) {
      drawTrace(ctx, module, selection, elapsed / 1000);
      drawModule(ctx, module, selection);
    }
    drawCore(ctx);
  }

  function tick(timestamp) {
    if (previous !== undefined) elapsed += Math.min(50, timestamp - previous);
    previous = timestamp;
    paint();
    frame = requestAnimationFrame(tick);
  }

  function syncMotion() {
    toggle.hidden = reducedMotion.matches;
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
    toggle.setAttribute('aria-label', paused ? 'Play schematic animation' : 'Pause schematic animation');
    syncMotion();
  });
  interest?.addEventListener('change', paint);
  reducedMotion.addEventListener('change', syncMotion);
  document.addEventListener('visibilitychange', syncMotion);
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    syncMotion();
  }).observe(root);
  new ResizeObserver(resize).observe(canvas);
  resize();
}

const circuit = document.querySelector('[data-circuit]');
if (circuit) mountSchematic(circuit);
