const $ = (selector, parent = document) => parent.querySelector(selector);
const detailsForm = $('#details');
const paymentForm = $('#payment');
const labels = { email: 'Email', phone: 'Mobile' };
let registration;
let settings;

async function api(path, body, method = body === undefined ? 'GET' : 'POST') {
  const isForm = body instanceof FormData;
  const response = await fetch(`/api/summit${path}`, {
    method,
    headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: body && !isForm ? JSON.stringify(body) : body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

function notice(message = '', type = '') {
  const item = $('#notice');
  item.textContent = message;
  item.className = `notice ${type}`;
  item.hidden = !message;
}

function show(view, focus = true) {
  const active = { details: 1, verify: 2, payment: 3, status: 3 }[view];
  $('.steps').dataset.stage = active;
  for (const item of document.querySelectorAll('[data-step]')) {
    const step = Number(item.dataset.step);
    item.classList.toggle('done', step < active);
    if (step === active) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
    $('span', item).textContent = step < active ? '✓' : step;
  }
  for (const item of document.querySelectorAll('[data-view]')) item.hidden = item.dataset.view !== view;
  if (focus) $(`[data-view="${view}"] h2`).focus();
}

function renderVerification() {
  for (const form of document.querySelectorAll('[data-channel]')) {
    const channel = form.dataset.channel;
    const verified = registration[`${channel}Verified`];
    $('[data-contact]', form).textContent = registration[channel];
    const button = $('[data-send]', form);
    button.disabled = verified;
    button.classList.toggle('verified', verified);
    button.textContent = verified ? '✓ Verified' : registration[`${channel}CodeSent`] ? 'Resend code' : 'Send code';
    $('[data-code-row]', form).hidden = verified || !registration[`${channel}CodeSent`];
    if (verified) $('[data-channel-note]', form).hidden = true;
  }
  $('#to-payment').disabled = !registration.emailVerified || !registration.phoneVerified;
  show('verify');
}

function renderPayment() {
  notice();
  const qr = $('#qr-image');
  if (settings.qr) qr.src = settings.qr;
  qr.hidden = !settings.qr;
  $('#qr-unavailable').hidden = Boolean(settings.qr);
  $('#payee').textContent = settings.payee || '';
  $('#payment-help').textContent = settings.demo
    ? 'Demo QR. Use a sample screenshot to try the review process.'
    : settings.qr ? 'Check the payee name before completing your UPI payment.' : 'The payment QR is pending. You can save your registration and return later.';
  $('#submit-proof').disabled = !settings.qr;
  show('payment');
}

function renderStatus() {
  const byStatus = {
    unpaid: ['Your details are saved', 'You can return on this browser to complete payment whenever you’re ready.'],
    review: ['Payment under review', 'Your screenshot was received. Once the organizer verifies the payment, you’ll receive a confirmation email.'],
    needs_update: ['Upload a new screenshot', registration.reviewNote || 'The organizer requested a new payment screenshot.'],
    confirmed: ['Your registration is confirmed', 'The organizer has verified your payment. Your registration reference is below.'],
  };
  const [title, copy] = byStatus[registration.status];
  $('#status-title').textContent = title;
  $('#status-copy').textContent = copy;
  $('#registration-id').textContent = registration.id;
  const resume = $('#resume-payment');
  resume.hidden = !['unpaid', 'needs_update'].includes(registration.status);
  resume.textContent = registration.status === 'unpaid' ? 'Return to payment' : 'Upload new screenshot';
  $('#refresh-status').hidden = registration.status === 'confirmed';
  show('status');
}

function routeRegistration(focus = true) {
  if (!registration) return show('details', focus);
  const interest = detailsForm.elements.interest;
  if (interest.value !== registration.interest) {
    interest.value = registration.interest;
    interest.dispatchEvent(new Event('change'));
  }
  if (!registration.emailVerified || !registration.phoneVerified) return renderVerification();
  if (registration.status === 'unpaid' && !registration.deferred) return renderPayment();
  return renderStatus();
}

async function action(button, operation) {
  notice();
  button?.setAttribute('aria-busy', 'true');
  if (button) button.disabled = true;
  try {
    await operation();
  } catch (error) {
    notice(error.message, 'error');
  } finally {
    button?.removeAttribute('aria-busy');
    if (button && !button.classList.contains('verified')) button.disabled = false;
  }
}

detailsForm.addEventListener('submit', event => {
  event.preventDefault();
  action(event.submitter, async () => {
    registration = (await api('/registration', Object.fromEntries(new FormData(detailsForm)))).registration;
    routeRegistration();
  });
});

for (const form of document.querySelectorAll('[data-channel]')) {
  const channel = form.dataset.channel;
  const note = $('[data-channel-note]', form);
  $('[data-send]', form).addEventListener('click', event => action(event.currentTarget, async () => {
    const data = await api(`/otp/${channel}/send`, {});
    registration = data.registration;
    renderVerification();
    note.textContent = data.demoCode ? `Demo code: ${data.demoCode}` : `${labels[channel]} code sent.`;
    note.hidden = false;
    $('input', form).focus();
  }));
  form.addEventListener('submit', event => {
    event.preventDefault();
    action(event.submitter, async () => {
      ({ registration, settings } = await api(`/otp/${channel}/verify`, { code: form.elements.code.value }));
      form.reset();
      renderVerification();
      if (registration.emailVerified && registration.phoneVerified) $('#to-payment').focus();
    });
  });
}

$('#edit-details').addEventListener('click', () => {
  notice();
  for (const name of ['name', 'college', 'degree', 'interest', 'email', 'phone', 'address']) {
    detailsForm.elements.namedItem(name).value = registration[name];
  }
  for (const form of document.querySelectorAll('[data-channel]')) {
    form.reset();
    $('[data-channel-note]', form).hidden = true;
  }
  show('details');
});
$('#to-payment').addEventListener('click', renderPayment);
$('#resume-payment').addEventListener('click', renderPayment);
$('#refresh-status').addEventListener('click', event => action(event.currentTarget, async () => {
  ({ registration, settings } = await api('/registration'));
  routeRegistration();
}));
$('#pay-later').addEventListener('click', event => action(event.currentTarget, async () => {
  registration = (await api('/defer', {})).registration;
  renderStatus();
}));

$('#proof').addEventListener('change', event => {
  $('#file-name').textContent = event.target.files[0]?.name || 'PNG, JPG or WebP · up to 5 MB';
});
paymentForm.addEventListener('submit', event => {
  event.preventDefault();
  action(event.submitter, async () => {
    if ($('#proof').files[0]?.size > 5 * 1024 * 1024) throw new Error('Choose a screenshot under 5 MB.');
    registration = (await api('/proof', new FormData(paymentForm))).registration;
    paymentForm.reset();
    $('#file-name').textContent = 'PNG, JPG or WebP · up to 5 MB';
    renderStatus();
  });
});

for (const button of detailsForm.querySelectorAll('button')) button.disabled = true;
api('/registration').then(data => {
  ({ settings, registration } = data);
  if (!registration) {
    const requestedInterest = new URL(location.href).searchParams.get('interest');
    const interest = detailsForm.elements.interest;
    if (requestedInterest && Array.from(interest.options).some(option => option.value === requestedInterest)) {
      interest.value = requestedInterest;
      interest.dispatchEvent(new Event('change'));
    }
  }
  for (const node of document.querySelectorAll('[data-fee]')) node.textContent = settings.fee || 'Fee pending';
  detailsForm.querySelector('button').disabled = false;
  routeRegistration(false);
}).catch(error => notice(error.message, 'error'));
