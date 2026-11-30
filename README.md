# Genius Summit registration

Genius Summit is the working name for a student technology event. Students enter their name, address, college, degree, mobile, email, and field of interest. The server saves their details before verification or payment. After both OTP checks, students can pay by UPI, upload a screenshot, or return later using the same browser.

[Open the private Sites preview](https://genius-summit-registration.xkcreation359.chatgpt.site)

## Event landing and registration

The home route `/` introduces the summit and scrolls through four technical focus areas to the Register action. The registration form opens at `/register`. A focus card preselects the corresponding interest for a new registration. The form keeps its saved interest when a student returns with an existing browser session.

The landing page uses a large tilted circuit canvas, section reveals, and a distinct registration panel. The hero and form share the same animation lifecycle for resizing, pause controls, reduced motion, and offscreen suspension.

## Registration design

The visual system uses a forest-green schematic panel, light form surfaces, and a shared organizer theme. The auditorium photo was removed. The hero is drawn in Canvas from four labeled modules for AI, software, security, and robotics. Selecting a matching field of interest highlights its trace and module. The animation offers a pause button, respects reduced motion, and suspends rendering offscreen or in a hidden tab.

The student form links back to the event overview. The step indicator tracks Details, Verification, and Payment and stacks its labels at narrow widths. Organizer entry is available through the protected dashboard route.

## Organizer access

- Hosted organizers sign in through Sites with the ChatGPT account configured in `ADMIN_EMAIL`, then open `/admin`. The existing hosted preview has owner-only access.
- The Worker checks the trusted Sites account ID and email headers before it serves dashboard HTML. The email must match the configured organizer exactly, ignoring case. The page returns 404 for unauthorized requests at the application layer.
- The session check, registration list, payment screenshots, review actions, and Excel export each require organizer authorization. Private page responses use `no-store` and `noindex`. Proof files stay in private storage.
- The local Node server uses a signed, HTTP-only organizer session cookie after password sign-in. The local sign-in route and password endpoint are disabled on the hosted Worker.

## Run the local demo

Use Node.js 24 or newer.

```powershell
npm.cmd run demo
```

Open [the event landing page](http://127.0.0.1:3000/), [student registration](http://127.0.0.1:3000/register), or [local organizer sign-in](http://127.0.0.1:3000/organizer/sign-in). The demo organizer password is `summit-demo-2026`. Both demo codes are shown on screen and the demo QR carries no payment instructions. Use a sample PNG, JPG, or WebP to try proof review. Confirmation messages go to `.summit-data/demo/outbox/`.

## Configure live services

Use Sites runtime settings for the hosted app. For loopback operation, copy [the environment template](.env.example) to `.env` and run `npm.cmd run local` in the project folder. Keep provider credentials in runtime settings.

| Setting | Purpose |
| --- | --- |
| `ADMIN_EMAIL` | Hosted organizer’s ChatGPT email |
| `ADMIN_PASSWORD` | Local organizer password with at least 12 characters |
| `APP_SECRET` | Random secret of at least 32 characters for email OTPs and local organizer sessions |
| `RESEND_API_KEY`, `MAIL_FROM` | Email provider and verified sender for OTPs and confirmations |
| `TWILIO_VERIFY_SERVICE_SID`, `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET` | SMS OTP provider |
| `PAYMENT_AMOUNT`, `PAYMENT_PAYEE`, `PAYMENT_QR_URL` | INR amount, recipient name, and official UPI QR as an HTTPS image URL or image data URL |

The actual event name, official QR and fee, and live SMS and email provider settings are launch inputs. Run the demo for end-to-end testing with synthetic data.

## Source map

| Files | Responsibility |
| --- | --- |
| `views/landing.html`, `public/landing.css`, `public/landing.js` | Event overview, focus cards, and scroll-to-registration flow |
| `views/`, `public/summit.css` | Student and organizer templates and responsive styles |
| `public/summit-canvas.js`, `public/summit-motion.js`, `public/registration.js` | Shared canvas animation, schematic, form progression, and student API client |
| `lib/summit-pages.mjs`, `lib/summit-admin.mjs` | Dashboard page authorization, organizer session, review, and export |
| `lib/summit-api.mjs`, `lib/summit-providers.mjs`, `lib/summit-excel.mjs` | Registration workflow, provider adapters, and Excel generation |
| `worker/index.ts`, `scripts/summit-local.mjs` | Hosted Worker and loopback server |
| `.openai/hosting.json`, `drizzle/` | Sites project, D1 and private R2 bindings, and SQLite schema migration |

Students can resume via their browser session for up to 30 days. The organizer checks screenshots against the payment account before approval. The organizer can request a replacement screenshot and retry a failed confirmation email.

## Validation and release notes

- Initial version added student registration, dual OTP, proof review, confirmation email, and paid and unpaid Excel export. The second version added registration step motion and a circuit animation.
- The third release replaced the photo, styled student and organizer views, tied the schematic to the selected interest, and added server-side organizer page authorization.
- The event landing adds the `/` to `/register` journey, optional focus preselection, shared canvas controls, and motion for the sections below the hero. Browser QA verified the desktop flow and interest prefill, and checked the narrow landing at high zoom. Automated tests verified both routes, selection, motion state, and the full demo registration and organizer flow.
- Local QA covered guest and non-organizer rejection, organizer sign-in and sign-out, student save before verification, both demo OTPs, pay later, proof upload and replacement, confirmation, and paid and unpaid XLSX export.
- Browser QA checked the desktop layout, the cybersecurity module highlight, the animation pause control, and the narrow form at high zoom. The progress labels were adjusted after observing an overlap.
- Build the Worker with the Sites build helper from the project root. Package the exact committed source and build output and publish to the existing private Sites project. Keep the audience private until the event launch is authorized.
- For future updates, record the scope, relevant source and configuration changes, completed checks, unresolved items, and verified deployment result in the README handoff. Keep credentials, student data, and test proof files out of Git.
