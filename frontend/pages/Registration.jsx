import React from "react";
import { workshopCapacity, workshopDateSummary } from "../../backend/lib/summit-event.mjs";

export default function Registration() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="description" content={`Register for the Exploring Agentic AI workshop at KGiSL IIM Auditorium. ${workshopDateSummary}.`} />
        <meta name="theme-color" content="#0b1028" />
        <title>Register | Exploring Agentic AI Workshop</title>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/fonts/fonts.css" />
        <link rel="stylesheet" href="/summit.css" />
        <script type="module" src="/registration.js"></script>
      </head>
      <body>
        <a className="skip-link" href="#registration">Skip to registration</a>
        <div className="registration-page">
          <aside className="pass-side" aria-label="Your student pass">
            <div className="pass-side-inner">
              <a className="brand" href="/" aria-label="Exploring Agentic AI home"><span className="brand-mark" aria-hidden="true">AI</span><span>Exploring Agentic AI</span></a>
              <div className="pass" data-pass="" data-track="open">
                <div className="pass-card">
                  <canvas className="pass-art" data-pass-art="" aria-hidden="true"></canvas>
                  <span className="pass-slot" aria-hidden="true"></span>
                  <div className="pass-body">
                    <p className="pass-event">Exploring Agentic AI student pass</p>
                    <p className="pass-name" data-pass-name="">Your name</p>
                    <p className="pass-college" data-pass-college="">Your college</p>
                  </div>
                  <div className="pass-foot">
                    <p data-pass-track="">Choose your interest</p>
                    <p className="pass-id"><span data-pass-id="">Reference pending</span><span className="pass-status" data-pass-status="">Draft</span></p>
                  </div>
                </div>
              </div>
              <p className="pass-when"><a href="/#workshop-dates" data-event-date="">{workshopDateSummary}</a><span data-event-time="">10:00 AM – 4:30 PM</span><span data-event-venue="">KGiSL IIM Auditorium</span></p>
              <p className="pass-fee"><span>Registration fee</span><strong data-fee=""></strong></p>
            </div>
          </aside>
          <div className="form-side">
            <div className="form-top"><a className="quiet-link" href="/">Event overview</a></div>
            <main className="form-panel" id="registration">
              <h1 className="visually-hidden">Exploring Agentic AI registration</h1>
              <div id="notice" className="notice" role="status" hidden></div>
              <div className="form-actions new-registration-actions" id="new-registration-actions" hidden><button className="secondary" id="new-registration" type="button">Start another registration</button></div>
              <ol className="steps" aria-label="Registration timeline">
              <li aria-current="step" data-step="1"><p className="step-label">Details</p>
              <section data-view="details">
                <h2 tabIndex="-1">Your details</h2>
                <p className="intro">Enter your details and verify your email to continue to payment.</p>
                <form id="details" className="fields" method="post">
                  <label className="full booking-date">Workshop date
                    <select id="field-workshopDate" name="workshopDate" aria-describedby="workshop-date-note" required>
                      <option value="">Choose one workshop date</option>
                    </select>
                    <span id="workshop-date-note" className="fineprint" role="status">{workshopCapacity} slots per date.</span>
                  </label>
                  <label>Full name<input id="field-name" name="name" autoComplete="name" placeholder="e.g. Ananya Kumar" maxLength="100" required /></label>
                  <label>College or university<input id="field-college" name="college" autoComplete="organization" maxLength="160" required /></label>
                  <label>Degree or programme<input id="field-degree" name="degree" placeholder="e.g. B.E. Computer Science" maxLength="100" required /></label>
                  <label>Department<input id="field-department" name="department" placeholder="e.g. Computer Science" maxLength="100" required /></label>
                  <label>Mobile number<input id="field-phone" name="phone" type="tel" autoComplete="tel" placeholder="98765 43210" maxLength="23" required /></label>
                  <label>Address<input id="field-address" name="address" autoComplete="street-address" placeholder="Street, city and PIN code" maxLength="500" required /></label>
                  <fieldset className="interest full" id="field-interest">
                    <legend>Field of interest</legend>
                    <div className="interest-options">
                      <label data-track="ai"><input type="radio" name="interest" value="AI &amp; Data Science" required />AI &amp; Data Science</label>
                      <label data-track="software"><input type="radio" name="interest" value="Software Development" />Software Development</label>
                      <label data-track="security"><input type="radio" name="interest" value="Cybersecurity" />Cybersecurity</label>
                      <label data-track="robotics"><input type="radio" name="interest" value="Robotics &amp; Engineering" />Robotics &amp; Engineering</label>
                      <label data-track="design"><input type="radio" name="interest" value="Design &amp; Product" />Design &amp; Product</label>
                      <label data-track="venture"><input type="radio" name="interest" value="Entrepreneurship" />Entrepreneurship</label>
                      <label data-track="other"><input type="radio" name="interest" value="Other" />Other</label>
                    </div>
                  </fieldset>
                  <div className="full" id="email-fields">
                    <label htmlFor="field-email">Email address</label>
                    <div className="email-entry">
                      <input id="field-email" name="email" type="email" autoComplete="email" placeholder="you@example.com" maxLength="254" required />
                      <button className="secondary" id="send-email-otp" type="button" disabled>Send OTP</button>
                    </div>
                    <p className="email-note" id="email-note" role="status" hidden></p>
                    <p className="email-note" id="new-email-note" hidden>Using a different email starts a separate registration. Update the student details before sending the OTP.</p>
                  </div>
                  <div className="full"><button className="primary" id="to-payment" type="submit" disabled>Continue to payment</button>
                  <p className="fineprint">We use your details to manage registration and payment.</p></div>
                </form>
              </section></li>
              <li data-step="2"><p className="step-label">Payment</p>
              <section data-view="payment" hidden>
                <h2 tabIndex="-1">Pay and upload proof</h2>
                <p className="intro">Scan the QR code in your UPI app. After paying, upload a screenshot of your payment receipt and enter its transaction reference (UTR).</p>
                <div className="payment-card">
                  <div className="qr"><img id="qr-image" alt="UPI payment QR code" hidden /><span id="qr-unavailable">QR not available yet</span></div>
                  <div>
                    <strong className="amount" data-fee=""></strong>
                    <p id="payee" className="payee"></p>
                    <p id="payment-help" className="muted"></p>
                    <p className="upi-row" id="upi-row" hidden><code id="upi-id"></code><button className="text-button" type="button" id="copy-upi">Copy UPI ID</button></p>
                    <div className="payment-links"><a className="secondary" id="open-upi" hidden>Open UPI app</a><a className="secondary" id="save-qr" download="agentic-ai-qr" hidden>Save QR image</a></div>
                  </div>
                </div>
                <form id="payment" className="fields" method="post" encType="multipart/form-data">
                  <label className="full">Payment screenshot<span className="upload-zone" id="upload-zone"><img id="proof-preview" alt="" hidden /><span><strong id="upload-title">Choose or drop a screenshot</strong><span id="file-name">PNG, JPG or WebP, up to 5 MB</span></span><input name="proof" id="proof" type="file" accept="image/png,image/jpeg,image/webp" required /></span></label>
                  <label className="full">12-digit UPI reference (UTR/RRN)<input id="field-reference" name="reference" placeholder="From your payment receipt" inputMode="numeric" autoComplete="off" required /></label>
                  <div className="full form-actions"><button className="primary" id="submit-proof" type="submit">Submit for review</button><button className="text-button" id="pay-later" type="button">Pay later</button><button className="text-button" id="edit-details" type="button">Edit details</button></div>
                </form>
              </section></li>
              <li data-step="3"><p className="step-label">Your pass</p>
              <section data-view="status" hidden>
                <h2 id="status-title" tabIndex="-1"></h2>
                <p className="intro" id="status-copy"></p>
                <div className="reference-card"><div><span>Registration reference</span><strong id="registration-id"></strong></div><button className="secondary" id="copy-reference" type="button">Copy</button></div>
                <div className="form-actions">
                  <button className="primary" id="resume-payment" type="button" hidden></button>
                  <button className="primary" id="save-pass" type="button" hidden>Save pass image</button>
                  <button className="text-button" id="refresh-status" type="button" hidden>Refresh status</button>
                </div>
              </section></li>
              </ol>
              <dialog id="otp-dialog" className="otp-dialog" aria-labelledby="otp-title" aria-describedby="otp-description">
                <h2 id="otp-title">Enter your email OTP</h2>
                <p id="otp-description" className="muted">We sent a six-digit code to <strong id="otp-email"></strong>. It is valid for 10 minutes. Check your spam folder if you don’t see it.</p>
                <div id="otp-feedback" className="notice" role="status" hidden></div>
                <label className="otp-field">Six-digit OTP<input id="email-code" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" autoComplete="one-time-code" /></label>
                <button className="primary" id="verify-email-otp" type="button" disabled>Verify email</button>
                <div className="otp-links">
                  <button className="text-button" id="resend-email-otp" type="button" disabled>Resend OTP</button>
                  <button className="text-button" id="close-otp" type="button">Change email</button>
                </div>
              </dialog>
              <noscript><p>Enable JavaScript to register.</p></noscript>
            </main>
            <footer className="site-footer form-panel"><span>© KGiSL Institute of Information Management</span><span data-event-contact="" hidden></span></footer>
          </div>
        </div>
      </body>
    </html>
  );
}
