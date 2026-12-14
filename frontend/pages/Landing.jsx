import React from "react";
import { workshopCapacity, workshopDates, workshopDateSummary } from "../../backend/lib/summit-event.mjs";

export default function Landing() {
  return (
    <html lang="en" className="event-document">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#0b1028" />
        <meta name="description" content={`Exploring Agentic AI workshop at KGiSL IIM Auditorium. ${workshopDateSummary}. Hosted by the Department of Computer Science (MCA).`} />
        <meta property="og:title" content="Exploring Agentic AI" />
        <meta property="og:description" content={`Exploring Agentic AI workshop at KGiSL IIM Auditorium. ${workshopDateSummary}.`} />
        <title>Exploring Agentic AI Workshop | KGiSL-IIM</title>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/fonts/fonts.css" />
        <link rel="stylesheet" href="/summit.css" />
        <link rel="stylesheet" href="/landing.css" />
        <script type="module" src="/landing.js"></script>
      </head>
      <body className="landing-page">
        <a className="skip-link" href="#event-main">Skip to content</a>
        <header className="host-bar">
          <div className="host-layout wrap">
            <p className="host-department">Department of <span>Computer Science (MCA)</span></p>
            <img className="host-logo" src="/logos/kgisl-iim.png" width="620" height="206" alt="KGiSL Institute of Information Management, co-Kreate your Genius" />
            <div className="host-partners">
              <img src="/logos/kg-genius-labs.png" width="246" height="158" alt="KG Genius Labs" />
              <img src="/logos/innovation-council.png" width="226" height="102" alt="Institution’s Innovation Council, Ministry of HRD Initiative" />
            </div>
          </div>
        </header>
        <main id="event-main">
          <div className="hero">
            <div className="hero-copy wrap">
              <div className="hero-main">
                <p className="workshop-label">AI Workshop</p>
                <h1><span className="hero-kicker">Exploring</span> <span className="hero-title">Agentic AI</span></h1>
                <p className="hero-lead">From <strong>Concepts</strong> to Real-World Applications</p>
                <nav className="hero-actions" aria-label="Event navigation">
                  <a className="primary" href="/register">Register</a>
                  <a className="quiet-link" href="#agenda">See the agenda</a>
                  <a className="quiet-link" href="/organizer/sign-in">Organizer sign-in</a>
                </nav>
                <dl className="event-facts">
                  <div><dt>Time</dt><dd data-event-time="">10:00&nbsp;AM&nbsp;– 4:30&nbsp;PM</dd></div>
                  <div><dt>Venue</dt><dd data-event-venue="">KGiSL IIM Auditorium</dd></div>
                  <div><dt>Registration fee</dt><dd data-event-fee="">₹150</dd></div>
                </dl>
              </div>
              <section className="event-schedule" id="workshop-dates" aria-labelledby="workshop-dates-title">
                <h2 id="workshop-dates-title" data-event-date-label="">Workshop dates · Saturdays</h2>
                <ul className="event-dates" role="list" data-event-dates="">
                  {workshopDates.map(({ value, label }) => (
                    <li key={value}><time dateTime={value}>{label}</time></li>
                  ))}
                </ul>
                <p className="event-date-override" data-event-date="" hidden></p>
                <p className="schedule-capacity">{workshopCapacity} slots per date</p>
              </section>
            </div>
          </div>

          <section id="agenda" className="timeline-section wrap" aria-labelledby="agenda-title">
            <h2 id="agenda-title">Agenda</h2>
            <ol className="timeline">
              <li className="stop">
                <div className="stop-card"><h3>Prayer Song</h3></div>
                <p className="stop-side"><strong>10:00 AM – 10:05 AM</strong></p>
              </li>
              <li className="stop">
                <div className="stop-card"><h3>Welcome Address</h3></div>
                <p className="stop-side"><strong>10:05 AM – 10:10 AM</strong></p>
              </li>
              <li className="stop session" data-session="1">
                <div className="stop-card">
                  <p className="stop-label">Session 1</p>
                  <h3>Introduction to KGiSL IIM</h3>
                  <p><b>Dr. S. Saranya</b>, HoD</p>
                </div>
                <p className="stop-side"><strong>10:10 AM – 10:55 AM</strong></p>
              </li>
              <li className="stop session" data-session="2">
                <div className="stop-card">
                  <p className="stop-label">Session 2</p>
                  <h3>Introduction to Agentic AI and Intelligent Agents</h3>
                  <p><b>Dr. P. Krishnapriya</b>, Director</p>
                </div>
                <p className="stop-side"><strong>10:55 AM – 12:15 PM</strong></p>
              </li>
              <li className="stop session" data-session="3">
                <div className="stop-card">
                  <p className="stop-label">Session 3</p>
                  <h3>AI in Action: From Intelligent Agents to Personal Assistants</h3>
                  <p><b>Mr. J. Johnpaul</b>, Senior Developer, KG Genius Labs</p>
                </div>
                <p className="stop-side"><strong>12:15 PM – 01:00 PM</strong></p>
              </li>
              <li className="stop">
                <div className="stop-card"><h3>Lunch</h3></div>
                <p className="stop-side"><strong>01:00 PM – 02:00 PM</strong></p>
              </li>
              <li className="stop session" data-session="4">
                <div className="stop-card">
                  <p className="stop-label">Session 4</p>
                  <h3>Real-World Applications of Agentic AI</h3>
                  <p><b>Mr. E. Xavier Leonard</b>, II MCA</p>
                </div>
                <p className="stop-side"><strong>02:00 PM – 03:30 PM</strong></p>
              </li>
              <li className="stop">
                <div className="stop-card"><h3>SOI Campus Visit</h3></div>
                <p className="stop-side"><strong>03:30 PM – 04:00 PM</strong></p>
              </li>
              <li className="stop">
                <div className="stop-card"><h3>Valedictory Session &amp; Refreshments</h3></div>
                <p className="stop-side"><strong>04:00 PM – 04:30 PM</strong></p>
              </li>
            </ol>
          </section>

          <section id="registration" className="finale" aria-labelledby="join-title">
            <div className="finale-layout wrap">
              <div className="finale-copy">
                <h2 id="join-title">Get your student pass</h2>
                <p>Enter your details, verify your email, then pay <span data-event-fee="">₹150</span> by UPI and submit the screenshot and UTR.</p>
              </div>
              <div className="finale-pass" aria-hidden="true">
                <div className="pass" data-pass="" data-track="open">
                  <div className="pass-strap"></div>
                  <div className="pass-card">
                    <canvas className="pass-art" data-pass-art=""></canvas>
                    <span className="pass-slot"></span>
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
              </div>
              <form className="name-form" data-name-form="" action="/register">
                <label htmlFor="pass-name">Put your name on the pass</label>
                <input id="pass-name" data-name-input="" autoComplete="name" maxLength="100" placeholder="Type your name" />
                <button className="primary" type="submit">Register</button>
              </form>
            </div>
          </section>

          <section className="people wrap" aria-labelledby="people-title">
            <h2 id="people-title">Organizers and contact</h2>
            <ul className="people-list">
              <li><span>Director</span><strong>Dr. P. Krishnapriya</strong><p>KGiSL-IIM</p></li>
              <li><span>Head of Department</span><strong>Dr. S. Saranya</strong><p>Department of Computer Science (MCA)<br />KGiSL-IIM</p><a href="tel:+919578933371">+91 95789 33371</a></li>
              <li><span>Event Coordinator</span><strong>Mrs. R. Gomathi</strong><p>Assistant Professor<br />Department of Computer Science (MCA)<br />KGiSL-IIM</p><a href="tel:+918754098868">+91 87540 98868</a></li>
            </ul>
            <div className="help-list">
              <details><summary>Can I register now and pay later?</summary><p>Yes. Choose “Pay later” and open the registration page in the same browser within 30 days.</p></details>
              <details><summary>What if I don’t receive a verification code?</summary><p>Check your email address and spam folder. After 45 seconds, you can select “Resend OTP”.</p></details>
              <details><summary>What if my payment screenshot is unclear?</summary><p>The registration page shows the organizer’s note and lets you upload a new screenshot.</p></details>
            </div>
          </section>
        </main>
        <footer className="site-footer wrap"><span>© KGiSL Institute of Information Management</span></footer>
      </body>
    </html>
  );
}
