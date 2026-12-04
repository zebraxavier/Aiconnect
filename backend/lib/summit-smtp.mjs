import nodemailer from 'nodemailer';

export function createSmtpSender(env) {
  const port = Number(env.SMTP_PORT?.trim() || '465');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SMTP_PORT must be a valid port.');
  const user = env.SMTP_USER.trim();
  const from = env.MAIL_FROM?.trim() || user;
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST.trim(),
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user, pass: env.SMTP_PASSWORD.trim() },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 12_000,
    maxRecipients: 1,
  });

  return async ({ to, subject, text, attachments, idempotencyKey }) => {
    const messageId = attachments?.length ? `<${idempotencyKey}@${user.split('@').at(-1)}>` : undefined;
    await transporter.sendMail({ from, to: { address: to }, subject, text, attachments, messageId });
  };
}
