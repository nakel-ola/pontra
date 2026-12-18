import postgres from 'postgres'

/** One connection pool per server instance. Times are milliseconds since 1970. */
type Sql = postgres.Sql<{ bigint: number }>

let client: Sql | null = null
let ready: Promise<void> | null = null

const SCHEMA = /* sql */ `
-- What people sent, from the app or the website. Never shown in public.
CREATE TABLE IF NOT EXISTS reports (
  id             text PRIMARY KEY,
  domain         text NOT NULL,
  reason         text NOT NULL,
  note           text NOT NULL DEFAULT '',
  last_task      jsonb,
  email          text,
  source         text NOT NULL,
  pontra_version text,
  sender         text NOT NULL,
  status         text NOT NULL DEFAULT 'open',
  created_at     bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_domain ON reports(domain);
CREATE INDEX IF NOT EXISTS reports_status ON reports(status);

-- Every website ever blocked. Public.
CREATE TABLE IF NOT EXISTS blocks (
  domain        text PRIMARY KEY,
  reason        text NOT NULL,
  summary       text NOT NULL,
  status        text NOT NULL,
  since         bigint NOT NULL,
  unblocked_at  bigint,
  unblock_note  text
);

-- Appeals from the people who run a blocked website.
CREATE TABLE IF NOT EXISTS appeals (
  id             text PRIMARY KEY,
  token_hash     text NOT NULL,
  domain         text NOT NULL,
  verify_value   text NOT NULL,
  verified_at    bigint,
  verify_method  text,
  message        text,
  email          text,
  status         text NOT NULL,
  decision       text,
  created_at     bigint NOT NULL,
  submitted_at   bigint,
  decided_at     bigint
);
CREATE INDEX IF NOT EXISTS appeals_domain ON appeals(domain);
CREATE UNIQUE INDEX IF NOT EXISTS appeals_one_in_review ON appeals(domain) WHERE status = 'review';

-- The public history: every block, unblock and appeal decision.
CREATE TABLE IF NOT EXISTS changes (
  id      bigserial PRIMARY KEY,
  domain  text NOT NULL,
  kind    text NOT NULL,
  detail  text NOT NULL DEFAULT '',
  at      bigint NOT NULL
);

-- The signed list the apps download.
CREATE TABLE IF NOT EXISTS list (
  id       int PRIMARY KEY CHECK (id = 1),
  version  bigint NOT NULL,
  body     text NOT NULL
);

-- Requests per address per hour, so one sender can't flood us.
CREATE TABLE IF NOT EXISTS limits (
  key           text PRIMARY KEY,
  window_start  bigint NOT NULL,
  count         int NOT NULL
);
`

export function sql(): Sql {
  if (!client) {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error('DATABASE_URL is not set')
    client = postgres(url, {
      max: process.env.VERCEL ? 1 : 5,
      prepare: false,
      onnotice: () => {},
      types: { bigint: { to: 20, from: [20], serialize: (n: number) => String(n), parse: (s: string) => Number(s) } },
    }) as unknown as Sql
  }
  return client
}

/** Creates the tables the first time this instance needs them. */
export async function db(): Promise<Sql> {
  const s = sql()
  ready ??= s.unsafe(SCHEMA).then(
    () => undefined,
    (error) => {
      ready = null
      throw error
    },
  )
  await ready
  return s
}

export async function closeDb() {
  await client?.end({ timeout: 1 })
  client = null
  ready = null
}

export function isUniqueViolation(error: unknown) {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505'
}
