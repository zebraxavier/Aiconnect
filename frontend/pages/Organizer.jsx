import React from "react";

export default function Organizer() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#0b1028" />
        <meta name="robots" content="noindex" />
        <title>Organizer | Exploring Agentic AI</title>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/fonts/fonts.css" />
        <link rel="stylesheet" href="/summit.css" />
        <script type="module" src="/organizer.js"></script>
      </head>
      <body>
        <div className="site-bar"><header className="site-header wrap"><a className="brand" href="/"><span className="brand-mark" aria-hidden="true">AI</span><span>Exploring Agentic AI</span></a><a className="quiet-link" href="/register">Student registration</a></header></div>
        <main className="wrap organizer">
          <div id="admin-notice" className="notice" role="status" hidden></div>
          <section id="dashboard" hidden>
            <div className="admin-title"><h1>Registrations</h1><div className="admin-actions"><button id="refresh" className="secondary" type="button">Refresh</button><a className="secondary" href="/api/summit/admin/export">Download Excel</a><button id="logout" className="secondary" type="button">Sign out</button></div></div>
            <div className="status-tabs" id="status-tabs" role="group" aria-label="Filter by payment status"></div>
            <div className="filters">
              <label>Search<input type="search" id="search" placeholder="Name, email, mobile, reference or UTR" /></label>
              <label>Workshop date<select id="workshop-date"><option value="">All dates</option></select></label>
              <label>Field of interest<select id="interest"><option value="">All fields</option></select></label>
            </div>
            <div className="table-panel">
              <div className="table-scroll"><table><thead><tr><th>Student</th><th>Contact</th><th>Field of interest</th><th>Payment</th><th><span className="visually-hidden">Action</span></th></tr></thead><tbody id="records"></tbody></table></div>
            </div>
            <div className="pagination"><span id="page-label"></span><button className="secondary" id="previous" type="button">Previous</button><button className="secondary" id="next" type="button">Next</button></div>
          </section>
        </main>
        <dialog id="review" className="review-dialog" aria-labelledby="review-title"><div className="dialog-title"><h2 id="review-title">Registration details</h2><form method="dialog"><button className="secondary" aria-label="Close registration details">Close</button></form></div><div id="review-content"></div></dialog>
        <dialog id="delete-registration" className="delete-dialog" aria-labelledby="delete-title" aria-describedby="delete-description">
          <h2 id="delete-title">Delete registration?</h2>
          <p id="delete-description"></p>
          <form method="dialog" className="form-actions"><button className="secondary" value="cancel" autoFocus>Cancel</button><button className="secondary danger" value="delete">Delete permanently</button></form>
        </dialog>
      </body>
    </html>
  );
}
