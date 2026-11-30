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

export async function sendEmail(env, { to, subject, text, idempotencyKey }) {
  if (env.DEMO_MODE === '1' && env.DEMO_OUTBOX) {
    await env.DEMO_OUTBOX({ to, subject, text, idempotencyKey });
    return;
  }
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) throw new Error('Email delivery is not configured.');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error('Email provider did not accept the message.');
}

export function smsReady(env) {
  return Boolean(env.TWILIO_VERIFY_SERVICE_SID && env.TWILIO_API_KEY_SID && env.TWILIO_API_KEY_SECRET);
}

async function twilio(env, endpoint, fields) {
  const response = await fetch(`https://verify.twilio.com/v2/Services/${env.TWILIO_VERIFY_SERVICE_SID}/${endpoint}`, {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(`${env.TWILIO_API_KEY_SID}:${env.TWILIO_API_KEY_SECRET}`)}` },
    body: new URLSearchParams(fields),
    signal: AbortSignal.timeout(12_000),
  });
  if (endpoint === 'VerificationCheck' && response.status === 404) return { status: 'expired' };
  if (!response.ok) throw new Error('SMS provider could not process the request.');
  return response.json();
}

export async function sendSmsCode(env, phone) {
  const verification = await twilio(env, 'Verifications', { To: phone, Channel: 'sms' });
  if (verification.status !== 'pending' || !/^VE[a-f0-9]{32}$/i.test(verification.sid)) throw new Error('SMS verification did not start.');
  return verification.sid;
}

export async function verifySmsCode(env, sid, code) {
  const verification = await twilio(env, 'VerificationCheck', { VerificationSid: sid, Code: code });
  return verification.status === 'approved';
}
