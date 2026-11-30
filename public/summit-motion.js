const board = { width: 480, height: 204, x: 240, y: 102 };
const traces = [
  [[14, 30], [90, 30], [114, 54], [174, 54], [212, 92]],
  [[39, 78], [112, 78], [137, 103], [201, 103]],
  [[12, 133], [86, 133], [112, 159], [158, 159], [201, 116]],
  [[74, 185], [151, 185], [190, 146], [218, 146], [230, 134]],
  [[451, 20], [391, 20], [345, 66], [291, 66], [267, 90]],
  [[465, 85], [382, 85], [363, 104], [279, 104]],
  [[432, 145], [361, 145], [329, 113], [279, 113]],
  [[464, 177], [375, 177], [351, 153], [277, 153], [257, 133]],
].map((points, index) => {
  const length = points.slice(1).reduce((sum, [x, y], next) => {
    const [previousX, previousY] = points[next];
    return sum + Math.hypot(x - previousX, y - previousY);
  }, 0);
  return { points, length, mint: index % 2 === 0 };
});

function tracePath(ctx, [[startX, startY], ...points]) {
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  for (const [x, y] of points) ctx.lineTo(x, y);
}

function dot(ctx, x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawTraces(ctx, time) {
  traces.forEach(({ points, length, mint }, index) => {
    const [[x, y]] = points;
    tracePath(ctx, points);
    ctx.lineWidth = 1.15;
    ctx.strokeStyle = mint ? '#69dbc27d' : '#a58cf479';
    ctx.stroke();

    const period = length + 68;
    const offset = ((time * (56 + index * 2) + index * 31) % period) - 24;
    ctx.setLineDash([24, period - 24]);
    ctx.lineDashOffset = -offset;
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = mint ? '#a1ffe9' : '#d1baff';
    ctx.stroke();
    ctx.setLineDash([]);
    dot(ctx, x, y, 4, mint ? '#6adcc4' : '#b699ff');
    dot(ctx, x, y, 2, '#151c29');
  });
}

function arc(ctx, radius, color, from = 0, to = Math.PI * 2) {
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(board.x, board.y, radius, from, to);
  ctx.stroke();
}

function drawChip(ctx, time) {
  const { x, y } = board;
  ctx.lineWidth = 1;
  arc(ctx, 59, '#af99fb71');
  ctx.lineDashOffset = 0;
  ctx.setLineDash([2, 4]);
  arc(ctx, 67, '#81dcc575');
  ctx.setLineDash([]);
  ctx.lineWidth = 2;
  arc(ctx, 67, '#94ffe2', time * .85, time * .85 + .56);
  arc(ctx, 59, '#c7abff', -time * .55 + 2.6, -time * .55 + 3.04);

  ctx.fillStyle = '#171c2b';
  ctx.fillRect(x - 34, y - 34, 68, 68);
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#9fe8d9';
  ctx.strokeRect(x - 34, y - 34, 68, 68);
  ctx.strokeStyle = '#beb1fe60';
  ctx.strokeRect(x - 27, y - 27, 54, 54);

  ctx.beginPath();
  for (const pin of [-20, -10, 0, 10, 20]) {
    ctx.moveTo(x + pin, y - 35);
    ctx.lineTo(x + pin, y - 41);
    ctx.moveTo(x + pin, y + 35);
    ctx.lineTo(x + pin, y + 41);
    ctx.moveTo(x - 35, y + pin);
    ctx.lineTo(x - 41, y + pin);
    ctx.moveTo(x + 35, y + pin);
    ctx.lineTo(x + 41, y + pin);
  }
  ctx.strokeStyle = '#a9e3da';
  ctx.stroke();

  ctx.fillStyle = '#e3fff9';
  ctx.font = '700 25px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GS', x, y + 1);
}

function mountCircuit(root) {
  const canvas = root.querySelector('canvas');
  const toggle = root.querySelector('button');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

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
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawTraces(ctx, elapsed / 1000);
    drawChip(ctx, elapsed / 1000);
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
    toggle.setAttribute('aria-label', paused ? 'Play circuit animation' : 'Pause circuit animation');
    syncMotion();
  });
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
if (circuit) mountCircuit(circuit);
