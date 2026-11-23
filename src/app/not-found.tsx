// Deliberately plain: looks the same as the proxy's bare 404.
export default function NotFound() {
  return (
    <main style={{ padding: 16, fontFamily: "serif" }}>
      <h1 style={{ fontSize: 32, fontWeight: 700, margin: "16px 0" }}>Not Found</h1>
      <p>The requested URL was not found on this server.</p>
    </main>
  );
}
