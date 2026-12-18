import { promises as dns } from 'node:dns'
import { request } from 'node:https'
import { isIP } from 'node:net'

/**
 * Proving a website is yours: a DNS TXT record on the domain, or a file at
 * https://<domain>/.well-known/pontra-verify.txt, holding the appeal's value.
 * Answers how it was found, or null.
 */
export type Checker = (domain: string, value: string) => Promise<'dns' | 'file' | null>

let checker: Checker = realChecker

/** For tests. */
export function setChecker(next: Checker | null) {
  checker = next ?? realChecker
}

export const checkOwnership: Checker = (domain, value) => checker(domain, value)

async function realChecker(domain: string, value: string) {
  if (await dnsHas(domain, value)) return 'dns' as const
  if (await fileHas(domain, value)) return 'file' as const
  return null
}

async function dnsHas(domain: string, value: string) {
  try {
    const records = await dns.resolveTxt(domain)
    return records.some((chunks) => chunks.join('').trim() === value)
  } catch {
    return false
  }
}

/**
 * Fetches the file over https, only from a public address (checked before
 * connecting, and the connection is pinned to it), without following
 * redirects and reading at most 4 KB.
 */
async function fileHas(domain: string, value: string): Promise<boolean> {
  let addresses: { address: string; family: number }[]
  try {
    addresses = await dns.lookup(domain, { all: true })
  } catch {
    return false
  }
  if (!addresses.length || addresses.some((a) => !isPublic(a.address))) return false
  const { address, family } = addresses[0]
  return new Promise((resolve) => {
    const req = request(
      {
        host: domain,
        servername: domain,
        path: '/.well-known/pontra-verify.txt',
        timeout: 10_000,
        headers: { 'User-Agent': 'pontra-verify/1' },
        lookup: (_host, _opts, cb) => (cb as (e: null, a: string, f: number) => void)(null, address, family),
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume()
          return resolve(false)
        }
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          body += chunk
          if (body.length > 4096) {
            req.destroy()
            resolve(false)
          }
        })
        res.on('end', () => resolve(body.split(/\r?\n/).some((line) => line.trim() === value)))
      },
    )
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(false))
    req.end()
  })
}

export function isPublic(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number)
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b < 128) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51) || (a === 203 && b === 0)
    )
  }
  if (isIP(ip) === 6) {
    const lower = ip.toLowerCase()
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
    if (mapped) return isPublic(mapped[1])
    return !(lower === '::1' || lower === '::' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith('ff') || lower.startsWith('2001:db8'))
  }
  return false
}
