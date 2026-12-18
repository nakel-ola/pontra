/** Generated from the canvas design (Landing). */
export function Header() {
  return (
<header className="nav" style={{ borderBottom: "1px solid rgba(255,255,255,0.09)" }}>
<div className="wrap" style={{ height: "72px", display: "flex", alignItems: "center", gap: "28px", flexWrap: "wrap" }}>
<a href="/" style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none", color: "#f2f4f3" }} aria-label="Pontra home">
<span style={{ width: "32px", height: "32px", borderRadius: "9px", background: "var(--a)", display: "flex", alignItems: "center", justifyContent: "center" }}>
<svg width="22" height="22" viewBox="0 0 100 100" aria-hidden="true">
<circle cx="24" cy="64" r="13" fill="#fff" />
<circle cx="50" cy="42" r="15" fill="#fff" />
<circle cx="76" cy="64" r="13" fill="#fff" />
<path d="M36.51 67.54 C38.73 59.68 41.17 57.35 50.58 56.99 L35.31 38.95 C33.40 48.17 30.70 50.19 22.58 51.08 Z" fill="#fff" />
<path d="M49.42 56.99 C58.83 57.35 61.27 59.68 63.49 67.54 L77.42 51.08 C69.30 50.19 66.60 48.17 64.69 38.95 Z" fill="#fff" /></svg></span>
<span style={{ fontSize: "19px", fontWeight: "800", letterSpacing: "-.03em" }}>pontra</span></a>
<nav aria-label="Main" style={{ display: "flex", gap: "24px", flexWrap: "wrap", marginRight: "auto" }}>
<a className="l" href="/#how">How it works</a>
<a className="l" href="/#safety">Safety</a>
<a className="l" href="/docs">For developers</a>
<a className="l" href="/#faq">Questions</a></nav>
<a className="ghost" href="/download" style={{ height: "40px", padding: "0 18px", fontSize: "14px", borderStyle: "solid", borderColor: "rgba(255,255,255,.3)" }}>Download</a></div></header>
  )
}
