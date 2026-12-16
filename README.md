# Exploring Agentic AI workshop registration

Registration for **Exploring Agentic AI: From Concepts to Real-World Applications**, an AI workshop hosted by the Department of Computer Science (MCA), KGiSL Institute of Information Management.

| Detail | Value |
| --- | --- |
| Dates | 9 Saturdays: 19 Dec 2026, 9, 23 and 30 Jan, 6, 13, 20 and 27 Feb, and 6 Mar 2027 |
| Slots | 150 per date |
| Time | 10:00 AM to 4:30 PM |
| Venue | KGiSL IIM Auditorium |
| Registration fee | ₹150 |
| Director | Dr. P. Krishnapriya |
| HoD | Dr. S. Saranya, +91 95789 33371 |
| Event Coordinator | Mrs. R. Gomathi, Assistant Professor, +91 87540 98868 |

Students choose one workshop date, enter their details and verify their email, then pay by UPI. A student takes one of the date's 150 slots when their email is verified, so unverified drafts never fill a date. Booking for a date closes at midnight IST as that Saturday begins; an unpaid student whose date has closed must choose another date before paying. Students submit a payment screenshot with the UTR. Organizers review the payment, send a confirmation email and export the list to Excel.

Express on Node.js serves the React pages and API. The app supports MySQL or MariaDB for cPanel and SQLite for local use or standalone production. Nodemailer handles SMTP.

## Try it on your computer

You need Node.js 24 or newer.

```powershell
npm.cmd ci --omit=dev
npm.cmd run local
```

| Page | Address |
| --- | --- |
| Event page | http://127.0.0.1:3000/ |
| Student registration | http://127.0.0.1:3000/register |
| Organizer sign-in | http://127.0.0.1:3000/organizer/sign-in |

Copy `.env.example` to a private `.env` and set `APP_SECRET`, `ADMIN_PASSWORD` and SMTP or Resend credentials to try registration. Local registration sends real verification emails and uses the college payment QR.

## How it works

### Student

1. **Event page.** Host logos, event details and the nine-stop agenda timeline, which ends at the student pass. Organizer contacts and registration help follow. A name typed there appears on the pass and carries over to the form.
2. **Details.** Fill in the form, including your mobile number. Click **Send OTP** beside your email to save your details and receive a six-digit code. Enter the code in the same form. It is valid for 10 minutes and five attempts, and resend unlocks after 45 seconds.
3. **Payment.** Scan the KGISL IIM QR and enter the registration fee in your UPI app. Upload the successful payment screenshot and enter its UTR, or choose Pay later.
4. **Your pass.** The last stop shows the status, the organizer's note if a new screenshot is needed, and a downloadable pass image after confirmation.

The current student can return on the same browser for up to 30 days. On a shared device, use **Start another registration** to open a blank form for the next student. Using a different email from the verified student’s edit form also creates a separate record. Only a verified registration owns an email address. Unverified drafts never block it, so a typo or abandoned form cannot lock out the real student. A student on another browser or device can enter the same email and verify it. The site then opens their existing registration there, and the previous browser loses access. Earlier records stay in the organizer dashboard, and shared networks are subject to the hourly OTP limits below.

### Organizer

1. Sign in at `/organizer/sign-in`. The dashboard is at `/admin` and returns 404 to guests.
2. Filter by payment status or track, or search by name, college, email, mobile or reference.
3. Open **Awaiting review**. The oldest submission comes first, with the screenshot beside the details.
4. Approve the payment, or request a new screenshot with a ready-made or custom reason. The screenshot request and its reason are emailed to the student.
5. A failed send leaves a retry button in the registration details. The **New proof requested** filter shows screenshot requests and their email status. **Download Excel** exports one row per email with student details, email verification, payment status, the embedded screenshot, UTR, the time proof was submitted in IST, approval status and approval email status. For historical registrations that share an email, the export prioritizes confirmed payment, then awaiting review, then a request for new proof, then unpaid. Within the same payment status, it prefers verified email and then the latest update.
6. To erase a registration, open its details, click **Delete registration**, and confirm. This removes the record and its stored payment screenshot.

### Daily reports by email

Set `SUMMIT_DAILY_REPORT_RECIPIENTS` in the private server configuration to three distinct, comma-separated addresses. With the default `SUMMIT_DAILY_REPORT_TIME=09:00`, each recipient gets one email every morning at 9:00 IST with two Excel attachments.

- **Payment proofs** has only person name, mobile number, embedded payment screenshot and UTR number for proof submissions from the previous 9:00 AM up to the current 9:00 AM. A UTR already included in a daily report is skipped, including when the screenshot is resubmitted with the same UTR.
- **Registration report** contains a Student details tab with filters for college and department, and separate College counts and Department counts tabs. It includes registrations saved by the report cutoff, including unpaid or email-unverified records. Historical rows without a department appear under **Department not recorded**.

Daily reports run in production. After a restart, scheduled reports and failed deliveries can catch up using the data still available at the time of preparation. Once prepared, the attachments stay the same across delivery retries.

Students must enter the 12-digit UPI reference (UTR/RRN) shown on their receipt. The app blocks a reference or an exact screenshot already submitted for a different registration. Compare the amount, date and UTR with the credit in the college bank account before clicking **Verify payment and send confirmation email**.

## Event content

Added on 30 November 2026 from the two official posters. The design theme was kept.

| Time | Agenda |
| --- | --- |
| 10:00 to 10:05 AM | Prayer Song |
| 10:05 to 10:10 AM | Welcome Address |
| 10:10 to 10:55 AM | Session 1: Introduction to KGiSL IIM. Dr. S. Saranya, HoD |
| 10:55 AM to 12:15 PM | Session 2: Introduction to Agentic AI and Intelligent Agents. Dr. P. Krishnapriya, Director |
| 12:15 to 1:00 PM | Session 3: AI in Action: From Intelligent Agents to Personal Assistants. Mr. J. Johnpaul, Senior Developer, KG Genius Labs |
| 1:00 to 2:00 PM | Lunch |
| 2:00 to 3:30 PM | Session 4: Real-World Applications of Agentic AI. Mr. E. Xavier Leonard, II MCA |
| 3:30 to 4:00 PM | SOI Campus Visit |
| 4:00 to 4:30 PM | Valedictory Session and Refreshments |

- The agenda and organizer names are in `frontend/pages/Landing.jsx`.
- Date, time, venue, contact and fee are in `backend/lib/summit-event.mjs`. Server settings override them.
- The event name replaces "Genius Summit" on the pages, pass, emails and Excel file name. Registration references still start with `GS-`, so existing records and links keep working.
- The logos in `frontend/public/logos` (KGiSL-IIM, KG Genius Labs, Institution's Innovation Council) were cut from the 1131-pixel poster. Replace them with the original files when available, keeping the same names.

## What changed in the redesign

Completed on 30 November 2026 in two rounds. Round one replaced the design. Round two, after feedback, removed the "Pick a track" cards from the event page and made the site timeline based. It replaces the earlier plum, coral and cream timeline design.

### Problems in the previous version

| Problem | Result now |
| --- | --- |
| The landing HTML had moved to new class names that `landing.css` did not define, so the hero was unstyled | Landing page rebuilt |
| "Start your registration" was pale pink on cream and almost invisible | Dark text on every track colour |
| Track cards were mostly empty boxes | Removed. Students choose a field of interest on the form |
| The event page had no date, venue or fee | Shown on the page, from the poster details or server settings |
| Fonts loaded from Google | Fonts are stored in `public/fonts`, and the content security policy allows only local fonts and styles |
| `/favicon.ico` request returned 404 | Pages link to a new icon, which the server now serves |
| No automated tests in the project | `npm test` runs nine end-to-end checks |

### Timeline theme

- **Event page:** a lanyard runs down the centre as the timeline, with agenda cards alternating left and right, times on the opposite side, and numbered purple markers for the four sessions. It draws as visitors scroll and ends at the hanging pass and Register.
- **Phones:** the line moves to the left and the cards stack in one column.
- **Registration help:** common questions sit below the organizer contacts.
- **Registration:** Details, Payment and Your pass open in place on a vertical timeline. Email verification is part of Details.
- **Organizer:** each record shows a timeline with times, from details saved to confirmation email sent. The main list remains a table for scanning and filtering.

### Device support

| Device | Layout |
| --- | --- |
| Closed foldables and small phones (280 to 340 px) | One column, full-width code boxes and buttons |
| Phones | Line on the left, cards stacked, full-screen organizer review |
| Phones on their side | Pass becomes a short strip above the form |
| Tablets and open foldables | Two-column form, organizer records as cards |
| Laptops, including short screens | Pass stays beside the form and shrinks to fit the height |
| 2K and 4K screens | Text, buttons, pass and spacing grow together |

- Sizes follow the visitor's own text-size setting. Fields use at least 16 px text, so iPhones do not zoom in on tap.
- Buttons and links used for actions are at least 40 px tall. Notched screens have safe margins.
- The hero, facts, timeline and pass share one centre line above 760 px.
- Older browsers without `:has()` get ordinary radio buttons, and those without canvas `roundRect` get square corners in the artwork.

### Design

- The student pass is the centre of the design. Its artwork is drawn from the student's name, college and track, so it is personal to them.
- The event poster's navy, violet and lavender palette carries through the landing page, registration, pass and organizer pages. Track accents use related shades of violet and blue.
- Barlow Condensed for the poster-style headline, Bricolage Grotesque for other headings, Instrument Sans for body text and Spline Sans Mono for references.
- Phone layouts for every page. The organizer table becomes a card list.
- Visible keyboard focus, labelled fields and reduced-motion support.

### Student features

- Live pass, inline field errors, code check on the sixth digit and a resend countdown that survives a reload.
- Screenshot preview, drag and drop, and file type and size checks before upload.
- Save QR image, plus Copy UPI ID and Open UPI app when a UPI ID is set.
- Registration timeline, reference copy button, pass image download, answers to common questions and a 404 page.

### Organizer features

- Status filters with live counts, track filter, refresh button and a record timeline.
- Screenshot beside the details, ready-made rejection reasons and automatic move to the next submission.
- Confirmation emails include the date, time, venue and contact.

### Server changes

- New public `GET /api/summit/event` for name, date, time, venue, contact and fee. It starts no session.
- The organizer list accepts an `interest` filter and returns a count per track. The review filter sorts oldest first.
- Registration responses include the remaining resend time.
- New optional settings: `PAYMENT_UPI_ID`, `EVENT_DATE`, `EVENT_TIME`, `EVENT_VENUE`, `EVENT_CONTACT`.
- The React and Express migration preserves the existing SQLite database and stored screenshots.

## Settings

Copy [the template](.env.example) to `.env` on the server and keep it private.

`.env.asc` is an encrypted snapshot for Git. The app loads the local `.env`. To recover the snapshot, run `gpg --output .env.recovered --decrypt .env.asc` and use the passphrase from separate secure storage. On the Windows machine that created the snapshot, the passphrase is protected by the Windows user account in `%LOCALAPPDATA%\GeniusSummit\env-passphrase.dpapi`.

| Setting | Needed | Purpose |
| --- | --- | --- |
| `SUMMIT_PUBLIC_ORIGIN` | Production | Public HTTPS address |
| `APP_SECRET` | Yes | Random secret, at least 32 characters |
| `ADMIN_PASSWORD` | Yes | Organizer password for local and production, 10 to 256 characters |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | For SMTP | Email codes and confirmations with Nodemailer |
| `RESEND_API_KEY`, `MAIL_FROM` | For Resend | Email codes and confirmations when `SMTP_HOST` is blank |
| `PAYMENT_PAYEE`, `PAYMENT_QR_URL` | Optional | Override the bundled KGISL IIM QR and payee. Use an HTTPS or base64 image |
| `PAYMENT_AMOUNT` | Optional | Fee in INR. Blank uses the poster fee of 150 |
| `PAYMENT_UPI_ID` | Optional | Copyable UPI ID and Open UPI app button |
| `EVENT_DATE`, `EVENT_TIME`, `EVENT_VENUE`, `EVENT_CONTACT` | Optional | Event page and confirmation email. Blank values use the poster details |
| `SUMMIT_DB_DRIVER` | cPanel | `mysql` for MySQL or MariaDB. Standalone production defaults to `sqlite` |
| `DB_HOST`, `DB_PORT` | For MySQL or MariaDB | Defaults to `localhost` and `3306`. Use the values from your host if different |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | For MySQL or MariaDB | Database, assigned database user and that user's password |
| `DB_TLS`, `DB_TLS_CA_FILE` | Optional | Use `DB_TLS=1` for verified TLS to a remote database. Set `DB_TLS_CA_FILE` to the provider's CA file if supplied |
| `SUMMIT_DATA_DIR` | Optional | Persistent private folder for payment screenshots and any SQLite database. Defaults to `.summit-data/production` |
| `SUMMIT_BIND_ADDRESS`, `SUMMIT_PORT` | Optional | Standalone HTTP listener. Defaults to `127.0.0.1` and `3000` unless the host sets `PORT` |
| `SUMMIT_TRUST_PROXY` | Optional | Set to `1` only behind a private proxy that overwrites `X-Real-IP` |
| `SUMMIT_OTP_IP_LIMIT` | Optional | Email codes per IP per hour, from 1 to 10000. Defaults to 1000. Students on the same campus Wi-Fi may share an IP. The new draft limit per IP is twice that value or 50, whichever is higher |
| `SUMMIT_SLOT_HOLD_HOURS` | Optional | Hours a verified student who has not paid keeps their workshop slot. Defaults to 48. After that the slot returns to the pool; the student can still pay while slots remain, or choose another date. A submitted payment keeps the slot |

## Deploy

### cPanel with MySQL or MariaDB

1. In **Databases → Database Wizard**, create the database and its user. Assign that user privileges on the app database, including creating tables. Use MySQL 8 or MariaDB 10.4 or later. [cPanel Database Wizard](https://docs.cpanel.net/cpanel/databases/mysql-database-wizard/)
2. Upload `genius-summit` to a directory under your cPanel home outside `public_html`. In the project root beside `package.json`, create your private `.env` from `.env.example`. Set the public HTTPS domain, `APP_SECRET`, `ADMIN_PASSWORD`, and email settings. Fill in the database block using the full names shown in cPanel, including any account prefix.

   ```dotenv
   SUMMIT_DB_DRIVER=mysql
   DB_HOST=localhost
   DB_PORT=3306
   DB_NAME=account_summit
   DB_USER=account_summituser
   DB_PASSWORD="your actual database user password"
   ```

   Use your hosting provider's database address and port if they differ. Passenger handles the public HTTP listener.

3. In **Setup Node.js App**, select Node.js 24 or newer and **Production**. Use the project directory as the application root, the root of your domain or subdomain as the application URL, and `app.cjs` as the startup file. If your host uses **Application Manager**, configure `app.cjs` as the Passenger startup file. [cPanel Node.js deployment](https://docs.cpanel.net/knowledge-base/web-services/how-to-install-a-node.js-application/) · [cPanel custom startup file](https://support.cpanel.net/hc/en-us/articles/360057519553-How-to-create-a-custom-NodeJS-startup-file)
4. In the cPanel Terminal, activate the Node environment shown by the panel and run these commands from the application root. Restart the app from the panel after the build.

   ```bash
   npm ci --omit=dev
   npm run check:env
   npm run build
   ```

5. Open `https://your-domain/healthz` and confirm it returns `ok`. The app creates its tables on startup. To back up, export the MySQL database and copy `payment-proofs/` from `SUMMIT_DATA_DIR`.

If Passenger puts the app to sleep, use cPanel **Cron Jobs** for daily reports. Run `npm run reports:run` once during setup to record the next cutoff. Then have the cron job use the same Node 24 executable and private app `.env` at the configured report time, accounting for the cron server's time zone. The MySQL lock coordinates the cron job with the web app if both are running. [cPanel Cron Jobs](https://docs.cpanel.net/cpanel/advanced/cron-jobs/)

```bash
cd /home/account/genius-summit && /absolute/path/to/node backend/server.mjs --production --reports-once
```

A fresh MySQL database starts empty. Existing SQLite registrations stay in their SQLite file. Transferring them also requires the matching screenshots.

### College email verification

Set `SMTP_USER` and `MAIL_FROM` to the approved event mailbox and use its provider's SMTP settings. For Google Workspace, use `smtp.gmail.com` on port `465` with a [Google App Password](https://support.google.com/accounts/answer/185833) if the college policy allows it. Store `SMTP_PASSWORD` in the production host's secret settings or private `.env`. The same mailbox sends registration confirmations.

The host needs Node.js 24 or newer and outbound access to the configured SMTP port.

### Standalone Node.js

1. Copy the project to the host and create its private `.env` using the settings above. Set `SUMMIT_PUBLIC_ORIGIN` to the public HTTPS URL.
2. If moving an existing SQLite deployment to another SQLite host, stop the old app and copy its whole data directory, including `registrations.sqlite` and `payment-proofs/`. Point `SUMMIT_DATA_DIR` at the copy. Local real-email mode stores data in `.summit-data/local`.
3. Install production dependencies and start the app:

```bash
npm ci --omit=dev
npm start
```

`npm start` builds the React pages, validates email and payment settings, and initializes the selected database before starting Express. The app listens on `127.0.0.1:3000` by default. Use a persistent, writable data directory. For SQLite, run one Node process.

### HTTPS reverse proxy

Forward public HTTPS requests to `http://127.0.0.1:3000` and preserve the public `Host` header. If the proxy overwrites `X-Real-IP`, set `SUMMIT_TRUST_PROXY=1` so rate limits use the visitor IP. Use `/healthz` for a readiness probe.

An Nginx location inside the HTTPS virtual host can be configured like this:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $http_host;
    proxy_set_header X-Real-IP $remote_addr;
    client_max_body_size 6m;
}
```

To back up, stop Node and copy the entire data directory. Then restart it with the host service manager.

Open `/organizer/sign-in` on the same public domain used for registration.

## Security

- Codes are stored as keyed signatures. Requests, codes and sign-ins are rate limited.
- The payment QR and UPI ID are sent after email verification. The mobile number is saved with the registration.
- Screenshots are checked by file signature, kept in private storage and served only to organizers.
- Every organizer request needs a signed, HTTP-only session cookie that lasts eight hours.
- Writes from other sites are rejected. Private pages use `no-store` and `noindex`.
- Keep `.env`, student data and test screenshots out of Git.

## Source map

| Files | Responsibility |
| --- | --- |
| `frontend/pages/` | React components for the five pages |
| `frontend/public/` | Browser scripts, styles, fonts and logos |
| `frontend/build.mjs` | Builds the React pages for Express |
| `backend/server.mjs` | Express routes and application startup |
| `backend/lib/` | OTP, registration, payment proof, organizer actions, email and Excel |
| `backend/storage.mjs`, `backend/storage-mysql.mjs` | Database adapters and private payment screenshot storage |
| `backend/migrations/` | SQLite schema migrations |
| `backend/mysql/schema.sql` | Initial MySQL and MariaDB tables |
| `backend/assets/payment-qr.png` | Bundled payment QR |
| `tests/` | Standalone and production integration tests |

## Checks

`npm run check:env` checks the cPanel production settings without starting the server, opening the database, or sending email. For standalone production, run `node backend/server.mjs --production --check-config`. Use `/healthz` after deployment to verify the database connection.

To run the production and report integration tests on MySQL or MariaDB, set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` in the test shell and run `npm run check` with `SUMMIT_TEST_MYSQL=1`. Use a fresh disposable database for each run because the report tests write fixtures.

Run `npm run check` with development dependencies installed. It checks the source, builds the frontend, and runs the standalone and production flows against temporary SQLite databases with simulated email delivery. The production test verifies secure cookies, organizer access, proof submission, replacement requests and approval.

## Before launch

- Confirm that the host approves the logos, names and phone numbers for public use on the site.
- Review the field of interest list. It is carried over from the earlier version and is not on the posters.
- Confirm the ₹150 fee and reconcile a payment made using the bundled KGISL IIM QR.
- Configure the approved sender and check live email delivery.
- Make one real payment and follow it through to confirmation.

Known limits:

- Only one browser holds a registration at a time. Verifying the email on a new device moves it there.
- Unverified drafts that share an email stay in the organizer list until deleted.
- Different email addresses can share the same mobile number.

## Restore the previous design

The earlier files are saved in `outputs/before-claude-redesign.tar`. Extract older archives in a separate folder because they use the earlier source layout.

The version with the "Pick a track" cards is in `outputs/before-timeline.tar`. The one before the device changes is in `outputs/before-responsive.tar`. The last version named Genius Summit is in `outputs/before-agentic-ai.tar`. Extract them the same way.
