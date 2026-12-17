import nodemailer from 'nodemailer';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Gmail rejects bursts of new logins with 4xx replies; those and network drops are worth retrying.
function transient(error) {
  if (error?.responseCode) return error.responseCode >= 400 && error.responseCode < 500;
  return ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNRESET', 'EPIPE', 'ETLS'].includes(error?.code) || error?.code === undefined;
}

export function createSmtpSender(env, { deadline: deadlineMs = 30_000 } = {}) {
  const port = Number(env.SMTP_PORT?.trim() || '465');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SMTP_PORT must be a valid port.');
  const user = env.SMTP_USER.trim();
  const from = env.MAIL_FROM?.trim() || user;
  // A small pool reuses signed-in connections, so many students at once do not each log in to Gmail.
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST.trim(),
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user, pass: env.SMTP_PASSWORD.trim() },
    pool: true,
    maxConnections: 4,
    maxMessages: 100,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    maxRecipients: 1,
  });

  return async ({ to, subject, text, attachments, idempotencyKey }) => {
    const messageId = `<${idempotencyKey}@${user.split('@').at(-1)}>`;
    const deadline = Date.now() + deadlineMs;
    for (let attempt = 1; ; attempt++) {
      try {
        await transporter.sendMail({ from, to: { address: to }, subject, text, attachments, messageId });
        return;
      } catch (error) {
        console.error(`SMTP send via ${user} attempt ${attempt} failed:`, error?.responseCode || error?.code || error?.name, String(error?.response || error?.message || '').slice(0, 160));
        const wait = 1_000 * 2 ** (attempt - 1);
        if (attempt >= 4 || !transient(error) || Date.now() + wait > deadline) throw error;
        await sleep(wait);
      }
    }
  };
}

// Try the main mailbox first, then the backup, so one mailbox's limit or outage does not stop OTP emails.
export function chainSenders(main, backup) {
  return async message => {
    try {
      await main(message);
    } catch {
      console.error('Main mailbox failed, sending through the backup mailbox.');
      await backup(message);
    }
  };
}
