import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import express from 'express';
import { organizerPasswordMinLength } from './lib/summit-admin.mjs';
import { handleSummit, settings } from './lib/summit-api.mjs';
import { dailyReportSettings, runDailyReports, startDailyReports } from './lib/summit-daily-reports.mjs';
import { notFound, organizerPage, organizerSignInPage, publicPage } from './lib/summit-pages.mjs';
import { emailReady, resendFrom } from './lib/summit-providers.mjs';
import { openStorage, productionDatabase } from './storage.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const production = process.argv.includes('--production');
const cpanel = process.argv.includes('--cpanel');
const checkConfig = process.argv.includes('--check-config');
const reportsOnce = process.argv.includes('--reports-once');
const passenger = cpanel && Boolean(globalThis.PhusionPassenger);
if (process.argv.includes('--demo')) throw new Error('Demo mode has been removed. Use npm start for standalone hosting or app.cjs for cPanel.');
if ((checkConfig || reportsOnce) && !production) throw new Error('Use production mode to check deployment settings or run daily reports.');
try {
  process.loadEnvFile(resolve(root, '.env'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const configErrors = [];
function readSetting(read) {
  try {
    return read();
  } catch (error) {
    configErrors.push(error.message);
    return null;
  }
}

const host = production ? process.env.SUMMIT_BIND_ADDRESS?.trim() || '127.0.0.1' : '127.0.0.1';
const port = Number(process.env.SUMMIT_PORT?.trim() || (production && process.env.PORT?.trim()) || 3000);
if (!Number.isInteger(port) || port < 0 || port > 65535) configErrors.push('SUMMIT_PORT must be a valid port.');
const publicOrigin = production ? readSetting(productionOrigin) : null;
const mysql = production ? readSetting(() => productionDatabase(process.env, { requireMysql: cpanel })) : null;
const trustProxy = production && process.env.SUMMIT_TRUST_PROXY === '1';
const otpIpLimit = Number(process.env.SUMMIT_OTP_IP_LIMIT?.trim() || 1000);
if (!Number.isInteger(otpIpLimit) || otpIpLimit < 1 || otpIpLimit > 10000) configErrors.push('SUMMIT_OTP_IP_LIMIT must be an integer from 1 to 10000.');
const slotHoldHours = Number(process.env.SUMMIT_SLOT_HOLD_HOURS?.trim() || 48);
if (!Number.isFinite(slotHoldHours) || slotHoldHours < 1 || slotHoldHours > 720) configErrors.push('SUMMIT_SLOT_HOLD_HOURS must be a number of hours from 1 to 720.');
if (production) {
  if (!process.env.APP_SECRET || process.env.APP_SECRET.length < 32) configErrors.push('APP_SECRET must be at least 32 characters in production.');
  const password = process.env.ADMIN_PASSWORD;
  if (!password || password.length < organizerPasswordMinLength || password.length > 256 || password === 'summit-demo-2026') {
    configErrors.push(`Set a unique ADMIN_PASSWORD of ${organizerPasswordMinLength} to 256 characters in production.`);
  }
  process.env.NODE_ENV = 'production';
  process.umask(0o077);
}

const useSmtp = Boolean(process.env.SMTP_HOST?.trim());
let smtpSend;
// A second mailbox can take over when the main one fails, for example after its daily sending limit.
const backupSmtp = Boolean(process.env.SMTP_BACKUP_USER?.trim());
if (backupSmtp && !process.env.SMTP_BACKUP_PASSWORD?.trim()) configErrors.push('Set SMTP_BACKUP_PASSWORD when SMTP_BACKUP_USER is configured.');
if (useSmtp) {
  const hasMain = Boolean(process.env.SMTP_USER?.trim() && process.env.SMTP_PASSWORD?.trim());
  if (hasMain || backupSmtp) {
    const { createSmtpSender, chainSenders } = await import('./lib/summit-smtp.mjs');
    const main = hasMain ? readSetting(() => createSmtpSender(process.env, { deadline: backupSmtp ? 12_000 : 30_000 })) : null;
    // Until the main mailbox has its password, the backup sends everything.
    if (!hasMain) console.warn('SMTP_PASSWORD is not set, so OTP emails go through the backup mailbox only.');
    const backup = backupSmtp && process.env.SMTP_BACKUP_PASSWORD?.trim() ? readSetting(() => createSmtpSender({
      SMTP_HOST: process.env.SMTP_BACKUP_HOST?.trim() || process.env.SMTP_HOST,
      SMTP_PORT: process.env.SMTP_BACKUP_PORT?.trim() || process.env.SMTP_PORT,
      SMTP_USER: process.env.SMTP_BACKUP_USER,
      SMTP_PASSWORD: process.env.SMTP_BACKUP_PASSWORD,
      MAIL_FROM: process.env.SMTP_BACKUP_MAIL_FROM?.trim() || process.env.SMTP_BACKUP_USER,
    }, { deadline: 20_000 })) : null;
    smtpSend = main && backup ? chainSenders(main, backup) : main || backup || undefined;
  } else if (production) {
    configErrors.push('Set SMTP_USER and SMTP_PASSWORD when SMTP_HOST is configured.');
  }
}

function productionOrigin() {
  const url = URL.parse(process.env.SUMMIT_PUBLIC_ORIGIN || '');
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Set SUMMIT_PUBLIC_ORIGIN to the public HTTPS origin, such as https://registration.example.com.');
  }
  return url;
}

const data = resolve(root, process.env.SUMMIT_DATA_DIR || (production ? '.summit-data/production' : '.summit-data/local'));
const publicDir = resolve(root, 'frontend/public');
const publicRelativeData = relative(publicDir, data);
if (publicRelativeData === '' || (!isAbsolute(publicRelativeData) && publicRelativeData !== '..' && !publicRelativeData.startsWith(`..${sep}`))) {
  configErrors.push('SUMMIT_DATA_DIR must be outside the public frontend directory.');
}
const paymentQr = await readFile(new URL('./assets/payment-qr.png', import.meta.url), 'base64');
const env = {
  ...process.env, SMTP_SEND: smtpSend, OTP_IP_LIMIT: otpIpLimit, SLOT_HOLD_HOURS: slotHoldHours,
  BUNDLED_PAYMENT_QR: `data:image/png;base64,${paymentQr}`,
};
const testNow = !production && Date.parse(process.env.SUMMIT_TEST_NOW || '');
if (testNow) env.NOW = () => testNow;
const dailyReports = production ? readSetting(() => dailyReportSettings(env)) : null;
if (production) {
  if (!useSmtp && !emailReady(env)) configErrors.push('Configure SMTP or Resend email delivery before starting production.');
  // Resend rejects a Gmail sender, so a backup on Resend needs an address on its verified domain.
  if (env.RESEND_API_KEY?.trim() && /@(gmail|googlemail)\.com>?$/i.test(resendFrom(env))) {
    configErrors.push('Set RESEND_MAIL_FROM to an address on your Resend-verified domain, such as "Exploring Agentic AI <noreply@example.com>".');
  }
  if (!settings(env).qr) configErrors.push('Configure a valid payment amount and QR before starting production.');
  if (reportsOnce && !dailyReports && !env.SUMMIT_DAILY_REPORT_RECIPIENTS?.trim()) configErrors.push('Set SUMMIT_DAILY_REPORT_RECIPIENTS before running daily workshop reports.');
}
if (configErrors.length) throw new Error(`Configuration needs attention:\n- ${configErrors.join('\n- ')}`);
if (checkConfig) {
  const database = mysql ? 'MySQL / MariaDB' : 'SQLite';
  const email = useSmtp ? (process.env.SMTP_PASSWORD?.trim() ? `SMTP ${process.env.SMTP_USER.trim()}` : 'SMTP backup only') + (backupSmtp && process.env.SMTP_PASSWORD?.trim() ? ` with backup ${process.env.SMTP_BACKUP_USER.trim()}` : '') : 'Resend';
  const reports = dailyReports ? `${dailyReports.time} IST (three recipients)` : 'disabled';
  await new Promise(resolveWrite => process.stdout.write(`Production configuration is valid. Database: ${database}. Email: ${email}. Daily reports: ${reports}.\n`, resolveWrite));
  process.exit(0);
}
const { db, bucket, ping, close } = await openStorage(data, fileURLToPath(new URL('./migrations/', import.meta.url)), mysql);
Object.assign(env, { DB: db, BUCKET: bucket });
if (reportsOnce) {
  try {
    await runDailyReports(env, dailyReports);
  } finally {
    await close();
  }
  process.exit(0);
}
const pageNames = ['landing', 'registration', 'organizer', 'organizer-sign-in', 'not-found'];
const pages = Object.fromEntries(await Promise.all(pageNames.map(async name => [
  name, await readFile(new URL(`../frontend/build/${name}.html`, import.meta.url), 'utf8'),
])));
const app = express();
app.disable('x-powered-by');
app.enable('case sensitive routing');

function matchesPublicHost(incoming) {
  const requestedHost = incoming.headers.host?.toLowerCase();
  return requestedHost === publicOrigin.host || (!publicOrigin.port && requestedHost === `${publicOrigin.host}:443`);
}

const readOnly = incoming => incoming.method === 'GET' || incoming.method === 'HEAD';

app.use((incoming, outgoing, next) => {
  if (!incoming.originalUrl?.startsWith('/')) return outgoing.status(400).end();
  if (incoming.originalUrl !== '/healthz' || !readOnly(incoming)) {
    if (publicOrigin && !matchesPublicHost(incoming)) return outgoing.status(421).end();
    if (production) outgoing.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
  next();
});

app.get('/healthz', async (incoming, outgoing, next) => {
  if (incoming.originalUrl !== '/healthz') return next();
  await ping();
  outgoing.set({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  outgoing.end(incoming.method === 'HEAD' ? undefined : 'ok');
});

function endpoint(handler) {
  return async (incoming, outgoing) => {
    const requestHeaders = new Headers(incoming.headers);
    const forwarded = passenger
      ? requestHeaders.get('!~Passenger-Client-Address')
      : trustProxy && requestHeaders.get('X-Real-IP');
    const address = forwarded && isIP(forwarded) ? forwarded : incoming.socket.remoteAddress;
    requestHeaders.delete('X-Summit-Client-IP');
    if (address) requestHeaders.set('X-Summit-Client-IP', address);
    const origin = publicOrigin?.origin || `http://${host}:${server.address().port}`;
    const request = new Request(`${origin}${incoming.originalUrl}`, {
      method: incoming.method, headers: requestHeaders,
      ...(readOnly(incoming) ? {} : { body: Readable.toWeb(incoming), duplex: 'half' }),
    });
    const response = await handler(request);
    const headers = Object.fromEntries(response.headers);
    if (response.headers.has('Set-Cookie')) headers['set-cookie'] = response.headers.getSetCookie();
    outgoing.writeHead(response.status, headers);
    if (response.body && incoming.method !== 'HEAD') await pipeline(Readable.fromWeb(response.body), outgoing);
    else outgoing.end();
  };
}

app.all(/^\/api\/summit\//, endpoint(request => handleSummit(request, env)));
app.get('/', publicPage(pages.landing));
app.get('/register', publicPage(pages.registration));
app.get('/admin', endpoint(request => organizerPage(request, env, pages.organizer)));
app.get('/organizer/sign-in', endpoint(request => organizerSignInPage(request, env, pages['organizer-sign-in'])));
app.use(express.static(publicDir, {
  index: false,
  redirect: false,
  setHeaders(response, path) {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', path.endsWith('.woff2') ? 'public, max-age=2592000' : 'no-cache');
  },
}));
app.use(endpoint(request => ['GET', 'HEAD'].includes(request.method) ? notFound(request, pages['not-found']) : new Response('Page not found.', { status: 404 })));
app.use((error, incoming, outgoing, next) => {
  console.error('Workshop server error:', error.code || error.name);
  if (outgoing.headersSent) return next(error);
  outgoing.status(500).end();
});

const server = createServer({ requestTimeout: 60_000, headersTimeout: 15_000 }, app);
let stopReports = async () => {};
server.listen(port, host, () => {
  const address = server.address();
  const listener = typeof address === 'string' ? 'Passenger' : `${host}:${address.port}`;
  console.log(`Exploring Agentic AI ${production ? 'production' : 'local'} listening on ${listener} (${db.dialect})`);
  if (dailyReports) {
    stopReports = startDailyReports(env, dailyReports);
    console.log(`Daily workshop reports scheduled for ${dailyReports.time} IST.`);
  }
});

function stop() {
  const reportsStopped = stopReports();
  server.close(async () => {
    await reportsStopped;
    await close();
  });
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
