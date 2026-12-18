/* eslint-disable */
import { SOURCE } from '@/lib/site'

/** Generated from the canvas design (Blocked.dc.html). */
export function BlockedDesign() {
  void SOURCE
  return (
    <>
<section className="wrap" style={{ paddingTop: "72px", paddingBottom: "40px", display: "flex", flexDirection: "column", gap: "16px", maxWidth: "1160px" }}>
<span className="eyebrow">Safety</span>
<h1 style={{ margin: "0", fontSize: "52px", lineHeight: "1.05", fontWeight: "800", letterSpacing: "-.04em", maxWidth: "760px" }}>Why websites get blocked</h1>
<p className="lead" style={{ maxWidth: "640px" }}>Pontra keeps a short list of websites that misused it. When a website is on the list, Pontra stops it from using your AI, even if you approved it before.</p></section>
<section className="wrap" style={{ paddingBottom: "72px", display: "flex", flexDirection: "column", gap: "24px" }}>
<h2 className="h2" style={{ fontSize: "28px" }}>What gets a website blocked</h2>
<div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: "16px" }}>
<div className="card" style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "24px" }}>
<span style={{ fontSize: "17px", fontWeight: "700" }}>Pretending to be someone else</span>
<span style={{ fontSize: "15px", lineHeight: "1.6", color: "#9aa4a1" }}>Using another company's name or look to get people to connect.</span></div>
<div className="card" style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "24px" }}>
<span style={{ fontSize: "17px", fontWeight: "700" }}>Misusing your AI</span>
<span style={{ fontSize: "15px", lineHeight: "1.6", color: "#9aa4a1" }}>Running tasks you didn't ask for, or using your plan for its own work.</span></div>
<div className="card" style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "24px" }}>
<span style={{ fontSize: "17px", fontWeight: "700" }}>Asking for more than it needs</span>
<span style={{ fontSize: "15px", lineHeight: "1.6", color: "#9aa4a1" }}>Abilities that have nothing to do with what the website does.</span></div>
<div className="card" style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "24px" }}>
<span style={{ fontSize: "17px", fontWeight: "700" }}>Breaking the rules another way</span>
<span style={{ fontSize: "15px", lineHeight: "1.6", color: "#9aa4a1" }}>Hiding what it does, or getting around your choices in Pontra.</span></div></div></section>
<section style={{ background: "#151a19", borderTop: "1px solid rgba(255,255,255,0.08)", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
<div className="wrap" style={{ paddingTop: "72px", paddingBottom: "80px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "48px" }}>
<div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
<h2 className="h2" style={{ fontSize: "28px" }}>How it works</h2>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>{"People report websites from Pontra or from "}<a href="/report">this website</a>.</span></span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>A person at Pontra checks every report. Nothing is blocked automatically.</span></span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>{"Pontra downloads the list every few hours. It's signed, so nobody else can change it, and "}<a href="/blocked">anyone can see it</a>.</span></span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>The list holds website addresses only. It says nothing about you.</span></span></div>
<div className="card" style={{ display: "flex", flexDirection: "column", gap: "14px", alignSelf: "start" }}>
<span style={{ fontSize: "17px", fontWeight: "700" }}>If a website you use was blocked</span>
<span style={{ fontSize: "15px", lineHeight: "1.6", color: "#9aa4a1" }}>Pontra shows it as blocked and won't run its tasks. You can remove it from Settings › Websites. Nothing else on your computer is affected.</span>
<span style={{ fontSize: "17px", fontWeight: "700", paddingTop: "8px" }}>If you run the website</span>
<span style={{ fontSize: "15px", lineHeight: "1.6", color: "#9aa4a1" }}>Prove the website is yours and tell us what changed. A person reviews every appeal.</span>
<a href="/appeal" style={{ fontSize: "14px", fontWeight: "600" }}>Appeal a block</a></div></div></section>
<section className="wrap" style={{ paddingTop: "64px", paddingBottom: "80px", display: "flex", flexWrap: "wrap", gap: "24px", alignItems: "center", justifyContent: "space-between" }}>
<span style={{ fontSize: "22px", fontWeight: "700", letterSpacing: "-.02em" }}>Seen a website misuse Pontra?</span>
<a className="pri" href="/report">
<span className="arr">
<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
<path d="M5 12h14M13 6l6 6-6 6" /></svg></span>Report a website</a></section>
    </>
  )
}
