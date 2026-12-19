'use client'

import { useEffect, useState } from 'react'

import { formatDate } from '@/lib/site'
import type { Release } from '@/lib/release'

type Os = 'mac' | 'windows' | 'linux'

const MINE = { border: '1.5px solid var(--a)', boxShadow: '0 0 0 4px rgba(47,179,166,.18)' }
const OTHER = { border: '1px solid rgba(255,255,255,0.10)' }

function Badge() {
  return <span style={{ fontSize: '12px', fontWeight: 600, color: '#5fd0c4', background: 'rgba(47,179,166,.14)', borderRadius: '11px', padding: '3px 9px' }}>Your computer</span>
}

/** A download link, or "Coming soon" until that file is released. */
function Get({ url, className, style, children }: { url: string | null; className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  if (!url) return <span className={`${className ?? ''} soon`} style={style} aria-disabled="true">{children}</span>
  return <a className={className} href={url} style={style}>{children}</a>
}

/** Generated from the canvas design (Download.dc.html). */
export function DownloadDesign({ release }: { release: Release }) {
  const [os, setOs] = useState<Os>('mac')
  useEffect(() => {
    const p = `${navigator.userAgent} ${navigator.platform}`.toLowerCase()
    setOs(p.includes('win') ? 'windows' : p.includes('linux') || p.includes('x11') ? 'linux' : 'mac')
  }, [])
  const d = release.downloads
  const released = Object.values(d).some(Boolean)
  const card = (o: Os) => ({ ...(os === o ? MINE : OTHER), display: 'flex', flexDirection: 'column' as const, gap: '18px' })
  const button = (o: Os) => (os === o ? 'pri' : 'ghost')

  return (
    <>
<section className="wrap" style={{ paddingTop: "72px", paddingBottom: "40px", display: "flex", flexDirection: "column", gap: "16px", maxWidth: "1160px" }}>
<span className="eyebrow">Download</span>
<h1 style={{ margin: "0", fontSize: "52px", lineHeight: "1.05", fontWeight: "800", letterSpacing: "-.04em", maxWidth: "760px" }}>Get Pontra for your computer</h1>
<p className="lead" style={{ maxWidth: "640px" }}>Free. It sets itself up in about a minute, and updates itself after that.</p>
{!released && <span className="pill" role="status" style={{ alignSelf: "flex-start", background: "rgba(245,158,11,.14)", color: "#fbbf24", height: "30px", padding: "0 14px", fontSize: "13.5px" }}>Not released yet. Downloads open here at launch.</span>}</section>
<section className="wrap" style={{ paddingBottom: "72px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "20px" }}>
<div className="card" style={card('mac')}>
<div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
<svg width="28" height="28" viewBox="0 0 24 24" fill="#f2f4f3" aria-hidden="true">
<path d="M16.4 12.6c0-2.4 2-3.6 2.1-3.7-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.8-1.6 0-3.2 1-4 2.5-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.8 2.5 3 2.4 1.2 0 1.7-.8 3.2-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.8 0 0-2.6-1-2.6-4zM14 5.4c.7-.8 1.1-1.9 1-3-1 0-2.1.7-2.8 1.5-.6.7-1.2 1.8-1 2.9 1.1.1 2.2-.6 2.8-1.4z" /></svg>
<span style={{ fontSize: "22px", fontWeight: "700", letterSpacing: "-.02em" }}>Mac</span>
<span style={{ marginLeft: "auto" }}>{os === 'mac' && <Badge />}</span></div>
<span style={{ fontSize: "14px", color: "#9aa4a1", lineHeight: "1.5" }}>macOS 12 or newer. One download for Apple silicon and Intel.</span>
<Get url={d.mac} className={button('mac')} style={{ alignSelf: "flex-start" }}>
{os === 'mac' && <span className="arr">
<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" /></svg></span>}Download for Mac</Get>
<div style={{ display: "flex", gap: "16px", flexWrap: "wrap" }}>
{release.notes && <a href={release.notes} style={{ fontSize: "14px", fontWeight: "600", color: "#f2f4f3" }}>Release notes</a>}</div></div>
<div className="card" style={card('windows')}>
<div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
<svg width="26" height="26" viewBox="0 0 24 24" fill="#f2f4f3" aria-hidden="true">
<path d="M2 4.5l8-1.1v7.8H2zm9-1.2L22 2v9.2H11zM2 12.2h8V20l-8-1.1zm9 0h11V22l-11-1.5z" /></svg>
<span style={{ fontSize: "22px", fontWeight: "700", letterSpacing: "-.02em" }}>Windows</span>
<span style={{ marginLeft: "auto" }}>{os === 'windows' && <Badge />}</span></div>
<span style={{ fontSize: "14px", color: "#9aa4a1", lineHeight: "1.5" }}>Windows 10 and 11. Installs for you only, no admin needed.</span>
<Get url={d.windows} className={button('windows')} style={{ alignSelf: "flex-start" }}>Download for Windows</Get>
<div style={{ display: "flex", gap: "16px", flexWrap: "wrap" }}>
{release.notes && <a href={release.notes} style={{ fontSize: "14px", fontWeight: "600", color: "#f2f4f3" }}>Release notes</a>}</div></div>
<div className="card" style={card('linux')}>
<div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#f2f4f3" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
<rect x="3" y="4" width="18" height="14" rx="2" />
<path d="M7 9l3 2.5L7 14M12 14h5M8 21h8" /></svg>
<span style={{ fontSize: "22px", fontWeight: "700", letterSpacing: "-.02em" }}>Linux</span>
<span style={{ marginLeft: "auto" }}>{os === 'linux' && <Badge />}</span></div>
<span style={{ fontSize: "14px", color: "#9aa4a1", lineHeight: "1.5" }}>Ubuntu, Debian, Fedora and most others.</span>
<Get url={d.appImage} className={button('linux')} style={{ alignSelf: "flex-start" }}>Download AppImage</Get>
<div style={{ display: "flex", gap: "16px", flexWrap: "wrap" }}>
<Get url={d.deb} style={{ fontSize: "14px", fontWeight: "600", color: "#f2f4f3" }}>.deb package</Get>
<Get url={d.rpm} style={{ fontSize: "14px", fontWeight: "600", color: "#f2f4f3" }}>.rpm package</Get>
{release.linuxRepos && <a href="#linux-repos" style={{ fontSize: "14px", fontWeight: "600", color: "#f2f4f3" }}>Install with apt or dnf</a>}</div></div></section>
<section style={{ background: "#151a19", borderTop: "1px solid rgba(255,255,255,0.08)", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
<div className="wrap" style={{ paddingTop: "80px", paddingBottom: "88px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "48px" }}>
<div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
<h2 className="h2" style={{ fontSize: "32px" }}>After you download</h2>
<ol style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "18px" }}>
<li style={{ display: "flex", gap: "14px" }}>
<span className="num">1</span>
<span style={{ fontSize: "15.5px", lineHeight: "1.6", color: "#c9cfcd" }}>
<b style={{ color: "#f2f4f3" }}>Open Pontra.</b>{" On a Mac, drag it to Applications first. It lives in your menu bar (on Windows and Linux, the system tray)."}</span></li>
<li style={{ display: "flex", gap: "14px" }}>
<span className="num">2</span>
<span style={{ fontSize: "15.5px", lineHeight: "1.6", color: "#c9cfcd" }}>
<b style={{ color: "#f2f4f3" }}>Pick your AI.</b>{" Pontra finds Claude Code or Codex. If you have neither, it installs one and helps you sign in."}</span></li>
<li style={{ display: "flex", gap: "14px" }}>
<span className="num">3</span>
<span style={{ fontSize: "15.5px", lineHeight: "1.6", color: "#c9cfcd" }}>
<b style={{ color: "#f2f4f3" }}>Connect a website.</b>{" On a website that works with Pontra, click Connect and approve it in Pontra."}</span></li></ol></div>
<div className="card" style={{ display: "flex", flexDirection: "column", gap: "14px", alignSelf: "start" }}>
<span style={{ fontSize: "17px", fontWeight: "700" }}>What you need</span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>{"A "}<b style={{ color: "#f2f4f3" }}>Claude</b>{" plan (Pro or Max) or a "}<b style={{ color: "#f2f4f3" }}>ChatGPT</b>{" plan (Plus, Pro or Business)"}</span></span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>Claude Code or Codex. Pontra can install it for you</span></span>
<span className="chk">
<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: "3px" }} aria-hidden="true">
<path d="M3 8.5l3 3 7-7.5" /></svg>
<span>About 100 MB of space</span></span>
<span style={{ fontSize: "13px", color: "#7f8a87", borderTop: "1px solid rgba(255,255,255,0.10)", paddingTop: "12px" }}>Latest version {release.version}{release.date ? ` · released ${formatDate(Date.parse(release.date))}` : ''}</span></div></div></section>
{release.linuxRepos && <LinuxRepos />}
<section className="wrap" style={{ paddingTop: "72px", paddingBottom: "88px", display: "flex", flexWrap: "wrap", gap: "24px", alignItems: "center", justifyContent: "space-between" }}>
<div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
<span style={{ fontSize: "22px", fontWeight: "700", letterSpacing: "-.02em" }}>Building a website?</span>
<span style={{ fontSize: "15px", color: "#9aa4a1" }}>Add Pontra to it with a free npm package.</span></div>
<a className="pri" href="/docs">
<span className="arr">
<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
<path d="M5 12h14M13 6l6 6-6 6" /></svg></span>Read the developer docs</a></section>
    </>
  )
}

const APT = `sudo install -d -m 0755 /etc/apt/keyrings
sudo curl -fsSLo /etc/apt/keyrings/pontra.asc https://pontra.dev/linux/pontra.asc
echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/pontra.asc] https://pontra.dev/apt stable main" \\
  | sudo tee /etc/apt/sources.list.d/pontra.list
sudo apt update && sudo apt install pontra`

const DNF = `sudo curl -fsSLo /etc/yum.repos.d/pontra.repo https://pontra.dev/linux/pontra.repo
sudo dnf install Pontra`

/** Installing from Pontra's apt and dnf repositories, so system updates keep it current. */
function LinuxRepos() {
  return (
    <section id="linux-repos" className="wrap" style={{ paddingTop: 72 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 920 }}>
      <h2 className="h2" style={{ fontSize: 32 }}>Install on Linux with apt or dnf</h2>
      <span style={{ fontSize: 15.5, lineHeight: 1.6, color: '#c9cfcd' }}>
        Add Pontra’s repository once, and your system’s updates keep Pontra up to date along with everything else. Every package and list is signed.
      </span>
      <span style={{ fontSize: 15, fontWeight: 700, marginTop: 10 }}>Ubuntu, Debian and others that use apt</span>
      <div className="code" style={{ margin: 0 }}>{APT}</div>
      <span style={{ fontSize: 15, fontWeight: 700, marginTop: 10 }}>Fedora, RHEL and others that use dnf</span>
      <div className="code" style={{ margin: 0 }}>{DNF}</div>
      </div>
    </section>
  )
}
