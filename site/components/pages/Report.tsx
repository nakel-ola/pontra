'use client'

import { useState } from 'react'

import { REVIEW_DAYS } from '@/lib/site'

/** Generated from the canvas design (Report.dc.html). */
export function ReportDesign() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState('')

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setState('sending')
    setError('')
    try {
      const res = await fetch('/v1/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: form.get('domain'), reason: form.get('reason'), note: form.get('note'), email: form.get('email') }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Something went wrong. Please try again.')
      setState('sent')
    } catch (err) {
      setError((err as Error).message)
      setState('idle')
    }
  }

  return (
    <>
<section className="wrap" style={{ paddingTop: "72px", paddingBottom: "40px", display: "flex", flexDirection: "column", gap: "16px", maxWidth: "1160px" }}>
<span className="eyebrow">Safety</span>
<h1 style={{ margin: "0", fontSize: "52px", lineHeight: "1.05", fontWeight: "800", letterSpacing: "-.04em", maxWidth: "760px" }}>Report a website</h1>
<p className="lead" style={{ maxWidth: "640px" }}>Tell us about a website that misused Pontra. A person reads every report.</p></section>
<section className="wrap" style={{ paddingBottom: "96px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "48px", alignItems: "start" }}>
{state === 'sent' ? (
<div className="card" role="status" style={{ display: "flex", flexDirection: "column", gap: "14px", padding: "32px", alignSelf: "start" }}>
<span style={{ fontSize: "22px", fontWeight: "700", letterSpacing: "-.02em" }}>Thanks, we got it.</span>
<span style={{ fontSize: "15px", lineHeight: "1.6", color: "#9aa4a1" }}>A person will look at the website within {REVIEW_DAYS} days. If it broke the rules, it's blocked for everyone using Pontra.</span>
<a href="/blocked" style={{ fontSize: "14px", fontWeight: "600" }}>See blocked websites</a>
</div>
) : (
<form className="card" onSubmit={send} style={{ display: "flex", flexDirection: "column", gap: "22px", padding: "32px" }}>
<div className="field">
<label htmlFor="site">Website address</label>
<input id="site" name="domain" required placeholder="example.com" autoComplete="off" /></div>
<fieldset style={{ border: "0", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "10px" }}>
<legend className="lb" style={{ fontSize: "14px", fontWeight: "600", marginBottom: "10px" }}>What happened?</legend>
<label className="radio">
<input type="radio" name="reason" defaultValue="impersonation" />
<span style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
<span style={{ fontSize: "15px", fontWeight: "600" }}>It pretends to be someone else</span>
<span style={{ fontSize: "14px", color: "#9aa4a1" }}>Another company's name or look</span></span></label>
<label className="radio">
<input type="radio" name="reason" defaultValue="misuse" defaultChecked />
<span style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
<span style={{ fontSize: "15px", fontWeight: "600" }}>It misused my AI</span>
<span style={{ fontSize: "14px", color: "#9aa4a1" }}>Tasks I didn't ask for, or using my plan for itself</span></span></label>
<label className="radio">
<input type="radio" name="reason" defaultValue="overreach" />
<span style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
<span style={{ fontSize: "15px", fontWeight: "600" }}>It asks for more than it needs</span>
<span style={{ fontSize: "14px", color: "#9aa4a1" }}>Abilities that don't fit what it does</span></span></label>
<label className="radio">
<input type="radio" name="reason" defaultValue="other" />
<span style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
<span style={{ fontSize: "15px", fontWeight: "600" }}>Something else</span>
<span style={{ fontSize: "14px", color: "#9aa4a1" }}>Tell us below</span></span></label></fieldset>
<div className="field">
<label htmlFor="what">{"What did you see? "}<span style={{ fontWeight: "400", color: "#7f8a87" }}>(optional)</span></label>
<textarea id="what" name="note" maxLength={2000} rows={4} placeholder="Say what happened, and when." /></div>
<div className="field">
<label htmlFor="mail">{"Your email "}<span style={{ fontWeight: "400", color: "#7f8a87" }}>(optional, only if you'd like a reply)</span></label>
<input id="mail" name="email" type="email" placeholder="you@example.com" /></div>
{error && <p className="err" role="alert">{error}</p>}
<button type="submit" disabled={state === 'sending'} className="pri" style={{ border: "0", cursor: "pointer", alignSelf: "flex-start", fontFamily: "inherit" }}>
<span className="arr">
<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
<path d="M5 12h14M13 6l6 6-6 6" /></svg></span>{state === 'sending' ? 'Sending…' : 'Send report'}</button></form>
)}
<div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
<div className="dash" style={{ padding: "24px", display: "flex", flexDirection: "column", gap: "10px" }}>
<span style={{ fontSize: "16px", fontWeight: "700" }}>Quicker from Pontra</span>
<span style={{ fontSize: "15px", lineHeight: "1.6", color: "#9aa4a1" }}>{"Open Pontra, click the website's account pill, then "}<b style={{ color: "#f2f4f3" }}>Report</b>. It fills in the address for you.</span></div>
<div style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "0 4px" }}>
<span style={{ fontSize: "16px", fontWeight: "700" }}>What happens next</span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>We look at the website within {REVIEW_DAYS} days.</span></span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>If it broke the rules, it's blocked for everyone using Pontra.</span></span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>We never share who reported it.</span></span>
<a href="/safety" style={{ fontSize: "14px", fontWeight: "600", paddingTop: "4px" }}>Why websites get blocked</a></div></div></section>
    </>
  )
}
