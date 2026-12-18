/* eslint-disable */
import { CONTACT_EMAIL, SOURCE } from '@/lib/site'

/** Generated from the canvas design (Privacy.dc.html). */
export function PrivacyDesign() {
  void SOURCE
  return (
    <>
<section className="wrap" style={{ paddingTop: "72px", paddingBottom: "40px", display: "flex", flexDirection: "column", gap: "16px", maxWidth: "1160px" }}>
<span className="eyebrow">Privacy</span>
<h1 style={{ margin: "0", fontSize: "52px", lineHeight: "1.05", fontWeight: "800", letterSpacing: "-.04em", maxWidth: "760px" }}>What Pontra knows about you</h1>
<p className="lead" style={{ maxWidth: "640px" }}>Short version: almost nothing. Pontra runs on your computer, and there is no Pontra account.</p></section>
<section className="wrap" style={{ paddingBottom: "64px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "20px" }}>
<div className="card" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
<span style={{ fontSize: "17px", fontWeight: "700" }}>Stays on your computer</span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>Your AI sign-in and your accounts</span></span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>The websites you connected, and what they may do</span></span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>Your task history (kept 1, 7 or 30 days, your choice)</span></span></div>
<div className="card" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
<span style={{ fontSize: "17px", fontWeight: "700" }}>Goes to the website you approved</span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>The answers to the tasks it starts</span></span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>Which account and model it uses, so it can show them</span></span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>Never your password, files or other chats</span></span></div></section>
<section className="wrap" style={{ paddingBottom: "96px", display: "flex", flexDirection: "column", gap: "18px" }}>
<h2 className="h2" style={{ fontSize: "28px" }}>When Pontra goes online</h2>
<table className="tbl">
<thead>
<tr>
<th>What</th>
<th>What is sent</th></tr></thead>
<tbody>
<tr>
<td style={{ fontWeight: "600", color: "#f2f4f3", width: "40%" }}>Your AI tasks</td>
<td style={{ color: "#9aa4a1" }}>From your computer to Anthropic or OpenAI, by Claude Code or Codex, under their privacy terms. Not through Pontra.</td></tr>
<tr>
<td style={{ fontWeight: "600", color: "#f2f4f3", width: "40%" }}>Checking for updates</td>
<td style={{ color: "#9aa4a1" }}>Your Pontra version and kind of computer.</td></tr>
<tr>
<td style={{ fontWeight: "600", color: "#f2f4f3", width: "40%" }}>The block list</td>
<td style={{ color: "#9aa4a1" }}>Nothing about you. Pontra only downloads it.</td></tr>
<tr>
<td style={{ fontWeight: "600", color: "#f2f4f3", width: "40%" }}>A report you send</td>
<td style={{ color: "#9aa4a1" }}>The website address, the reason, what you wrote, and your email if you gave one.</td></tr></tbody></table>
<p style={{ margin: "8px 0 0", fontSize: "14px", color: "#7f8a87" }}>This page is a plain summary. Questions: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p></section>
    </>
  )
}
