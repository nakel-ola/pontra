import { SOURCE } from '@/lib/site'

/** Generated from the canvas design (Landing). */
export function Footer() {
  return (
<footer style={{ borderTop: "1px solid rgba(255,255,255,0.09)" }}>
<div className="wrap" style={{ paddingTop: "28px", paddingBottom: "36px", display: "flex", gap: "24px", flexWrap: "wrap", alignItems: "center", fontSize: "13px", color: "#7f8a87" }}>
<span style={{ fontWeight: "800", color: "#f2f4f3", letterSpacing: "-.02em" }}>pontra</span>
<a href="/privacy" style={{ color: "#7f8a87" }}>Privacy</a>
<a href="/safety" style={{ color: "#7f8a87" }}>Why websites get blocked</a>
<a href="/report" style={{ color: "#7f8a87" }}>Report a website</a>
<a href="/docs" style={{ color: "#7f8a87" }}>Docs</a>
<a href="/blocked" style={{ color: "#7f8a87" }}>Blocked websites</a>
{SOURCE && <a href={SOURCE} style={{ color: "#7f8a87" }}>Source code</a>}
<span style={{ marginLeft: "auto" }}>Not made by Anthropic or OpenAI.</span></div></footer>
  )
}
