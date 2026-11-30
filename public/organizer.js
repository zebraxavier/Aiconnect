const $ = selector => document.querySelector(selector);
const statusNames = { unpaid: 'Unpaid', review: 'Awaiting review', needs_update: 'New proof requested', confirmed: 'Confirmed' };
const mailNames = { none: '—', pending: 'Pending', sending: 'Sending', sent: 'Sent', failed: 'Delivery failed' };
const loginPanel = $('#login-panel');
const dashboard = $('#dashboard');
const review = $('#review');
let currentPage = 1;
let timer;
let sequence = 0;

function element(tag, value = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

async function api(path, body, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(`/api/summit/admin/${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== 'session') showLogin();
    throw new Error(data.error || 'Something went wrong. Please try again.');
  }
  return data;
}

function notice(message = '', type = '', target = $('#admin-notice')) {
  target.textContent = message;
  target.className = `notice ${type}`;
  target.hidden = !message;
}

function showLogin() {
  if (review.open) review.close();
  dashboard.hidden = true;
  loginPanel.hidden = false;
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

function renderRecords(records) {
  const body = $('#records');
  body.replaceChildren();
  if (!records.length) {
    const empty = element('td', 'No registrations found.');
    empty.colSpan = 5;
    body.append(element('tr'));
    body.firstChild.append(empty);
  }
  for (const row of records) {
    const tableRow = element('tr');
    const person = element('td', row.name);
    person.append(element('small', `${row.college} · ${row.id}`));
    const contact = element('td', row.email);
    contact.append(element('small', row.phone));
    const verification = element('td', `${Number(row.email_verified) + Number(row.phone_verified)} of 2 verified`);
    const payment = element('td');
    payment.append(element('span', statusNames[row.status], `status-chip ${row.status}`));
    if (row.status === 'confirmed') payment.append(element('small', `Email: ${mailNames[row.mail_state]}`));
    const management = element('td');
    const button = element('button', row.status === 'review' ? 'Review proof' : 'View details', 'secondary');
    button.addEventListener('click', () => openRecord(row));
    management.append(button);
    tableRow.append(person, contact, verification, payment, management);
    body.append(tableRow);
  }
}

async function load() {
  const version = ++sequence;
  const query = new URLSearchParams({ q: $('#search').value, status: $('#filter').value, page: String(currentPage) });
  const data = await api(`list?${query}`);
  if (version !== sequence) return;
  const pages = Math.max(1, Math.ceil(data.total / 25));
  if (currentPage > pages) {
    currentPage = pages;
    return load();
  }
  const stats = [['All registrations', Object.values(data.counts).reduce((total, count) => total + count, 0)], ['Unpaid', data.counts.unpaid || 0], ['Awaiting review', data.counts.review || 0], ['Confirmed', data.counts.confirmed || 0]];
  $('#stats').replaceChildren(...stats.map(([label, value]) => {
    const card = element('div', '', 'stat');
    card.append(element('strong', String(value)), document.createTextNode(label));
    return card;
  }));
  renderRecords(data.registrations);
  $('#page-label').textContent = `Page ${currentPage} of ${pages}`;
  $('#previous').disabled = currentPage <= 1;
  $('#next').disabled = currentPage >= pages;
}

function openRecord(row) {
  const target = $('#review-content');
  const feedback = element('p', '', 'notice');
  feedback.hidden = true;
  feedback.setAttribute('role', 'status');
  const details = element('dl', '', 'record-details');
  const values = [
    ['Reference', row.id], ['Full name', row.name], ['College', row.college], ['Degree', row.degree], ['Interest', row.interest], ['Address', row.address],
    ['Email', `${row.email}${row.email_verified ? ' · Verified' : ' · Pending'}`], ['Mobile', `${row.phone}${row.phone_verified ? ' · Verified' : ' · Pending'}`],
    ['Payment', statusNames[row.status]], ['Pass fee', row.payment_fee], ['UPI reference', row.payment_reference],
    ['Review note', row.review_note], ['Confirmation email', mailNames[row.mail_state]],
  ];
  for (const [label, value] of values) if (value) details.append(element('dt', label), element('dd', value));
  target.replaceChildren(feedback, details);
  if (row.proof_type) {
    const image = element('img', '', 'proof-image');
    image.alt = 'Student payment screenshot';
    image.src = `/api/summit/admin/${row.id}/proof`;
    const link = element('a', 'Open full screenshot', 'secondary');
    link.href = image.src;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    target.append(image, link);
  }
  if (row.status === 'review' || (row.status === 'confirmed' && row.mail_state !== 'sent')) {
    const actions = element('div', '', 'review-actions');
    const approve = element('button', row.status === 'review' ? 'Approve payment and send email' : 'Retry confirmation email', 'primary');
    approve.addEventListener('click', () => reviewAction(row.id, row.status === 'review' ? 'approve' : 'retry_email'));
    actions.append(approve);
    if (row.status === 'review') {
      const label = element('label', 'Reason for requesting a new screenshot');
      const note = element('textarea');
      note.maxLength = 500;
      note.placeholder = 'Explain what the student should upload';
      label.append(note);
      const reject = element('button', 'Request new screenshot', 'secondary');
      reject.addEventListener('click', () => reviewAction(row.id, 'request_update', note.value));
      actions.append(label, reject);
    }
    target.append(actions);
  }
  if (!review.open) review.showModal();
}

async function reviewAction(id, operation, note) {
  const feedback = $('#review-content .notice');
  feedback.hidden = true;
  const buttons = Array.from($('#review-content').querySelectorAll('button'));
  for (const control of buttons) control.disabled = true;
  try {
    const { registration } = await api(`${id}/review`, { action: operation, note });
    review.close();
    if (operation === 'request_update') notice('A new screenshot was requested.', 'success');
    else if (registration.mail_state === 'sent') notice('Payment approved. Confirmation email processed.', 'success');
    else if (registration.mail_state === 'sending') notice('Confirmation email is currently being sent.');
    else notice('Payment is approved. Open this registration to retry the confirmation email.', 'error');
    await load();
  } catch (error) {
    notice(error.message, 'error', review.open ? feedback : $('#admin-notice'));
  } finally {
    for (const control of buttons) control.disabled = false;
  }
}

async function start() {
  const session = await api('session');
  if (!session.authenticated) {
    showLogin();
    if (!session.configured) notice('Organizer access is pending setup.');
    return;
  }
  loginPanel.hidden = true;
  dashboard.hidden = false;
  $('#logout').hidden = session.managedIdentity;
  await load();
}

$('#login').addEventListener('submit', event => {
  event.preventDefault();
  const password = event.currentTarget.elements.password.value;
  action(event.submitter, async () => {
    await api('session', { password });
    $('#login').reset();
    await start();
  });
});
$('#logout').addEventListener('click', event => action(event.currentTarget, async () => {
  await api('session', undefined, 'DELETE');
  $('#records').replaceChildren();
  showLogin();
}));
$('#search').addEventListener('input', () => {
  clearTimeout(timer);
  currentPage = 1;
  timer = setTimeout(() => action(null, load), 180);
});
$('#filter').addEventListener('change', () => { currentPage = 1; action(null, load); });
$('#previous').addEventListener('click', () => { currentPage--; action(null, load); });
$('#next').addEventListener('click', () => { currentPage++; action(null, load); });
action(null, start);
