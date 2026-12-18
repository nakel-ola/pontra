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
    const w = ipv6Words(ip)
    if (!w) return false
    const v4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`
    const zeros = (n: number) => w.slice(0, n).every((x) => x === 0)
    // Forms that carry an IPv4 address are judged by that address:
    // ::ffff:a.b.c.d (mapped), ::a.b.c.d (compatible, which takes in :: and ::1),
    // 64:ff9b::a.b.c.d (NAT64) and 2002:aabb:ccdd:: (6to4).
    if (zeros(5) && w[5] === 0xffff) return isPublic(v4(w[6], w[7]))
    if (zeros(6)) return isPublic(v4(w[6], w[7]))
    if (w[0] === 0x64 && w[1] === 0xff9b && w.slice(2, 6).every((x) => x === 0)) return isPublic(v4(w[6], w[7]))
    if (w[0] === 0x2002) return isPublic(v4(w[1], w[2]))
    // Everything else outside global unicast (2000::/3) is local, special or
    // unassigned, local-use NAT64 (64:ff9b:1::/48) included. Inside it, Teredo
    // (2001::/32) hides its IPv4 address and 2001:db8::/32 is for documentation.
    if ((w[0] & 0xe000) !== 0x2000) return false
    if (w[0] === 0x2001 && (w[1] === 0 || w[1] === 0xdb8)) return false
    return true
  }
  return false
}

/** The eight 16-bit words of an IPv6 address, or null. */
function ipv6Words(ip: string): number[] | null {
  let text = ip.toLowerCase().split('%')[0]
  const dotted = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/)
  if (dotted) {
    const [a, b, c, d] = dotted[2].split('.').map(Number)
    text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const part = (s: string) => (s === '' ? [] : s.split(':').map((h) => parseInt(h, 16)))
  const head = part(halves[0])
  const tail = halves.length === 2 ? part(halves[1]) : []
  const fill = 8 - head.length - tail.length
  if (halves.length === 1 ? fill !== 0 : fill < 1) return null
  const words = [...head, ...Array(halves.length === 2 ? fill : 0).fill(0), ...tail]
  return words.length === 8 && words.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffff) ? words : null
}
