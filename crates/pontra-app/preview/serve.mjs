// node crates/pontra-app/preview/serve.mjs → http://localhost:5392/preview/index.html?view=popover
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('..', import.meta.url))
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' }
const port = Number(process.env.PORT ?? 5392)
createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const file = normalize(join(root, path))
  if (!file.startsWith(root) || !/^\/(ui|preview)\//.test(path)) return res.writeHead(404).end()
  try { res.writeHead(200, { 'content-type': types[extname(file)] ?? 'text/plain', 'cache-control': 'no-store' }).end(await readFile(file)) } catch { res.writeHead(404).end() }
}).listen(port, 'localhost', () => console.log(`Pontra UI preview: http://localhost:${port}/preview/index.html?view=popover`))
