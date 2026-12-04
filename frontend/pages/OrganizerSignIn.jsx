import React from "react";

export default function OrganizerSignIn() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#0b1028" />
        <meta name="robots" content="noindex, nofollow" />
        <title>Organizer sign-in | Exploring Agentic AI</title>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/fonts/fonts.css" />
        <link rel="stylesheet" href="/summit.css" />
        <script type="module" src="/organizer-sign-in.js"></script>
      </head>
      <body>
        <div className="site-bar"><header className="site-header wrap"><a className="brand" href="/"><span className="brand-mark" aria-hidden="true">AI</span><span>Exploring Agentic AI</span></a><a className="quiet-link" href="/register">Student registration</a></header></div>
        <main className="wrap organizer">
          <section className="login">
            <h1>Organizer sign-in</h1>
            <p className="intro">Review registrations and payment screenshots.</p>
            <div id="sign-in-notice" className="notice error" role="alert" hidden></div>
            <form id="sign-in" className="fields" method="post">
              <label className="full">Organizer password<input id="organizer-password" name="password" type="password" autoComplete="current-password" maxLength="256" required autoFocus /></label>
              <button type="submit" className="primary full">Sign in</button>
            </form>
          </section>
        </main>
      </body>
    </html>
  );
}
