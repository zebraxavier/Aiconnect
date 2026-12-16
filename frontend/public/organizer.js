import { tracks, trackFor } from './pass.js';

const $ = selector => document.querySelector(selector);
const statusNames = { unpaid: 'Unpaid', review: 'Awaiting review', needs_update: 'New proof requested', confirmed: 'Confirmed' };
const mailNames = { none: 'Not sent', pending: 'Pending', sending: 'Sending', sent: 'Sent', failed: 'Delivery failed' };
const reviewMailLabels = { needs_update: 'Screenshot request email', confirmed: 'Confirmation email' };
const reasons = [
  'The screenshot is unclear. Please upload a sharper one.',
  'The amount does not match the pass fee.',
  'We could not find this payment. Please upload the screenshot that shows the UTR.',
  'This is not a payment screenshot.',
];
const dashboard = $('#dashboard');
const review = $('#review');
const deleteDialog = $('#delete-registration');
const workshopDate = $('#workshop-date');
let currentPage = 1;
let currentStatus = '';
let timer;
let sequence = 0;
let leaving = false;

function element(tag, value = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function actionButton(label, className, handler) {
  const button = element('button', label, className);
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}

const when = value => (value ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
// Verified students who have not paid keep their slot only until the hold expires.
const holdLabel = row => {
  if (row.status !== 'unpaid' || !row.email_verified) return '';
  return (row.hold_expires_at || 0) > Date.now() ? `Slot held until ${when(row.hold_expires_at)}` : 'Slot hold expired';
};

async function api(path, body, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(`/api/summit/admin/${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => { throw new Error('Could not reach the server. Check your connection and try again.'); });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) endSession();
    throw new Error(data.error || 'Something went wrong. Please try again.');
  }
  return data;
}

function listQuery() {
  return new URLSearchParams({ q: $('#search').value, status: currentStatus, interest: $('#interest').value, workshopDate: workshopDate.value, page: String(currentPage) });
}

function notice(message = '', type = '', target = $('#admin-notice')) {
  target.textContent = message;
  target.className = `notice ${type}`;
  target.hidden = !message;
}

function hideDashboard() {
  sequence++;
  clearTimeout(timer);
  if (deleteDialog.open) deleteDialog.close();
  if (review.open) review.close();
  dashboard.hidden = true;
  $('#records').replaceChildren();
  $('#review-content').replaceChildren();
}

function endSession() {
  leaving = true;
  hideDashboard();
  location.replace('/organizer/sign-in');
}

async function action(button, callback) {
  notice();
  if (button) button.disabled = true;
  try {
    await callback();
  } catch (error) {
    notice(error.message, 'error');
  } finally {
    if (button) button.disabled = false;
  }
}

function renderTabs(counts) {
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const tabs = [['', 'All', total], ...['review', 'needs_update', 'unpaid', 'confirmed'].map(status => [status, statusNames[status], counts[status] || 0])];
  const host = $('#status-tabs');
  if (!host.childElementCount) {
    for (const [status, label] of tabs) {
      const button = actionButton('', '', () => {
        currentStatus = status;
        currentPage = 1;
        action(null, load);
      });
      button.append(element('strong'), document.createTextNode(label));
      host.append(button);
    }
  }
  tabs.forEach(([status, , count], index) => {
    const button = host.children[index];
    button.querySelector('strong').textContent = String(count);
    button.classList.toggle('attention', status === 'review' && count > 0);
    button.setAttribute('aria-pressed', String(status === currentStatus));
  });
}

function renderInterests(counts) {
  const select = $('#interest');
  const selected = select.value;
  select.replaceChildren(new Option('All fields', ''), ...Object.keys(tracks).map(name => new Option(`${name} (${counts[name] || 0})`, name)));
  select.value = selected;
}

function renderWorkshopDates(dates) {
  const selected = workshopDate.value;
  workshopDate.replaceChildren(new Option('All dates', ''), ...dates.map(({ value, label, count }) => new Option(`${label} (${count})`, value)));
  workshopDate.value = selected;
}

function renderRecords(records) {
  const body = $('#records');
  body.replaceChildren();
  if (!records.length) {
    const filtered = currentStatus || $('#search').value || $('#interest').value || workshopDate.value;
    const empty = element('td', filtered ? 'No registrations match these filters.' : 'No registrations yet. They appear here as soon as a student saves their details.', 'empty-row');
    empty.colSpan = 5;
    const row = element('tr');
    row.append(empty);
    body.append(row);
  }
  for (const row of records) {
    const tableRow = element('tr');
    const person = element('td');
    person.append(element('strong', row.name), element('small', row.department ? `${row.college} · ${row.department}` : row.college), element('small', row.id, 'mono'));
    if (row.workshop_date_label) person.append(element('small', row.workshop_date_label));
    const contact = element('td');
    contact.append(element('span', row.email), element('small', row.phone), element('small', row.email_verified ? 'Email verified' : 'Email verification pending'));
    const track = element('td');
    const dot = element('span', '', 'track-dot');
    dot.dataset.track = trackFor(row.interest).slug;
    track.append(dot, document.createTextNode(row.interest));
    const payment = element('td');
    payment.append(element('span', statusNames[row.status], `status-chip ${row.status}`));
    if (row.status === 'unpaid' && row.deferred) payment.append(element('small', 'Pay later selected'));
    if (holdLabel(row)) payment.append(element('small', holdLabel(row)));
    if (row.status === 'review') payment.append(element('small', `Submitted ${when(row.submitted_at)}`));
    if (reviewMailLabels[row.status]) payment.append(element('small', `${reviewMailLabels[row.status]}: ${mailNames[row.mail_state]}`, row.mail_state === 'failed' ? 'mail-failed' : ''));
    const management = element('td');
    const button = actionButton(row.status === 'review' ? 'Review proof' : 'View details', 'secondary', () => openRecord(row));
    button.setAttribute('aria-label', `${button.textContent}: ${row.name}`);
    management.append(button);
    tableRow.append(person, contact, track, payment, management);
    body.append(tableRow);
  }
}

async function load() {
  clearTimeout(timer);
  const version = ++sequence;
  const data = await api(`list?${listQuery()}`).catch(error => {
    if (version === sequence) throw error;
  });
  if (version !== sequence) return;
  const pages = Math.max(1, Math.ceil(data.total / 25));
  if (currentPage > pages) {
    currentPage = pages;
    return load();
  }
  renderTabs(data.counts);
  renderInterests(data.interests);
  renderWorkshopDates(data.workshopDates);
  renderRecords(data.registrations);
  $('#page-label').textContent = `${data.total} ${data.total === 1 ? 'registration' : 'registrations'}, page ${currentPage} of ${pages}`;
  $('#previous').disabled = currentPage <= 1;
  $('#next').disabled = currentPage >= pages;
  dashboard.hidden = false;
  return data;
}

function recordTimeline(row) {
  const list = element('ol', '', 'progress-list');
  list.setAttribute('aria-label', 'Registration timeline');
  const steps = [
    ['Details saved', when(row.created_at), true],
    ['Email verified', '', row.email_verified],
    ['Payment proof received', when(row.submitted_at), Boolean(row.submitted_at)],
    ['Payment approved', when(row.approved_at), row.status === 'confirmed'],
    [row.status === 'needs_update' ? 'Screenshot request email sent' : 'Confirmation email sent', when(row.mail_sent_at), Boolean(reviewMailLabels[row.status] && row.mail_state === 'sent')],
  ];
  for (const [label, time, done] of steps) {
    const item = element('li', label, done ? 'done' : '');
    if (done && time) item.append(element('small', time));
    list.append(item);
  }
  return list;
}

function proofPanel(row) {
  const panel = element('div');
  const image = element('img', '', 'proof-image');
  image.alt = `Payment screenshot from ${row.name}`;
  image.src = `/api/summit/admin/${row.id}/proof`;
  const link = element('a', 'Open full-size screenshot', 'secondary');
  link.href = image.src;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const unavailable = element('p', 'The payment screenshot is unavailable.', 'muted');
  unavailable.hidden = true;
  image.addEventListener('error', () => {
    image.hidden = true;
    link.hidden = true;
    unavailable.hidden = false;
  });
  panel.append(image, link, unavailable);
  return panel;
}

function reviewControls(row) {
  const actions = element('div', '', 'review-actions');
  if (row.status !== 'review') {
    const label = `${row.mail_state === 'none' ? 'Send' : 'Retry'} ${reviewMailLabels[row.status].toLowerCase()}`;
    actions.append(actionButton(label, 'primary', () => reviewAction(row.id, 'retry_email')));
    return actions;
  }
  const label = element('label', 'Reason for requesting a new screenshot');
  const note = element('textarea');
  note.maxLength = 500;
  note.placeholder = 'The student sees this reason on their registration and in the email';
  label.append(note);
  const chips = element('div', '', 'reason-chips');
  for (const reason of reasons) chips.append(actionButton(reason, '', () => { note.value = reason; note.focus(); }));
  actions.append(
    element('p', 'Confirm the UTR, amount and payment date against the credit in the college bank account.', 'muted'),
    actionButton('Verify payment and send confirmation email', 'primary', () => reviewAction(row.id, 'approve', undefined, row.submitted_at)),
    label, chips,
    actionButton('Request new screenshot and send email', 'secondary danger', () => reviewAction(row.id, 'request_update', note.value, row.submitted_at)),
  );
  return actions;
}

function confirmDelete(row) {
  $('#delete-description').textContent = `This permanently removes the registration for ${row.name} (${row.id})${row.proof_type ? ' and its stored payment screenshot' : ''}.`;
  deleteDialog.returnValue = 'cancel';
  deleteDialog.showModal();
  deleteDialog.addEventListener('close', () => {
    if (deleteDialog.returnValue === 'delete') deleteRecord(row.id);
  }, { once: true });
}

function openRecord(row) {
  $('#review-title').textContent = row.name;
  const feedback = element('p', '', 'notice');
  feedback.hidden = true;
  feedback.setAttribute('role', 'status');
  const layout = element('div', '', 'review-layout');
  const information = element('div');
  const details = element('dl', '', 'record-details');
  const values = [
    ['Payment', statusNames[row.status]], ['Payment verified', row.status === 'confirmed' ? 'Yes' : 'No'], ['Pay later', row.status === 'unpaid' ? (row.deferred ? 'Yes' : 'No') : ''], ['Workshop slot', holdLabel(row)],
    ['Expected amount', row.payment_fee], ['UPI transaction reference (UTR)', row.payment_reference || (row.proof_type ? 'Unavailable' : '')],
    ['Reference', row.id], ['Workshop date', row.workshop_date_label || 'Not recorded'], ['College', row.college], ['Department', row.department || 'Not recorded'], ['Degree', row.degree], ['Field of interest', row.interest], ['Address', row.address],
    ['Email', `${row.email} (${row.email_verified ? 'verified' : 'verification pending'})`], ['Mobile', row.phone],
    ['Review note', row.review_note], [reviewMailLabels[row.status], reviewMailLabels[row.status] ? mailNames[row.mail_state] : ''], ['Last updated', when(row.updated_at)],
  ];
  for (const [label, value] of values) if (value) details.append(element('dt', label), element('dd', value));
  information.append(recordTimeline(row), details);
  if (row.proof_type) {
    layout.classList.add('with-proof');
    layout.append(proofPanel(row));
  }
  if (row.status === 'review' || (reviewMailLabels[row.status] && row.mail_state !== 'sent')) information.append(reviewControls(row));
  const deletion = element('div', '', 'review-actions');
  deletion.append(actionButton('Delete registration', 'secondary danger', () => confirmDelete(row)));
  information.append(deletion);
  layout.append(information);
  $('#review-content').replaceChildren(feedback, layout);
  if (!review.open) review.showModal();
  review.scrollTop = 0;
}

async function deleteRecord(id) {
  const feedback = $('#review-content .notice');
  const buttons = Array.from($('#review-content').querySelectorAll('button'));
  for (const button of buttons) button.disabled = true;
  try {
    const result = await api(id, undefined, 'DELETE');
    review.close();
    notice(result.cleanupPending ? 'Registration deleted. Stored file cleanup will retry automatically.' : 'Registration deleted.', 'success');
    await load().catch(() => notice('Registration deleted. Refresh the list to see the update.', 'error'));
  } catch (error) {
    notice(error.message, 'error', review.open ? feedback : $('#admin-notice'));
  } finally {
    for (const button of buttons) button.disabled = false;
  }
}

function outcome(operation, registration) {
  if (registration.status === 'review') return ['The student submitted a new screenshot.', 'success'];
  if (registration.status === 'needs_update') {
    if (registration.mail_state === 'sent') return ['Screenshot request email sent.', 'success'];
    if (registration.mail_state === 'sending') return ['The screenshot request email is being sent.', ''];
    if (registration.mail_state === 'failed') return ['Screenshot requested. Email delivery failed. Retry from this registration.', 'error'];
    return ['Screenshot requested. The email is pending.', ''];
  }
  if (registration.mail_state === 'sent') return [operation === 'approve' ? 'Payment approved and confirmation email sent.' : 'Confirmation email sent.', 'success'];
  if (registration.mail_state === 'sending') return ['The confirmation email is being sent.', ''];
  if (registration.mail_state === 'failed') return ['Payment is approved, but the email failed. Open this registration to retry it.', 'error'];
  return ['Payment is approved. The confirmation email is pending.', ''];
}

async function reviewAction(id, operation, note, submittedAt) {
  const feedback = $('#review-content .notice');
  feedback.hidden = true;
  const buttons = Array.from($('#review-content').querySelectorAll('button'));
  for (const control of buttons) control.disabled = true;
  try {
    const { registration } = await api(`${id}/review`, { action: operation, note, submittedAt });
    const message = outcome(operation, registration);
    if (currentStatus === 'review' && message[1] !== 'error') currentPage = 1;
    const refreshed = await load().catch(() => {
      notice('The review was saved. Refresh the list to see the update.', 'error');
      return null;
    });
    if (leaving) return;
    if (message[1] === 'error') {
      openRecord(registration);
      notice(...message, $('#review-content .notice'));
      return;
    }
    // Inside the review queue, move straight to the oldest remaining submission.
    const next = currentStatus === 'review' && refreshed?.registrations[0];
    if (refreshed) notice(...message);
    if (next) {
      openRecord(next);
      notice(`${message[0]} Showing the next submission.`, message[1], $('#review-content .notice'));
    } else {
      review.close();
    }
  } catch (error) {
    notice(error.message, 'error', review.open ? feedback : $('#admin-notice'));
  } finally {
    for (const control of buttons) control.disabled = false;
  }
}

$('#logout').addEventListener('click', event => action(event.currentTarget, async () => {
  await api('session', undefined, 'DELETE');
  endSession();
}));
$('#refresh').addEventListener('click', event => action(event.currentTarget, load));
$('#search').addEventListener('input', () => {
  clearTimeout(timer);
  sequence++;
  currentPage = 1;
  timer = setTimeout(() => action(null, load), 180);
});
for (const filter of [$('#interest'), workshopDate]) {
  filter.addEventListener('change', () => { currentPage = 1; action(null, load); });
}
$('#previous').addEventListener('click', () => { currentPage--; action(null, load); });
$('#next').addEventListener('click', () => { currentPage++; action(null, load); });
window.addEventListener('pagehide', event => { if (event.persisted) hideDashboard(); });
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
action(null, load);
