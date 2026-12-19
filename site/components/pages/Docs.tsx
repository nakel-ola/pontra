import type { ReactNode } from 'react'

import { REVIEW_DAYS } from '@/lib/site'

const KEYWORDS = new Set(['import', 'from', 'const', 'await', 'async', 'for', 'of', 'if', 'throw', 'new', 'return', 'true', 'false', 'function'])

/** A code block with light highlighting: comments, strings and keywords. */
function Code({ children }: { children: string }) {
  const out: ReactNode[] = []
  const token = /(\/\/[^\n]*|#[^\n]*|'[^'\n]*'|"[^"\n]*"|\b[a-z]+\b)/g
  let last = 0
  for (const m of children.matchAll(token)) {
    const [text] = m
    const at = m.index ?? 0
    if (/^[a-z]+$/.test(text) && !KEYWORDS.has(text)) continue
    if (at > last) out.push(children.slice(last, at))
    const kind = text.startsWith('//') || text.startsWith('#') ? 'c' : text.startsWith("'") || text.startsWith('"') ? 's' : 'k'
    out.push(
      <span key={at} className={kind}>
        {text}
      </span>,
    )
    last = at + text.length
  }
  out.push(children.slice(last))
  return <div className="code">{out}</div>
}

const ic = (text: string) => <span className="ic">{text}</span>

const NAV: { group: string; links: [string, string][] }[] = [
  {
    group: 'GET STARTED',
    links: [
      ['quick', 'Quick start'],
      ['abilities', 'Abilities'],
      ['connect', 'Connecting'],
      ['tasks', 'Running a task'],
      ['tools', 'Tools'],
    ],
  },
  {
    group: 'GUIDES',
    links: [
      ['states', 'Connection states'],
      ['react', 'React'],
      ['models', 'Choosing a model'],
      ['localhost', 'Testing on localhost'],
      ['errors', 'Errors'],
    ],
  },
  {
    group: 'TRUST AND SAFETY',
    links: [
      ['control', 'What people control'],
      ['own', 'Tasks your website starts'],
      ['limits', 'Limits'],
      ['blocklist', 'Block list and appeals'],
    ],
  },
]

const STATES: [string, string][] = [
  ['not-installed', 'A link to pontra.dev/download'],
  ['not-connected', 'Your Connect button'],
  ['browser-blocked', 'The browser blocked access to Pontra. Ask the person to allow it in the site settings.'],
  ['pairing', 'A spinner while the code is made'],
  ['awaiting-approval', 'The six-digit code, and "Approve in Pontra"'],
  ['connected', 'Your AI buttons'],
  ['running', 'Progress, and a Stop button'],
  ['offline', '"Open Pontra on your computer"'],
  ['limit', '"Your AI plan hit its limit", with the reset time'],
  ['revoked', 'The connection ended. Check reason (see below).'],
]

const ERRORS: [string, string][] = [
  ['not_installed', 'Pontra isn’t on this computer. Link to the download page.'],
  ['offline', 'Pontra is installed but not running.'],
  ['browser_blocked', 'The browser blocked access to Pontra on this computer.'],
  ['insecure_origin', 'The page isn’t on https. See Testing on localhost.'],
  ['incompatible', 'This Pontra is too old for the package. error.updateUrl links to the update.'],
  ['not_connected', 'Call connect() first.'],
  ['pairing_expired', 'The code ran out (after 5 minutes). Start again.'],
  ['pairing_rejected', 'The person said no.'],
  ['busy', 'A task is already running for this website. One at a time.'],
  ['not_allowed', 'The ability is off, the person didn’t allow the task, or the website may not start tasks on its own.'],
  ['budget_reached', 'The hourly budget for tasks your website starts is used up. error.resetsAt says when it frees up.'],
  ['limit', 'The person’s AI plan hit its limit. error.resetsAt says when, and error.ownAiAllowed says whether they let you fall back to your own AI.'],
  ['ai_unavailable', 'No Claude or Codex account is set up in Pontra.'],
  ['tool_refused', 'Your tools kept refusing the AI’s input, so the task stopped.'],
  ['stopped', 'task.stop() was called, or the person stopped it in Pontra.'],
  ['revoked', 'The person disconnected your website, or its trust ran out. Check error.reason.'],
  ['blocked', 'Your website is on the public block list.'],
  ['invalid', 'Something in the request was wrong, such as a bad tool name or context over 256 KB.'],
  ['failed', 'Anything else. The message is for your logs.'],
]

export function DocsDesign() {
  return (
    <section className="wrap" style={{ paddingTop: 56, paddingBottom: 96, display: 'flex', flexWrap: 'wrap', gap: 56, alignItems: 'flex-start' }}>
      <div style={{ flex: '0 1 220px' }}>
        <nav className="side" aria-label="Docs" style={{ position: 'sticky', top: 24, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {NAV.map(({ group, links }, i) => (
            <div key={group} style={{ display: 'contents' }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: '#7f8a87', padding: `${i ? 18 : 0}px 12px 6px`, letterSpacing: '.02em' }}>{group}</span>
              {links.map(([id, label]) => (
                <a key={id} href={`#${id}`}>
                  {label}
                </a>
              ))}
            </div>
          ))}
        </nav>
      </div>

      <article className="doc" style={{ flex: '1 1 480px', maxWidth: 760, minWidth: 0 }}>
        <span className="eyebrow">Developer docs</span>
        <h1 id="quick" style={{ margin: '12px 0 14px', fontSize: 44, lineHeight: 1.08, fontWeight: 800, letterSpacing: '-.035em' }}>
          Quick start
        </h1>
        <p style={{ fontSize: 18 }}>
          Let people use their own Claude or ChatGPT plan on your website. You say what your website can do. Pontra asks the person, then runs the AI on their computer
          through their own Claude Code or Codex. You pay nothing for their tokens.
        </p>
        <p>The package is headless: it reports the connection state and streams results, and your website draws every screen.</p>
        <Code>{'# any website\nnpm install @pontra/web\n# or, for React\nnpm install @pontra/web @pontra/react'}</Code>

        <h2 id="abilities">1. Say what your website can do</h2>
        <p>
          Abilities are the things the AI may do on your website, in plain words. The person sees them when they connect. Optional ones start off, and the person can turn
          any of them on or off later in Pontra.
        </p>
        <Code>
          {`import { createPontra } from '@pontra/web'

const pontra = createPontra({
  app: { name: 'Help desk' },
  abilities: [
    { id: 'read_ticket', label: 'Read the ticket you have open' },
    { id: 'draft_reply', label: 'Write drafts in the reply box' },
    { id: 'apply_credit', label: 'Add store credit to an order', optional: true },
  ],
})`}
        </Code>
        <p>
          Pontra shows your domain from the browser, so a website can’t pretend to be another. {ic('pontra.allowed')} lists the abilities the person has on right now.
        </p>

        <h2 id="connect">2. Connect</h2>
        <p>
          Call {ic('connect()')} when the person clicks your Connect button. Show the code it returns. Pontra shows the same code, and the person approves there and picks
          how long to trust your website.
        </p>
        <Code>
          {`const pairing = await pontra.connect()
showCode(pairing.code)     // e.g. "195 633"
await pairing.done         // resolves when they approve`}
        </Code>
        <p>
          {ic('pontra.detect()')} only contacts Pontra after a click, or if this browser has paired before, so visitors who don’t use Pontra never see a browser prompt.{' '}
          {ic('pontra.disconnect()')} forgets your website on both sides.
        </p>

        <h2 id="tasks">3. Run a task</h2>
        <p>A task is a prompt, optional context (up to 256 KB) and the tools it may use. Events stream in as the AI works.</p>
        <Code>
          {`const task = pontra.run({
  prompt: 'Write a short, kind reply to this ticket',
  context: ticket,
  tools,
})

for await (const event of task) {
  if (event.type === 'text') showText(event.delta)
  if (event.type === 'step') showStep(event.tool, event.status)
  if (event.type === 'usage') showTokens(event.tokens)
}
const { text, tokens, model, account } = await task.result    // task.stop() cancels it`}
        </Code>
        <p>
          Start tasks from a click. When the website isn’t allowed to run tasks on its own, Pontra shows the person your prompt and asks them to allow it before the AI
          starts. See <a href="#own">Tasks your website starts</a>.
        </p>

        <h2 id="tools">4. Give the AI tools</h2>
        <p>
          Tools are how the AI reads and changes your page. Each one belongs to an ability. A tool whose ability is off is never shown to the AI. Use {ic('inputSchema')}{' '}
          (JSON Schema), or {ic('input')} with any Standard Schema library such as zod or valibot.
        </p>
        <Code>
          {`import { tool, ToolRefused } from '@pontra/web'

const tools = [
  tool({
    name: 'read_ticket', ability: 'read_ticket', readOnly: true,
    description: 'The ticket the agent has open.',
    run: () => currentTicket(),
  }),
  tool({
    name: 'write_draft', ability: 'draft_reply',
    description: 'Put a draft in the reply box. The agent sends it.',
    inputSchema: { type: 'object', properties: { body: { type: 'string' } }, required: ['body'] },
    run: ({ body }) => {
      if (!body.trim()) throw new ToolRefused('body is empty')
      replyBox.value = body
      return 'Draft is in the reply box.'
    },
  }),
]`}
        </Code>
        <ul>
          <li>
            Throw {ic('ToolRefused')} to turn down the AI’s input. The AI sees your message and can try again. When one tool is refused 3 times in a task, the task stops.
          </li>
          <li>
            Mark tools that only read with {ic('readOnly: true')}. When the person turned on “Ask me before it does anything”, Pontra asks them before every other tool
            runs.
          </li>
          <li>A tool has 2 minutes to finish, and can return up to 512 KB.</li>
        </ul>

        <h2 id="states">Connection states</h2>
        <p>
          {ic('pontra.state')} tells you what to show. Listen with {ic("pontra.on('state', …)")}.
        </p>
        <table className="tbl">
          <thead>
            <tr>
              <th>State</th>
              <th>What to show</th>
            </tr>
          </thead>
          <tbody>
            {STATES.map(([state, show]) => (
              <tr key={state}>
                <td>{ic(state)}</td>
                <td>{show}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          {ic('pontra.reason')} explains {ic('revoked')}: {ic('disconnected')} (the person removed your website), {ic('expired')} (its trust ran out),{' '}
          {ic('paused')} (the person paused it) or {ic('blocked')} (it’s on the block list). After {ic('expired')}, call {ic('pontra.reconnect()')}: the person approves
          once in Pontra, with no new code.
        </p>

        <h2 id="react">React</h2>
        <p>Create one client outside your components, then use the hooks.</p>
        <Code>
          {`import { createPontra } from '@pontra/web'
import { usePontraState, useModels, useTask } from '@pontra/react'

const pontra = createPontra({ app: { name: 'Help desk' }, abilities })

function Assistant() {
  const { state } = usePontraState(pontra)
  const { run, stop, running, text, steps, error } = useTask(pontra)

  if (state === 'not-installed') return <a href="https://pontra.dev/download">Get Pontra</a>
  if (state === 'not-connected') return <button onClick={() => pontra.connect()}>Connect Pontra</button>
  return (
    <>
      <button disabled={running} onClick={() => run({ prompt: 'Draft a reply', tools })}>Draft a reply</button>
      {running && <button onClick={stop}>Stop</button>}
      <p>{text}</p>
    </>
  )
}`}
        </Code>
        <ul>
          <li>{ic('usePontraState(pontra)')} gives {ic('{ state, reason }')}, kept in sync.</li>
          <li>{ic('useModels(pontra)')} gives {ic('{ models, select }')}, loaded once connected.</li>
          <li>{ic('useTask(pontra)')} gives {ic('{ run, stop, running, text, steps, tokens, result, error }')}.</li>
        </ul>

        <h2 id="models">Choosing a model</h2>
        <p>
          People can add several Claude and Codex accounts to Pontra. {ic('pontra.models()')} lists the account and model choices, and {ic('pontra.selectModel()')} picks
          the one your website uses. The person can also change it in Pontra; listen with {ic("pontra.on('models', …)")}. If an account hits its plan limit mid-task,
          Pontra moves to another of the person’s accounts when there is one, and sends an {ic('account')} event.
        </p>

        <h2 id="localhost">Testing on localhost</h2>
        <p>
          Pontra only connects to https websites on a domain name. To test on {ic('localhost')} or {ic('127.0.0.1')}, turn on <b>Developer mode</b> in Pontra’s
          Settings. It turns itself off after 7 days.
        </p>

        <h2 id="errors">Errors</h2>
        <p>
          Every failure is a {ic('PontraError')} with a stable {ic('code')}. The message is for your logs, not for people, so show your own words for each code.
        </p>
        <table className="tbl">
          <thead>
            <tr>
              <th>Code</th>
              <th>What happened</th>
            </tr>
          </thead>
          <tbody>
            {ERRORS.map(([code, meaning]) => (
              <tr key={code}>
                <td>{ic(code)}</td>
                <td>{meaning}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2 id="control">What people control</h2>
        <p>Pontra is built so the person stays in charge of what your website can do with their AI.</p>
        <ul>
          <li>
            <b>Trust.</b> When they approve your website, they choose <b>Always</b>, <b>30 days</b> or <b>Today</b> (until midnight). {ic('pontra.trust.until')} tells you
            when it ends; {ic('null')} means Always.
          </li>
          <li>
            <b>Abilities.</b> They can turn any ability off, and changes apply straight away, even to a task that’s already running.
          </li>
          <li>
            <b>Ask me before.</b> They can make Pontra ask before every tool that isn’t {ic('readOnly')}. Approve and Allow wait a moment before they can be clicked, so a
            sudden request can’t catch a stray click.
          </li>
          <li>
            <b>Pause and disconnect.</b> They can pause or remove your website at any time. Your page sees {ic('revoked')} with the reason.
          </li>
        </ul>

        <h2 id="own">Tasks your website starts</h2>
        <p>
          A task started within a click is treated as started by the person. Without “Run tasks on its own”, Pontra shows the person your prompt and asks them to allow
          it first, so a page can’t quietly start tasks in their name.
        </p>
        <p>
          If your website needs to start tasks without a click, such as sorting new tickets as they arrive, set {ic('runOnItsOwn: true')}. The person sees this when they
          connect and can say no. Tasks your website starts are then capped by an hourly budget the person sets (50,000 tokens to start with). Tokens used past the budget
          count against the next hours, and when it’s used up you get {ic('budget_reached')} with {ic('resetsAt')}.
        </p>
        <Code>{`const pontra = createPontra({ app: { name: 'Help desk' }, abilities, runOnItsOwn: true })`}</Code>

        <h2 id="limits">Limits</h2>
        <ul>
          <li>One task at a time per website. A second gets {ic('busy')}.</li>
          <li>Pairing codes last 5 minutes, and a person can have at most 3 waiting at once.</li>
          <li>A step waiting for the person’s answer is turned down after 5 minutes.</li>
          <li>Context up to 256 KB; tool results up to 512 KB; tools have 2 minutes each.</li>
          <li>Pause, block list and trust are checked on every message, not only when a task starts.</li>
        </ul>

        <h2 id="blocklist">Block list and appeals</h2>
        <p>
          Anyone can <a href="/report">report a website</a> that misuses Pontra. We review each report, and websites we block go on the public{' '}
          <a href="/blocked">block list</a> with the reason. Every Pontra app checks the signed list every few hours. A blocked website can’t connect, and its tasks
          stop with {ic('blocked')}.
        </p>
        <p>
          If your website is blocked and you’ve fixed the problem, or think the block is wrong, <a href="/appeal">appeal</a>. First prove the website is yours, with a
          DNS TXT record on the domain or a file at {ic('/.well-known/pontra-verify.txt')}. The list shows “Appeal under review” right away, we decide within{' '}
          {REVIEW_DAYS} days and email you the reason, and a lifted block reaches Pontra apps within a few hours.
        </p>
      </article>
    </section>
  )
}
