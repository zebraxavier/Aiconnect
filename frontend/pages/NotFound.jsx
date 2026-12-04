import React from "react";

export default function NotFound() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#0b1028" />
        <meta name="robots" content="noindex" />
        <title>Page not found | Exploring Agentic AI</title>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/fonts/fonts.css" />
        <link rel="stylesheet" href="/summit.css" />
      </head>
      <body>
        <main className="message-page"><h1>Page not found</h1><p>This address does not match a page on the event site.</p><a className="primary" href="/">Go to the event page</a></main>
      </body>
    </html>
  );
}
