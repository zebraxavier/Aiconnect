const encoder = new TextEncoder();

export function makeCode() {
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0] >= 4_294_000_000);
  return String(value[0] % 1_000_000).padStart(6, '0');
}

export function hex(bytes) {
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
}

export async function digest(value) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

export async function signature(secret, value) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(value)));
}

export function equal(a, b) {
  if (a.length !== b.length) return false;
  let different = 0;
  for (let index = 0; index < a.length; index++) different |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return different === 0;
}

// Resend only sends from a domain verified there, so it can use its own sender instead of the Gmail address.
export const resendFrom = env => env.RESEND_MAIL_FROM?.trim() || env.MAIL_FROM?.trim() || '';
const resendReady = env => Boolean(env.RESEND_API_KEY?.trim() && resendFrom(env));

export function emailReady(env) {
  return typeof env.SMTP_SEND === 'function' || Boolean(!env.SMTP_HOST?.trim() && resendReady(env));
}

export async function sendEmail(env, { to, subject, text, idempotencyKey, attachments }) {
  if (typeof env.SMTP_SEND === 'function') {
    try {
      await env.SMTP_SEND({ to, subject, text, attachments, idempotencyKey });
      return;
    } catch (error) {
      // Fall back to Resend when it is configured, so a Gmail hiccup does not block students.
      if (!resendReady(env)) throw error;
      console.error('SMTP failed, trying Resend.');
    }
  } else if (!emailReady(env)) throw new Error('Email delivery is not configured.');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({
      from: resendFrom(env), to: [to], subject, text,
      attachments: attachments?.map(({ filename, content }) => ({ filename, content: Buffer.from(content).toString('base64') })),
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    console.error('Resend rejected the message:', response.status, (await response.text().catch(() => '')).slice(0, 160));
    throw new Error('Email provider did not accept the message.');
  }
}
