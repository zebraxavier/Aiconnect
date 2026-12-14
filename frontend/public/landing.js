import { mountPass } from './pass.js';

const $ = selector => document.querySelector(selector);
const pass = mountPass($('[data-pass]'));
const nameInput = $('[data-name-input]');

// Kept for this tab only, so the form can open with the name already filled in.
const draft = {
  read() { try { return sessionStorage.getItem('summit-draft-name') || ''; } catch { return ''; } },
  write(value) { try { sessionStorage.setItem('summit-draft-name', value); } catch { /* storage is optional */ } },
};

nameInput.value = draft.read();
pass.update({ name: nameInput.value });
nameInput.addEventListener('input', () => {
  draft.write(nameInput.value);
  pass.update({ name: nameInput.value });
});
$('[data-name-form]').addEventListener('submit', event => {
  event.preventDefault();
  location.assign('/register');
});

const stage = $('.finale-pass');
if (matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
  stage.addEventListener('pointermove', event => {
    const box = stage.getBoundingClientRect();
    stage.style.setProperty('--swing', `${((event.clientX - box.left) / box.width - .5) * -7}deg`);
  });
  stage.addEventListener('pointerleave', () => stage.style.removeProperty('--swing'));
}

// Line breaks may only fall after a comma or a dash.
const tied = value => value.replace(/([^,–]) /g, '$1\u00a0');

fetch('/api/summit/event').then(response => (response.ok ? response.json() : null)).then(event => {
  if (!event) return;
  for (const { value, closed } of event.dates || []) {
    const item = document.querySelector(`[data-event-dates] time[datetime="${value}"]`)?.parentElement;
    if (item && closed) {
      item.classList.add('closed');
      item.title = 'Booking closed';
    }
  }
  if (!event.dates && event.date) {
    $('[data-event-date-label]').textContent = 'Workshop date';
    $('[data-event-dates]').hidden = true;
    const date = $('[data-event-date]');
    date.textContent = event.date;
    date.hidden = false;
  }
  for (const key of ['time', 'venue', 'fee']) {
    if (event[key]) for (const node of document.querySelectorAll(`[data-event-${key}]`)) node.textContent = key === 'venue' ? event[key] : tied(event[key]);
  }
}).catch(() => { /* the page keeps the default details in its HTML */ });
