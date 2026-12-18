/* eslint-disable */
import { SOURCE } from '@/lib/site'

/** Generated from the canvas design (Docs.dc.html). */
export function DocsDesign() {
  void SOURCE
  return (
    <>
<section className="wrap" style={{ paddingTop: "56px", paddingBottom: "96px", display: "flex", flexWrap: "wrap", gap: "56px", alignItems: "flex-start" }}>
<div style={{ flex: "0 1 220px" }}>
<nav className="side" aria-label="Docs" style={{ position: "sticky", top: "24px", display: "flex", flexDirection: "column", gap: "2px" }}>
<span style={{ fontSize: "12px", fontWeight: "600", color: "#7f8a87", padding: "0 12px 6px", letterSpacing: ".02em" }}>GET STARTED</span>
<a className="on" href="#quick">Quick start</a>
<a href="#abilities">Abilities</a>
<a href="#tasks">Running a task</a>
<a href="#tools">Tools</a>
<span style={{ fontSize: "12px", fontWeight: "600", color: "#7f8a87", padding: "18px 12px 6px", letterSpacing: ".02em" }}>GUIDES</span>
<a href="#states">Connection states</a>
<a href="#react">React</a>
<a href="#localhost">Testing on localhost</a>
<a href="#errors">Errors</a></nav></div>
<article className="doc" style={{ flex: "1 1 480px", maxWidth: "760px", minWidth: "0" }}>
<span className="eyebrow">Developer docs</span>
<h1 id="quick" style={{ margin: "12px 0 14px", fontSize: "44px", lineHeight: "1.08", fontWeight: "800", letterSpacing: "-.035em" }}>Quick start</h1>
<p style={{ fontSize: "18px !important" }}>Let people use their own Claude or ChatGPT plan on your website. You declare what your website can do; Pontra asks the person, then runs the AI on their computer. You pay nothing for their tokens.</p>
<div className="code">
<span className="c">{"# any website"}</span>{"\nnpm install @pontra/web\n"}<span className="c">{"# or, for React"}</span>{"\nnpm install @pontra/react"}</div>
<h2 id="abilities">1. Say what your website can do</h2>
<p>Abilities are the things the AI may do on your website, in plain words. The person sees them when they connect, and can turn optional ones off.</p>
<div className="code">
<span className="k">{"import"}</span>{" { createPontra } "}<span className="k">{"from"}</span>{" "}<span className="s">{"'@pontra/web'"}</span>{"\n\n"}<span className="k">{"const"}</span>{" pontra = createPontra({\n  app: { name: "}<span className="s">{"'Help desk'"}</span>{" },\n  abilities: [\n    { id: "}<span className="s">{"'read_ticket'"}</span>{", label: "}<span className="s">{"'Read the ticket you have open'"}</span>{" },\n    { id: "}<span className="s">{"'draft_reply'"}</span>{", label: "}<span className="s">{"'Write drafts in the reply box'"}</span>{" },\n    { id: "}<span className="s">{"'apply_credit'"}</span>{", label: "}<span className="s">{"'Add store credit to an order'"}</span>{", optional: "}<span className="k">{"true"}</span>{" },\n  ],\n})"}</div>
<h2>2. Connect</h2>
<p>{"Call "}<span className="ic">connect()</span>{" when the person clicks your Connect button. Show the code it returns; Pontra shows the same code, and the person approves there."}</p>
<div className="code">
<span className="k">{"const"}</span>{" pairing = "}<span className="k">{"await"}</span>{" pontra.connect()\nshowCode(pairing.code)     "}<span className="c">{"// e.g. \"195 633\""}</span>{"\n"}<span className="k">{"await"}</span>{" pairing.done          "}<span className="c">{"// resolves when they approve"}</span></div>
<h2 id="tasks">3. Run a task</h2>
<p>A task is a prompt plus the tools it may use. Tasks a person starts with a click are never limited by Pontra.</p>
<div className="code">
<span className="k">{"const"}</span>{" task = pontra.run({ prompt: "}<span className="s">{"'Write a short, kind reply to this ticket'"}</span>{", tools })\n\n"}<span className="k">{"for await"}</span>{" ("}<span className="k">{"const"}</span>{" event "}<span className="k">{"of"}</span>{" task) {\n  "}<span className="k">{"if"}</span>{" (event.type === "}<span className="s">{"'text'"}</span>{") showText(event.delta)\n  "}<span className="k">{"if"}</span>{" (event.type === "}<span className="s">{"'step'"}</span>{") showStep(event.tool, event.status)\n}\n"}<span className="k">{"const"}</span>{" { text } = "}<span className="k">{"await"}</span>{" task.result   "}<span className="c">{"// task.stop() cancels it"}</span></div>
<h2 id="tools">4. Give the AI tools</h2>
<p>Tools are how the AI reads and changes your page. Each one belongs to an ability, and only runs if the person allowed that ability.</p>
<div className="code">
<span className="k">{"import"}</span>{" { tool, ToolRefused } "}<span className="k">{"from"}</span>{" "}<span className="s">{"'@pontra/web'"}</span>{"\n\n"}<span className="k">{"const"}</span>{" tools = [\n  tool({\n    name: "}<span className="s">{"'write_draft'"}</span>{", ability: "}<span className="s">{"'draft_reply'"}</span>{",\n    description: "}<span className="s">{"'Put a draft in the reply box. The agent sends it.'"}</span>{",\n    inputSchema: { type: "}<span className="s">{"'object'"}</span>{", properties: { body: { type: "}<span className="s">{"'string'"}</span>{" } }, required: ["}<span className="s">{"'body'"}</span>{"] },\n    run: ({ body }) => {\n      "}<span className="k">{"if"}</span>{" (!body.trim()) "}<span className="k">{"throw new"}</span>{" ToolRefused("}<span className="s">{"'body is empty'"}</span>{")\n      replyBox.value = body\n    },\n  }),\n]"}</div>
<h2 id="states">Connection states</h2>
<p>
<span className="ic">pontra.state</span>{" tells you what to show. Listen with "}<span className="ic">pontra.on('state', …)</span>.</p>
<table className="tbl">
<thead>
<tr>
<th>State</th>
<th>What to show</th></tr></thead>
<tbody>
<tr>
<td>
<span className="ic">not-installed</span></td>
<td>A link to download Pontra</td></tr>
<tr>
<td>
<span className="ic">not-connected</span></td>
<td>Your Connect button</td></tr>
<tr>
<td>
<span className="ic">awaiting-approval</span></td>
<td>The code, and "Approve in Pontra"</td></tr>
<tr>
<td>
<span className="ic">connected</span></td>
<td>Your AI buttons</td></tr>
<tr>
<td>
<span className="ic">running</span></td>
<td>Progress, and a Stop button</td></tr>
<tr>
<td>
<span className="ic">offline</span></td>
<td>"Open Pontra on your computer"</td></tr>
<tr>
<td>
<span className="ic">limit</span></td>
<td>"Your AI plan hit its limit"</td></tr></tbody></table>
<h2 id="localhost">Testing on localhost</h2>
<p>{"Pontra only connects to https websites. To test on "}<span className="ic">localhost</span>{", turn on "}<b>Developer mode</b>{" in Pontra's Settings. It turns itself off after 7 days."}</p></article></section>
    </>
  )
}
