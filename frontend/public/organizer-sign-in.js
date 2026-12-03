const form = document.querySelector('#sign-in');
const notice = document.querySelector('#sign-in-notice');

form.addEventListener('submit', async event => {
  event.preventDefault();
  notice.hidden = true;
  event.submitter.disabled = true;
  try {
    const response = await fetch('/api/summit/admin/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: form.elements.password.value }),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || 'Could not sign in. Please try again.');
    }
    form.reset();
    location.replace('/admin');
  } catch (error) {
    notice.textContent = error.message;
    notice.hidden = false;
    event.submitter.disabled = false;
  }
});
