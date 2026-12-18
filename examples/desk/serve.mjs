// Serves the demo at http://localhost:5173 (no build step). The page imports
// @pontra/web from packages/web/dist, so run `pnpm build` first.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.map': 'application/json' }
const port = Number(process.env.PORT ?? 5173)

createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (path === '/') path = '/examples/desk/index.html'
  const file = normalize(join(root, path))
  if (!file.startsWith(root) || !/^\/(examples\/desk|packages\/web\/dist|brand)\//.test(path)) {
    res.writeHead(404).end('Not found')
    return
  }
  try {
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body)
  } catch {
    res.writeHead(404).end('Not found')
  }
}).listen(port, 'localhost', () => console.log(`Fabrikam Desk demo: http://localhost:${port}`))
