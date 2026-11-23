"use client";

// Last-resort error page. Deliberately plain: it must not reveal what this site is.
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          fontFamily: "system-ui, sans-serif",
          padding: 24,
          background: "#0b0d10",
          color: "#e8eaed",
        }}
      >
        <h1 style={{ fontSize: 20 }}>Something went wrong</h1>
        <p style={{ color: "#9aa3ae" }}>Please try again.</p>
        <button
          type="button"
          onClick={reset}
          style={{
            marginTop: 12,
            padding: "10px 16px",
            borderRadius: 12,
            border: 0,
            background: "#4f46e5",
            color: "#fff",
          }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
