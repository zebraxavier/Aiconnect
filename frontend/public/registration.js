import { mountPass, passImage } from './pass.js';

const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => Array.from(parent.querySelectorAll(selector));
const detailsForm = $('#details');
const paymentForm = $('#payment');
const pass = mountPass($('[data-pass]'));
const email = $('#field-email');
const workshopDate = $('#field-workshopDate');
const defaultDateNote = $('#workshop-date-note').textContent;
const sendOtp = $('#send-email-otp');
const verifyOtp = $('#verify-email-otp');
const emailCode = $('#email-code');
const emailNote = $('#email-note');
const continueButton = $('#to-payment');
const otpDialog = $('#otp-dialog');
const resendOtp = $('#resend-email-otp');
const otpFeedback = $('#otp-feedback');
const statusNames = { unpaid: 'Payment due', review: 'In review', needs_update: 'New proof needed', confirmed: 'Confirmed' };
const maximumProof = 5 * 1024 * 1024;
let resendAt = 0;
let registration;
let settings;
let currentView = 'details';
let previewUrl = '';
let started = false;
let detailsBusy = false;
let paymentBusy = false;
let availableDates = [];
let eventDateSummary = $('[data-event-date]').textContent;

async function api(path, body, method = body === undefined ? 'GET' : 'POST') {
  const isForm = body instanceof FormData;
  const response = await fetch(`/api/summit${path}`, {
    method,
    headers: {
      ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
      ...(method === 'POST' ? { 'X-Summit-Registration': registration?.id || 'new' } : {}),
    },
    body: body && !isForm ? JSON.stringify(body) : body,
  }).catch(() => { throw new Error('Could not reach the server. Check your connection and try again.'); });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'Something went wrong. Please try again.');
    error.field = data.field;
    error.workshopSlots = data.workshopSlots;
    throw error;
  }
  return data;
}

function notice(message = '', type = '') {
  const item = $('#notice');
  item.textContent = message;
  item.className = `notice ${type}`;
  item.hidden = !message;
  if (message && type === 'error') item.scrollIntoView({ block: 'nearest' });
}

function show(view) {
  const active = { details: 1, payment: 2, status: 3 }[view];
  const paymentDue = view === 'status' && ['unpaid', 'needs_update'].includes(registration.status);
  const confirmed = view === 'status' && registration.status === 'confirmed';
  for (const item of $$('[data-step]')) {
    const step = Number(item.dataset.step);
    item.classList.toggle('done', (step < active && !(step === 2 && paymentDue)) || confirmed);
    if (step === active) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  }
  const changed = currentView !== view;
  currentView = view;
  for (const item of $$('[data-view]')) item.hidden = item.dataset.view !== view;
  // A returning student lands at the top of the page, with the pass in view.
  if (changed && started) {
    $(`[data-view="${view}"] h2`).focus({ preventScroll: true });
    $('[data-step][aria-current]').scrollIntoView({ block: 'start' });
  }
}

function syncPass() {
  if (!registration) return;
  const { name, college, degree, interest, id, status } = registration;
  $('[data-event-date]').textContent = registration.workshopDateLabel || eventDateSummary;
  pass.update({ name, college, degree, interest, id, status: registration.emailVerified ? statusNames[status] : 'Verify email' });
}

function paintTyped() {
  const data = new FormData(detailsForm);
  pass.update({ name: data.get('name'), college: data.get('college'), degree: data.get('degree'), interest: data.get('interest') || '' });
}

function rememberRegistration(data) {
  registration = data.registration;
  $('#new-registration-actions').hidden = !registration;
  if (data.settings) settings = data.settings;
  if (data.workshopSlots) {
    availableDates = data.workshopSlots;
    renderWorkshopDates(registration?.workshopDate || workshopDate.value);
  }
  resendAt = Date.now() + (registration?.emailResendIn || 0);
}

$('#new-registration').addEventListener('click', event => {
  if (detailsBusy || paymentBusy) return;
  if (!window.confirm('Start a blank form for another student? This browser will switch away from your saved registration.')) return;
  action(event.currentTarget, async () => {
    await api('/registration/new', {});
    try { sessionStorage.removeItem('summit-draft-name'); } catch { /* storage is optional */ }
    location.replace('/register');
  });
});

const matchesEmail = () => registration?.email === email.value.trim().toLowerCase();

function renderWorkshopDates(selected = workshopDate.value) {
  const ownedDate = (matchesEmail() || !registration?.emailVerified) && registration?.workshopDate;
  const options = availableDates.map(({ value, label, remaining, closed }) => {
    const full = remaining === 0 && value !== ownedDate;
    const option = new Option(closed ? `${label} — Booking closed` : full ? `${label} — Slots booked` : label, value);
    option.disabled = closed || full;
    if (closed) option.dataset.closed = '';
    return option;
  });
  if (ownedDate && !options.some(option => option.value === ownedDate)) {
    options.push(new Option(registration.workshopDateLabel, ownedDate));
  }
  workshopDate.replaceChildren(new Option('Choose one workshop date', ''), ...options);
  workshopDate.value = options.some(option => option.value === selected) ? selected : '';
  $('#workshop-date-note').textContent = options.length && options.every(option => option.disabled)
    ? 'No workshop dates are open for booking.' : defaultDateNote;
}

function renderEmailControls() {
  const matches = matchesEmail();
  const verified = matches && registration.emailVerified;
  const sent = matches && registration.emailCodeSent;
  const seconds = matches ? Math.max(0, Math.ceil((resendAt - Date.now()) / 1000)) : 0;
  const busy = !started || detailsBusy;
  $('#new-email-note').hidden = !registration?.emailVerified || !email.value.trim() || matches;
  // Once a code is on its way the button only reopens the popup; resending lives inside it, behind a countdown.
  sendOtp.disabled = busy || verified;
  sendOtp.classList.toggle('verified', Boolean(verified));
  sendOtp.textContent = verified ? '✓ Email verified' : sent ? 'Enter OTP' : 'Send OTP';
  verifyOtp.disabled = busy || !sent || !/^\d{6}$/.test(emailCode.value);
  resendOtp.disabled = busy || !matches || verified || seconds > 0;
  resendOtp.textContent = seconds ? `Resend OTP in ${seconds}s` : 'Resend OTP';
  continueButton.disabled = busy;
}
setInterval(() => { if (currentView === 'details') renderEmailControls(); }, 1000);

function renderPayment() {
  notice();
  const qr = $('#qr-image');
  if (settings.qr) qr.src = settings.qr;
  qr.hidden = !settings.qr;
  $('#qr-unavailable').hidden = Boolean(settings.qr);
  const saveQr = $('#save-qr');
  saveQr.hidden = !settings.qr;
  if (settings.qr) saveQr.href = settings.qr;
  $('#payee').textContent = settings.payee ? `Pay to ${settings.payee}` : '';
  $('#payment-help').textContent = settings.qr
    ? `Pay ${settings.fee} and check the payee name in your UPI app before you confirm. ${holdMessage()}`.trim()
    : 'The payment QR is not ready yet. Your registration is saved, so you can return later.';
  $('#upi-row').hidden = !settings.upiId;
  $('#upi-id').textContent = settings.upiId || '';
  const upi = $('#open-upi');
  upi.hidden = !settings.upiLink;
  if (settings.upiLink) upi.href = settings.upiLink;
  $('#submit-proof').disabled = !settings.qr;
  $('#pay-later').hidden = registration.status !== 'unpaid';
  $('#edit-details').hidden = registration.status !== 'unpaid';
  show('payment');
}

const holdTime = value => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

// Unpaid students keep their slot only for a limited time, so tell them the deadline.
function holdMessage() {
  if (registration?.status !== 'unpaid' || registration.slotHeldUntil === null || registration.slotHeldUntil === undefined) return '';
  if (registration.slotHoldExpired) return 'Your slot hold has expired. Pay now while slots remain, or choose another date if this one is full.';
  return `Your slot is held until ${holdTime(registration.slotHeldUntil)} IST. Submit your payment before then or the slot may go to another student.`;
}

function renderStatus() {
  const byStatus = {
    unpaid: ['Your details are saved', holdMessage() || 'Return to this page in the same browser to complete your payment.'],
    review: ['Payment under review', 'We received your screenshot. You’ll receive a confirmation email once an organizer verifies your payment.'],
    needs_update: ['A new screenshot is needed', registration.reviewNote || 'The organizer requested a new payment screenshot.'],
    confirmed: ['You’re in. Pass confirmed.', 'The organizer verified your payment. Save your pass image and keep your reference handy.'],
  };
  const [title, copyText] = byStatus[registration.status];
  $('#status-title').textContent = title;
  $('#status-copy').textContent = copyText;
  $('#registration-id').textContent = registration.id;
  const resume = $('#resume-payment');
  resume.hidden = !['unpaid', 'needs_update'].includes(registration.status);
  resume.textContent = registration.status === 'unpaid' ? 'Return to payment' : 'Upload new screenshot';
  $('#save-pass').hidden = registration.status !== 'confirmed';
  $('#refresh-status').hidden = registration.status === 'confirmed';
  show('status');
}

function routeRegistration() {
  if (!registration) return show('details');
  syncPass();
  if (!registration.emailVerified) return show('details');
  if (registration.status === 'unpaid' && !registration.deferred) return renderPayment();
  return renderStatus();
}

async function action(button, operation) {
  if (button.hasAttribute('aria-busy')) return;
  notice();
  button.setAttribute('aria-busy', 'true');
  button.disabled = true;
  try {
    await operation();
  } catch (error) {
    if (['email', 'workshopDate'].includes(error.field) && currentView === 'details') {
      if (error.workshopSlots) {
        availableDates = error.workshopSlots;
        renderWorkshopDates();
      }
      paintFieldError(error.field, error.message);
      $(`#field-${error.field}`).focus();
    } else {
      notice(error.message, 'error');
    }
  } finally {
    button.removeAttribute('aria-busy');
    button.disabled = false;
  }
}

async function paymentAction(button, operation) {
  if (paymentBusy || $('#new-registration').hasAttribute('aria-busy')) return;
  paymentBusy = true;
  const controls = [$('#submit-proof'), $('#pay-later'), $('#edit-details'), $('#new-registration')];
  for (const control of controls) control.disabled = true;
  try {
    await action(button, operation);
  } finally {
    paymentBusy = false;
    for (const control of controls) control.disabled = false;
    $('#submit-proof').disabled = !settings.qr;
  }
}

/* Student details */
const messages = {
  workshopDate: 'Choose one workshop date.',
  name: 'Enter your full name.', college: 'Enter your college or university.', degree: 'Enter your degree or programme.',
  department: 'Enter your department.',
  address: 'Enter your address.', email: 'Enter an email address like you@example.com.',
  phone: 'Enter a 10-digit Indian mobile number or include the country code.', interest: 'Choose a field of interest.',
};

function fieldProblem(name) {
  const chosenDate = name === 'workshopDate' && workshopDate.selectedOptions[0];
  if (chosenDate?.disabled) return chosenDate.hasAttribute('data-closed') ? 'Booking for this date has closed. Choose another workshop date.' : 'Slots booked for this date. Choose another workshop date.';
  const value = String(new FormData(detailsForm).get(name) || '').trim();
  if (!value) return messages[name];
  if (name === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return messages.email;
  if (name === 'phone') {
    const digits = value.replace(/[\s()-]/g, '');
    if (!/^[6-9]\d{9}$/.test(digits) && !/^\+[1-9]\d{7,14}$/.test(digits)) return messages.phone;
  }
  return '';
}

function paintFieldError(name, problem) {
  const anchor = $(`#field-${name}`);
  const id = `error-${name}`;
  let item = $(`#${id}`);
  if (!problem) {
    item?.remove();
    anchor.removeAttribute('aria-invalid');
    if (name === 'workshopDate') anchor.setAttribute('aria-describedby', 'workshop-date-note');
    else anchor.removeAttribute('aria-describedby');
    return;
  }
  if (!item) {
    item = document.createElement('span');
    item.id = id;
    item.className = 'field-error';
    (name === 'interest' ? anchor : name === 'email' ? $('#email-fields') : anchor.parentElement).append(item);
  }
  item.textContent = problem;
  if (name !== 'interest') anchor.setAttribute('aria-invalid', 'true');
  anchor.setAttribute('aria-describedby', name === 'workshopDate' ? `workshop-date-note ${id}` : id);
}

function validateDetails() {
  const broken = Object.keys(messages).filter(name => {
    const problem = fieldProblem(name);
    paintFieldError(name, problem);
    return problem;
  });
  // Focus follows the order on screen.
  $$('input, select', detailsForm).find(control => broken.includes(control.name))?.focus();
  return !broken.length;
}

detailsForm.noValidate = true;
detailsForm.addEventListener('input', event => {
  const { name } = event.target;
  if ($(`#error-${name}`)) paintFieldError(name, fieldProblem(name));
  if (['name', 'college', 'degree', 'interest'].includes(name)) paintTyped();
  if (name === 'email') {
    renderWorkshopDates();
    emailCode.value = '';
    emailNote.hidden = true;
    if (registration) pass.update({ status: matchesEmail() && registration.emailVerified ? statusNames[registration.status] : 'Verify email' });
    renderEmailControls();
  }
});
detailsForm.addEventListener('focusout', event => {
  const { name, value } = event.target;
  if (messages[name] && name !== 'interest' && value.trim()) paintFieldError(name, fieldProblem(name));
});
async function saveForm() {
  rememberRegistration(await api('/registration', Object.fromEntries(new FormData(detailsForm))));
  try { sessionStorage.removeItem('summit-draft-name'); } catch { /* storage is optional */ }
  syncPass();
}

async function detailsAction(button, operation) {
  if (!started || detailsBusy || $('#new-registration').hasAttribute('aria-busy')) return;
  detailsBusy = true;
  $('#new-registration').disabled = true;
  renderEmailControls();
  try {
    await action(button, operation);
  } finally {
    detailsBusy = false;
    $('#new-registration').disabled = false;
    renderEmailControls();
  }
}

/* Email OTP popup */
function otpNotice(message = '', type = '') {
  otpFeedback.textContent = message;
  otpFeedback.className = `notice ${type}`;
  otpFeedback.hidden = !message;
}

function openOtp(message = '') {
  $('#otp-email').textContent = registration.email;
  emailCode.value = '';
  emailNote.hidden = true;
  otpNotice(message, message ? 'success' : '');
  renderEmailControls();
  if (!otpDialog.open) otpDialog.showModal();
  emailCode.focus();
}

// Like detailsAction, but errors show inside the popup the student is looking at.
async function otpAction(button, operation) {
  if (!started || detailsBusy || $('#new-registration').hasAttribute('aria-busy')) return false;
  detailsBusy = true;
  $('#new-registration').disabled = true;
  button.setAttribute('aria-busy', 'true');
  otpNotice();
  renderEmailControls();
  try {
    await operation();
    return true;
  } catch (error) {
    if (['email', 'workshopDate'].includes(error.field)) {
      otpDialog.close();
      if (error.workshopSlots) {
        availableDates = error.workshopSlots;
        renderWorkshopDates();
      }
      paintFieldError(error.field, error.message);
      $(`#field-${error.field}`).focus();
    } else {
      otpNotice(error.message, 'error');
    }
    return false;
  } finally {
    detailsBusy = false;
    button.removeAttribute('aria-busy');
    $('#new-registration').disabled = false;
    renderEmailControls();
  }
}

sendOtp.addEventListener('click', () => {
  // A valid code was already sent, so open the popup instead of sending another one.
  if (matchesEmail() && registration.emailCodeSent && !registration.emailVerified) return openOtp();
  if (!validateDetails()) return;
  detailsAction(sendOtp, async () => {
    await saveForm();
    if (!matchesEmail() || registration.emailVerified) return;
    if (registration.emailCodeSent) return openOtp();
    rememberRegistration(await api('/otp/email/send', {}));
    if (!matchesEmail() || registration.emailVerified) return;
    openOtp('We emailed your verification code.');
  });
});

resendOtp.addEventListener('click', () => otpAction(resendOtp, async () => {
  rememberRegistration(await api('/otp/email/send', {}));
  emailCode.value = '';
  otpNotice('We sent a new OTP. Use the latest code.', 'success');
  emailCode.focus();
}));

$('#close-otp').addEventListener('click', () => {
  otpDialog.close();
  email.focus();
});

otpDialog.addEventListener('close', () => {
  if (!matchesEmail() || !registration.emailCodeSent || registration.emailVerified) return;
  emailNote.textContent = 'Your OTP is on its way. Select "Enter OTP" to type it.';
  emailNote.hidden = false;
});

async function verifyEmail() {
  if (verifyOtp.disabled) return;
  let data;
  const verified = await otpAction(verifyOtp, async () => {
    try {
      data = await api('/otp/email/verify', { code: emailCode.value });
    } catch (error) {
      emailCode.select();
      // The code may have expired or run out of attempts; refresh so the buttons match.
      await api('/registration').then(rememberRegistration).catch(() => {});
      throw error;
    }
    // Store the result before otpAction redraws the buttons.
    rememberRegistration(data);
    emailCode.value = '';
  });
  if (!verified) return;
  syncPass();
  emailNote.hidden = true;
  otpDialog.close();
  if (data.recovered) {
    // This email was already registered, so show that registration instead of the new draft.
    fillDetails();
    routeRegistration();
    notice('This email was already registered. We opened that registration on this device.', 'success');
    return;
  }
  if (matchesEmail() && registration.emailVerified) {
    notice('Email verified. Continue to payment.', 'success');
    continueButton.focus();
  }
}

verifyOtp.addEventListener('click', verifyEmail);
emailCode.addEventListener('input', () => {
  emailCode.value = emailCode.value.replace(/\D/g, '').slice(0, 6);
  renderEmailControls();
  if (emailCode.value.length === 6) verifyEmail();
});
emailCode.addEventListener('keydown', event => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  verifyEmail();
});

detailsForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!validateDetails()) return;
  detailsAction(continueButton, async () => {
    await saveForm();
    if (!matchesEmail() || !registration.emailVerified) throw new Error('Verify your email before continuing to payment.');
    renderPayment();
  });
});

function fillDetails() {
  for (const name of Object.keys(messages)) {
    detailsForm.elements.namedItem(name).value = registration[name] ?? '';
    paintFieldError(name, '');
  }
}

$('#edit-details').addEventListener('click', () => {
  notice();
  fillDetails();
  renderEmailControls();
  show('details');
});

/* Payment and status */
$('#resume-payment').addEventListener('click', renderPayment);
$('#refresh-status').addEventListener('click', event => action(event.currentTarget, async () => {
  rememberRegistration(await api('/registration'));
  routeRegistration();
  if (registration?.status === 'review') notice('Still under review. You will also get an email when it is confirmed.');
}));
$('#pay-later').addEventListener('click', event => paymentAction(event.currentTarget, async () => {
  rememberRegistration(await api('/defer', {}));
  syncPass();
  renderStatus();
}));

async function copy(button, text) {
  const label = button.dataset.label ||= button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Copy failed';
  }
  setTimeout(() => { button.textContent = label; }, 1800);
}
$('#copy-reference').addEventListener('click', event => copy(event.currentTarget, registration.id));
$('#copy-upi').addEventListener('click', event => copy(event.currentTarget, settings.upiId));
$('#save-pass').addEventListener('click', event => action(event.currentTarget, async () => {
  const url = URL.createObjectURL(await passImage(registration));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${registration.id}.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}));

const proof = $('#proof');
const zone = $('#upload-zone');

function proofProblem() {
  const file = proof.files[0];
  if (!file) return 'Choose a payment screenshot.';
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return 'Choose a PNG, JPG or WebP screenshot.';
  return file.size > maximumProof ? 'Choose a screenshot up to 5 MB.' : '';
}

function paintProof() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  const file = proof.files[0];
  const problem = file ? proofProblem() : '';
  previewUrl = file && !problem ? URL.createObjectURL(file) : '';
  const preview = $('#proof-preview');
  preview.hidden = !previewUrl;
  if (previewUrl) preview.src = previewUrl;
  else preview.removeAttribute('src');
  const size = file && (file.size < 1024 * 1024 ? `${Math.ceil(file.size / 1024)} KB` : `${(file.size / 1024 / 1024).toFixed(1)} MB`);
  $('#upload-title').textContent = file ? 'Choose a different screenshot' : 'Choose or drop a screenshot';
  $('#file-name').textContent = file ? `${file.name} (${size})` : 'PNG, JPG or WebP, up to 5 MB';
  notice(problem, problem ? 'error' : '');
}
proof.addEventListener('change', paintProof);
for (const type of ['dragenter', 'dragover']) zone.addEventListener(type, () => zone.classList.add('dragging'));
for (const type of ['dragleave', 'drop']) zone.addEventListener(type, () => zone.classList.remove('dragging'));

paymentForm.noValidate = true;
paymentForm.addEventListener('submit', event => {
  event.preventDefault();
  paymentAction($('#submit-proof'), async () => {
    const problem = proofProblem();
    if (problem) throw new Error(problem);
    const reference = paymentForm.elements.reference;
    const utr = reference.value.replace(/\s/g, '');
    if (!/^\d{12}$/.test(utr)) {
      reference.focus();
      throw new Error('Enter the 12-digit UPI reference (UTR/RRN) from your payment receipt.');
    }
    const data = new FormData(paymentForm);
    data.set('reference', utr);
    rememberRegistration(await api('/proof', data));
    paymentForm.reset();
    paintProof();
    syncPass();
    renderStatus();
  });
});

/* Start */
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
api('/registration').then(data => {
  rememberRegistration(data);
  if (data.event) {
    eventDateSummary = data.event.date;
    for (const key of ['date', 'time', 'venue']) $(`[data-event-${key}]`).textContent = data.event[key];
    $('[data-event-contact]').textContent = `Questions: ${data.event.contact}`;
    $('[data-event-contact]').hidden = false;
  }
  for (const node of $$('[data-fee]')) node.textContent = settings.fee || 'To be announced';
  if (!registration) {
    const requested = new URL(location.href).searchParams.get('interest');
    if (requested && $$('[name="interest"]', detailsForm).some(option => option.value === requested)) detailsForm.elements.interest.value = requested;
    if (!detailsForm.elements.name.value) {
      try { detailsForm.elements.name.value = sessionStorage.getItem('summit-draft-name') || ''; } catch { /* storage is optional */ }
    }
    paintTyped();
  } else fillDetails();
  routeRegistration();
  started = true;
  renderEmailControls();
}).catch(error => notice(error.message, 'error'));
