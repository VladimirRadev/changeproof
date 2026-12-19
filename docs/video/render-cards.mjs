// Renders every title/explainer card, the footage frame background, its mask and the placeholder overlay
// to PNG in one TAB of the debugging Chrome (127.0.0.1:9333), through a tiny local HTTP server (fonts need http://).
// Run (from WSL):  node render-cards.mjs [name-filter]
// Output: cards/png/*.png.
import { createServer } from 'node:http'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, extname, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { newPage, navigate, setViewport, screenshot, closeTab, sleep } from './lib/cdp.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, 'cards', 'png')
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' }

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '')
  if (path.startsWith('..')) { res.writeHead(403); return res.end() }
  try {
    const body = await readFile(join(HERE, path))
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    res.end(body)
  } catch { res.writeHead(404); res.end() }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${server.address().port}`

const jobs = [
  { page: 'cards/title.html', out: 'title.png' },
  ...[0, 1, 2, 3].map((s) => ({ page: `cards/problem.html?step=${s}`, out: `problem-${s}.png` })),
  ...[1, 2].map((s) => ({ page: `cards/audience.html?step=${s}`, out: `audience-${s}.png` })),
  ...[0, 1, 2, 3].map((s) => ({ page: `cards/controls.html?step=${s}`, out: `controls-${s}.png` })),
  ...[1, 2, 3, 4].map((s) => ({ page: `cards/arch.html?step=${s}`, out: `arch-${s}.png` })),
  ...[1, 2].map((s) => ({ page: `cards/differs.html?step=${s}`, out: `differs-${s}.png` })),
  { page: 'cards/end.html', out: 'end.png' },
  { page: 'cards/thumb.html', out: 'thumb.png', w: 1280, h: 720 },
  // Devpost gallery images (3:2), one per entry of cards/gallery.json.
  ...JSON.parse(await readFile(join(HERE, 'cards', 'gallery.json'), 'utf8')).map((_, n) => ({ page: `cards/gallery.html?n=${n}`, out: `gallery-${n + 1}.png`, w: 1800, h: 1200 })),
  // v4 (19 Dec): DORA manager email, gate-style comparison, install-link end card, thumbnail on the CPS release page
  ...[0, 1, 2, 3].map((s) => ({ page: `cards/problem4.html?step=${s}`, out: `v4-problem-${s}.png` })),
  ...[1, 2].map((s) => ({ page: `cards/differs4.html?step=${s}`, out: `v4-differs-${s}.png` })),
  { page: 'cards/end4.html', out: 'v4-end.png' },
  { page: 'cards/thumb4.html', out: 'v4-thumb.png', w: 1280, h: 720 },
  // v5 (19 Dec): controls card with the supplementary C8 tile, thumbnail on the production release page
  ...[1, 2, 3, 4].map((s) => ({ page: `cards/controls5.html?step=${s}`, out: `v5-controls-${s}.png` })),
  { page: 'cards/thumb5.html', out: 'v5-thumb.png', w: 1280, h: 720 },
  { page: 'cards/frame.html?part=bg', out: 'frame.png' },
  { page: 'cards/frame.html?part=mask', out: 'frame-mask.png', w: 1600, h: 900 },
  { page: 'cards/frame.html?part=placeholder', out: 'placeholder.png', transparent: true },
]
const only = process.argv[2] // optional substring filter

await mkdir(OUT, { recursive: true })
const p = await newPage()
try {
  for (const j of jobs) {
    if (only && !j.out.includes(only)) continue
    const w = j.w ?? 1920, h = j.h ?? 1080
    await setViewport(p, w, h)
    await p.send('Emulation.setDefaultBackgroundColorOverride', j.transparent ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {})
    await navigate(p, `${BASE}/${j.page}`, 300)
    await p.evaluate('return window.__ready ? await window.__ready : await document.fonts.ready.then(() => true)')
    await sleep(250)
    await writeFile(join(OUT, j.out), await screenshot(p))
    console.log('rendered', j.out)
  }
} finally {
  p.close(); await closeTab(p.tab.id); server.close()
}
process.exit(0)
