// The student pass: one component shared by the landing page, the form and the downloadable image.
const theme = getComputedStyle(document.documentElement);
const tone = name => theme.getPropertyValue(`--${name}`).trim();
const SKY = tone('ink');
const NAVY = tone('paper');
const VIOLET = tone('violet');
const SURFACE = tone('surface');

export const tracks = {
  'AI & Data Science': { slug: 'ai', label: 'AI & Data Science', color: tone('track-ai') },
  'Software Development': { slug: 'software', label: 'Software Development', color: tone('track-software') },
  'Cybersecurity': { slug: 'security', label: 'Cybersecurity', color: tone('track-security') },
  'Robotics & Engineering': { slug: 'robotics', label: 'Robotics & Engineering', color: tone('track-robotics') },
  'Design & Product': { slug: 'design', label: 'Design & Product', color: tone('track-design') },
  'Entrepreneurship': { slug: 'venture', label: 'Entrepreneurship', color: tone('track-venture') },
  'Other': { slug: 'other', label: 'Other', color: tone('track-other') },
};
const openTrack = { slug: 'open', label: 'Choose your interest', color: tone('track-open') };

export const trackFor = interest => (Object.prototype.hasOwnProperty.call(tracks, interest || '') ? tracks[interest] : openTrack);

function randomFrom(text) {
  let state = 2166136261;
  for (const character of text) state = Math.imul(state ^ character.codePointAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (random, low, high) => low + random() * (high - low);

// Older phone browsers have no roundRect. Square corners are a fine fallback there.
function roundedRect(ctx, x, y, width, height, radius) {
  if (ctx.roundRect) ctx.roundRect(x, y, width, height, radius);
  else ctx.rect(x, y, width, height);
}

function dot(ctx, x, y, radius, fill) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

// Each track has its own drawing vocabulary. All draw on a 320 x 180 board.
const art = {
  ai(ctx, random, color, reveal) {
    const layers = Array.from({ length: 5 }, (_, column) => {
      const count = 2 + Math.floor(random() * 4);
      return Array.from({ length: count }, (_, row) => [50 + column * 55, 90 + (row - (count - 1) / 2) * 32]);
    });
    layers.slice(1).forEach((layer, index) => {
      if (index / 4 > reveal) return;
      for (const [x, y] of layer) for (const [px, py] of layers[index]) {
        ctx.globalAlpha = random() > .62 ? 1 : .22;
        ctx.lineWidth = between(random, .7, 3);
        ctx.strokeStyle = random() > .5 ? color : SKY;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.bezierCurveTo(px + 30, py, x - 30, y, x, y);
        ctx.stroke();
      }
    });
    ctx.globalAlpha = 1;
    layers.forEach((layer, index) => {
      if (index / 5 > reveal) return;
      for (const [x, y] of layer) dot(ctx, x, y, between(random, 5, 11), random() > .4 ? color : SKY);
    });
  },
  software(ctx, random, color, reveal) {
    let depth = 0;
    for (let row = 0; row < 8; row++) {
      depth = Math.max(0, Math.min(4, depth + Math.floor(random() * 3) - 1));
      if (row / 8 > reveal) continue;
      let x = 22 + depth * 24;
      const parts = 1 + Math.floor(random() * 3);
      for (let part = 0; part < parts && x < 285; part++) {
        const width = Math.min(between(random, 22, 100), 300 - x);
        ctx.globalAlpha = random() > .72 ? .35 : 1;
        ctx.fillStyle = random() > .42 ? color : SKY;
        ctx.beginPath();
        roundedRect(ctx, x, 16 + row * 19, width, 12, 6);
        ctx.fill();
        x += width + 8;
      }
    }
    ctx.globalAlpha = 1;
  },
  security(ctx, random, color, reveal) {
    const x = 160 + between(random, -46, 46);
    const y = 90 + between(random, -14, 14);
    ctx.lineCap = 'butt';
    for (let ring = 0; ring < 13; ring++) {
      if (ring / 13 > reveal) break;
      let angle = random() * Math.PI * 2;
      const end = angle + Math.PI * 2;
      ctx.lineWidth = 7;
      while (angle < end - .25) {
        const sweep = Math.min(between(random, .3, 1.9), end - angle - .12);
        ctx.globalAlpha = random() > .74 ? .28 : 1;
        ctx.strokeStyle = random() > .36 ? color : SKY;
        ctx.beginPath();
        ctx.arc(x, y, 30 + ring * 13, angle, angle + sweep);
        ctx.stroke();
        angle += sweep + .2;
      }
    }
    ctx.globalAlpha = 1;
    dot(ctx, x, y, 17, SKY);
    dot(ctx, x, y - 3, 5, NAVY);
    ctx.fillStyle = NAVY;
    ctx.fillRect(x - 2.5, y - 2, 5, 12);
  },
  robotics(ctx, random, color, reveal) {
    ctx.lineCap = 'round';
    for (let arm = 0; arm < 5; arm++) {
      if (arm / 5 > reveal) break;
      let x = 56 + arm * 52;
      let y = 180;
      let angle = -Math.PI / 2 + between(random, -.3, .3);
      const tone = arm % 2 ? SKY : color;
      const joints = [[x, y]];
      for (let link = 0; link < 4; link++) {
        const length = between(random, 36, 54) - link * 5;
        x += Math.cos(angle) * length;
        y += Math.sin(angle) * length;
        joints.push([x, y]);
        angle += between(random, -.85, .85);
      }
      joints.slice(1).forEach(([toX, toY], index) => {
        const [fromX, fromY] = joints[index];
        ctx.strokeStyle = tone;
        ctx.lineWidth = 13 - index * 2.4;
        ctx.beginPath();
        ctx.moveTo(fromX, fromY);
        ctx.lineTo(toX, toY);
        ctx.stroke();
      });
      for (const [jointX, jointY] of joints) {
        dot(ctx, jointX, jointY, 8.5, tone);
        dot(ctx, jointX, jointY, 3.6, NAVY);
      }
    }
  },
  open(ctx, random, color, reveal) {
    const size = 40;
    for (let cell = 0; cell < 40; cell++) {
      if (cell / 40 > reveal) break;
      const turn = Math.floor(random() * 4);
      const tone = random();
      ctx.save();
      ctx.translate((cell % 8) * size + size / 2, Math.floor(cell / 8) * size - 10 + size / 2);
      ctx.rotate(turn * Math.PI / 2);
      ctx.fillStyle = tone > .62 ? color : tone > .34 ? SKY : VIOLET;
      ctx.beginPath();
      if (random() > .3) {
        ctx.moveTo(-size / 2, -size / 2);
        ctx.arc(-size / 2, -size / 2, size + .4, 0, Math.PI / 2);
      } else {
        ctx.arc(0, 0, size * .3, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();
    }
  },
};

function drawArt(ctx, { width, height, seed, interest, reveal = 1 }) {
  const track = trackFor(interest);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  const backdrop = ctx.createLinearGradient(0, height, width, 0);
  backdrop.addColorStop(0, NAVY);
  backdrop.addColorStop(0.54, SURFACE);
  backdrop.addColorStop(1, VIOLET);
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, width, height);
  const scale = Math.max(width / 320, height / 180);
  ctx.translate((width - 320 * scale) / 2, (height - 180 * scale) / 2);
  ctx.scale(scale, scale);
  (art[track.slug] || art.open)(ctx, randomFrom(`${track.slug}:${seed.trim().toLowerCase()}`), track.color, reveal);
  ctx.restore();
}

function mountArt(canvas, read) {
  const ctx = canvas.getContext('2d');
  let frame = 0;
  function paint(reveal = 1) {
    const { offsetWidth: width, offsetHeight: height } = canvas;
    if (!ctx || !width) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawArt(ctx, { width, height, reveal, ...read() });
  }
  new ResizeObserver(() => paint()).observe(canvas);
  return {
    paint,
    play() {
      cancelAnimationFrame(frame);
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return paint();
      const started = performance.now();
      const step = now => {
        const progress = Math.max(0, Math.min(1, (now - started) / 520));
        paint(progress);
        if (progress < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    },
  };
}

export function mountPass(root) {
  const part = name => root.querySelector(`[data-pass-${name}]`);
  let state = { name: '', college: '', degree: '', interest: '', id: '', status: '' };
  const picture = mountArt(part('art'), () => ({ seed: `${state.name}|${state.college}`, interest: state.interest }));

  function update(changes) {
    const previous = state;
    state = { ...state, ...changes };
    const name = state.name.trim();
    part('name').textContent = name || 'Your name';
    part('name').classList.toggle('pass-long', name.length > 18);
    part('college').textContent = [state.degree, state.college].map(value => value.trim()).filter(Boolean).join(', ') || 'Your college';
    part('track').textContent = trackFor(state.interest).label;
    part('id').textContent = state.id || 'Reference pending';
    part('status').textContent = state.status || 'Draft';
    root.dataset.track = trackFor(state.interest).slug;
    if (previous.interest !== state.interest) picture.play();
    else picture.paint();
  }
  update({});
  return { update };
}

function fitText(ctx, text, x, y, { width, size, weight, family, lineHeight, maxLines }) {
  let lines = [];
  let current = size;
  for (; current > 18; current -= 2) {
    ctx.font = `${weight} ${current}px ${family}`;
    lines = [''];
    for (const word of text.split(/\s+/)) {
      const candidate = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
      if (!lines.at(-1) || ctx.measureText(candidate).width <= width) lines[lines.length - 1] = candidate;
      else lines.push(word);
    }
    if (lines.length <= maxLines && lines.every(line => ctx.measureText(line).width <= width)) break;
  }
  lines.slice(0, maxLines).forEach((line, index) => ctx.fillText(line, x, y + index * current * lineHeight, width));
  return y + Math.min(lines.length, maxLines) * current * lineHeight;
}

export async function passImage({ name, college, degree, interest, id, workshopDateLabel }) {
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1520;
  const ctx = canvas.getContext('2d');
  const track = trackFor(interest);
  const display = tone('display');
  const body = tone('body');
  const frame = ctx.createLinearGradient(0, canvas.height, canvas.width, 0);
  frame.addColorStop(0, NAVY);
  frame.addColorStop(1, VIOLET);
  ctx.fillStyle = frame;
  ctx.fillRect(0, 0, 1080, 1520);
  ctx.save();
  ctx.beginPath();
  roundedRect(ctx, 70, 70, 940, 1380, 56);
  ctx.clip();
  ctx.fillStyle = SURFACE;
  ctx.fillRect(70, 70, 940, 1380);
  ctx.translate(70, 70);
  drawArt(ctx, { width: 940, height: 600, seed: `${name}|${college}`, interest });
  ctx.restore();
  ctx.textBaseline = 'top';
  ctx.fillStyle = SKY;
  ctx.font = `700 34px ${body}`;
  ctx.fillText('Exploring Agentic AI student pass', 130, 730);
  const after = fitText(ctx, name, 130, 800, { width: 820, size: 112, weight: 750, family: display, lineHeight: 1.08, maxLines: 2 });
  fitText(ctx, `${degree}, ${college}`, 130, after + 22, { width: 820, size: 38, weight: 400, family: body, lineHeight: 1.3, maxLines: 3 });
  ctx.fillStyle = track.color;
  ctx.fillRect(70, 1254, 940, 6);
  ctx.fillStyle = SKY;
  ctx.font = `600 32px ${body}`;
  ctx.fillText(track.label, 130, 1300);
  ctx.font = `600 44px ${tone('mono')}`;
  ctx.fillText(id, 130, 1350);
  if (workshopDateLabel) {
    ctx.textAlign = 'right';
    ctx.font = `700 34px ${body}`;
    ctx.fillText(workshopDateLabel, 950, 1354, 380);
  }
  return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The pass image could not be created.'))), 'image/png'));
}
