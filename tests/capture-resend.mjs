import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const { TEST_MAIL_PATH, TEST_MAIL_REJECT_FILE, TEST_CONFIRMATION_GATE } = process.env;
assert.ok(TEST_MAIL_PATH);

globalThis.fetch = async (url, options) => {
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(options.headers.Authorization, 'Bearer mock-mail-key');
  if (TEST_MAIL_REJECT_FILE && existsSync(TEST_MAIL_REJECT_FILE)) return new Response(null, { status: 503 });
  const idempotencyKey = options.headers['Idempotency-Key'];
  await appendFile(TEST_MAIL_PATH, JSON.stringify({ ...JSON.parse(options.body), idempotencyKey }) + '\n');
  if (TEST_CONFIRMATION_GATE && idempotencyKey.startsWith('summit-confirmation-')) {
    const deadline = Date.now() + 5_000;
    while (!existsSync(TEST_CONFIRMATION_GATE) && Date.now() < deadline) await delay(20);
    assert.ok(existsSync(TEST_CONFIRMATION_GATE), 'Confirmation email gate timed out');
  }
  return Response.json({ id: 'test-email' });
};
