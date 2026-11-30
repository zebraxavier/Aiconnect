# Genius Summit registration

Genius Summit is the working event name. The registration page saves student details before verification or payment. The organizer dashboard includes unpaid records, contact verification flags, screenshot review, confirmation email status, and an Excel download.

## Try the local demo

Use Node.js 24 or newer. From this folder, run the demo and open [Student registration](http://127.0.0.1:3000/) or [Organizer access](http://127.0.0.1:3000/admin).

```powershell
npm.cmd run demo
```

The organizer demo password is `summit-demo-2026`. The demo shows both one-time codes on screen. Its ₹499 student pass and QR are for testing. Upload a sample PNG, JPG, or WebP image to try screenshot review. Approval saves a sample confirmation in `.summit-data/demo/outbox/`.

## Configure the event

Set production values through Sites runtime settings or copy [.env.example](.env.example) to `.env` for local operation. Run `npm.cmd run local` to use local SQLite and the configured live providers. The local server listens on loopback.

| Setting | Purpose |
| --- | --- |
| `APP_SECRET` | Random secret of at least 32 characters for email OTPs and organizer sessions |
| `ADMIN_PASSWORD` | Organizer password of at least 12 characters |
| `ADMIN_EMAIL` | Optional Sites account email for organizer sign-in through ChatGPT |
| `RESEND_API_KEY`, `MAIL_FROM` | Resend API key and verified sender for email OTPs and payment confirmations |
| `TWILIO_VERIFY_SERVICE_SID`, `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET` | Twilio Verify service and API key for SMS OTPs |
| `PAYMENT_AMOUNT`, `PAYMENT_PAYEE`, `PAYMENT_QR_URL` | INR fee, recipient name, and the event’s official UPI QR image as an HTTPS URL or an image data URL |

Student progress resumes on the same browser for up to 30 days. The organizer verifies the payment against the payment account and can request a replacement screenshot. If confirmation delivery fails, the registration remains approved and the organizer can retry the email.

The shared registration logic is under `lib/`. The local app uses SQLite and stores screenshots on disk. The Sites Worker uses D1 and private R2 storage. Both use the SQL migration under `drizzle/`.

## Event artwork

The [registration hero](public/summit-hero.webp) was made with built-in ImageGen. The prompt was:

> Photorealistic editorial photograph for a premium Indian student technology summit registration website. Portrait 3:4 composition, wide shot from the rear of a large indoor auditorium, a crowd of college students in silhouette along the lower third, facing a single speaker on a distant stage. Dramatic deep indigo and violet theatrical lights, soft violet laser beams, one restrained warm amber spotlight. The top half is very dark with quiet negative space for separately overlaid web typography. Premium contemporary event photography, rich midnight black, subtle fine film grain. No readable text, no typography, no logos, no watermarks.

