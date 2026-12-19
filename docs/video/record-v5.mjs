// v5 (19 Dec 2026): records the product takes on the PRODUCTION app (judge site changeproof-judge-1219, space TRY).
//   SITE, KEY (release space, default TRY), CREATE_KEY (empty space for Create sample release, default TRYR), SUFFIX.
// Based on record-v2.mjs. Records one live take of the ChangeProof demo into capture/<take>/
// (frames.json + frames/*.jpg + markers.json), for lib/build.py.
//
//   node record-v5.mjs <take>        takes: cps-hook cps-release cps-issue cps-c8 cps-seal cps-export cps-create
//   node record-v5.mjs <take> --dry  run the clicks without recording
//
// One TAB in the debugging Chrome (127.0.0.1:9333), never a new window, never Page.bringToFront; the tab is closed at
// the end. Layout viewport 1600x900 CSS at device scale 1.5 (frames 2400x1350): full-frame scenes are downscaled to
// the 1600x900 box, `crop` scenes stay sharp. Fake cursor + real CDP mouse events (lib/recorder.mjs User).
// Selectors work by visible text or aria-label (UI Kit renders natively into the Jira DOM, no iframes).
// Only two takes change demo data: cps-seal adds a seal of Sample 2.4 in KEY, cps-create adds the sample release to
// the empty CREATE_KEY space. The others only read.
import { connect, closeTab, sleep, setViewport, openTab } from './lib/cdp.mjs'
import { Recorder, User } from './lib/recorder.mjs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SITE = process.env.SITE ?? 'https://changeproof-judge-1219.atlassian.net'
const KEY = process.env.KEY ?? 'TRY'
const CREATE_KEY = process.env.CREATE_KEY ?? 'TRYR'
const PROD_ENV = 'db91ad2f-b862-4278-a589-998e89ea36ee'
const REL = `${SITE}/jira/software/projects/PAY/apps/0129547d-7acb-4db5-8631-c1e5bd5b794d/5ad1806f-1186-4694-8699-114887d4a553`
const RISK_URL = `${SITE}/wiki/spaces/PAYRISK/pages/4096001/Risk+assessment+Retry+merchant+webhooks+with+exponential+backoff`
const RISK_TEXT = 'Risk assessment: Retry merchant webhooks with exponential backoff'
const VIEW = { width: 1600, height: 900, scale: +(process.env.SCALE ?? 1) }
const [take, flag] = process.argv.slice(2)
const DRY = flag === '--dry'

// __find: the deepest visible element whose aria-label or text matches (searches open shadow roots too).
// Also hides the onboarding "Quickstart" pill in the bottom-right corner (cosmetic, this tab only).
const PAGE_JS = `
window.__find = (text, { exact = true, within = null, nth = 0, tag = null } = {}) => {
  const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim()
  const ok = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' }
  const hits = []
  const walk = (root) => {
    for (const e of root.querySelectorAll(tag || '*')) {
      if (e.shadowRoot) walk(e.shadowRoot)
      const vals = [norm(e.getAttribute('aria-label')), norm(e.getAttribute('placeholder')), norm(e.innerText)]
      if (vals.some((t) => t && (exact ? t === text : t.includes(text))) && ok(e)) hits.push(e)
    }
  }
  walk(within ? (typeof within === 'string' ? __find(within, { exact: false }) : within) : document)
  const leaves = hits.filter((e) => !hits.some((o) => o !== e && e.contains(o)))
  return leaves[nth] || null
}
if (!document.getElementById('__demo_style')) {
  const st = document.createElement('style'); st.id = '__demo_style'
  st.textContent = '[data-testid="layout-controller.ui.bottom-right-corner.container.styled-container"] { display: none !important; }'
  document.head.append(st)
}
for (const e of document.querySelectorAll('strong')) if (/Email notifications are off/.test(e.textContent)) { let q = e; for (let i = 0; i < 4; i++) q = q.parentElement; q.style.display = 'none' }
if (!window.__flagObs) { window.__flagObs = new MutationObserver(() => { for (const e of document.querySelectorAll('strong')) if (/Email notifications are off/.test(e.textContent)) { let q = e; for (let i = 0; i < 4; i++) q = q.parentElement; if (q.style.display !== 'none') q.style.display = 'none' } }); window.__flagObs.observe(document.body, { childList: true, subtree: true }) }
true`

async function waitFor(p, js, ms = 30000, what = js) {
  for (let t = 0; t < ms; t += 250) {
    try { if (await p.evaluate(`return !!(${js})`)) return } catch {}
    await sleep(250)
  }
  throw new Error('timeout waiting for ' + what)
}
const T = (text, opts = {}) => `__find(${JSON.stringify(text)}, ${JSON.stringify(opts)})`
const has = (text) => `document.body.innerText.includes(${JSON.stringify(text)})`

async function go(p, url, readyJs) {
  await p.send('Page.navigate', { url })
  await sleep(1500)
  await waitFor(p, 'document.readyState === "complete"')
  await p.evaluate(PAGE_JS)
  if (readyJs) await waitFor(p, readyJs, 60000)
  await p.evaluate(PAGE_JS)
  await sleep(600)
}
async function key(p, k, code = k, vk = 13) {
  await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk })
  await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk })
}
// The issue view's "Audit evidence" section is collapsible; open it (off camera) when its buttons are not shown.
async function openAuditPanel(p, u) {
  await waitFor(p, T('Audit evidence', { exact: false }), 30000)
  if (!(await p.evaluate(`return !!${T('Show all 7 controls')} || !!${T('Show fewer controls', { exact: false })}`))) {
    await p.evaluate(`[...document.querySelectorAll('[role=button][aria-expanded=false]')].find(e => e.innerText.includes('Audit evidence'))?.click(); return 1`)
    await waitFor(p, T('Show all 7 controls'), 30000)
    await p.evaluate(`${T('Audit evidence', { exact: false })}.scrollIntoView({ block: 'start' }); return 1`); await sleep(600)
  }
}
const releaseReady = `${has('Segregation-of-duties violations')} && ${has('Work items in 2.4')}`
const CPS_REL = `${SITE}/jira/software/projects/${KEY}/apps/0129547d-7acb-4db5-8631-c1e5bd5b794d/${PROD_ENV}`
const cpsReady = `${has('Segregation-of-duties violations')} && ${has('Work items in Sample 2.4')}`
// The version select defaults to the newest version: switch to "Sample 2.4" (the first sample) when another one shows.
async function cpsPick(p) {
  if (await p.evaluate(`return ${has('Work items in Sample 2.4 (12')}`)) return
  await p.evaluate(`const e = ${T('Sample 2.4 ·', { exact: false })}; e.click(); return 1`); await sleep(800)
  await p.evaluate(`const o = [...document.querySelectorAll('[role=option]')].find(o => o.innerText.trim().startsWith('Sample 2.4 ·')); o.click(); return 1`)
  await waitFor(p, has('Work items in Sample 2.4 (12'), 60000); await p.evaluate(PAGE_JS); await sleep(800)
}

// Rovo answers stream in: wait until the panel text stops changing for `quiet` ms.
async function waitStable(p, js, quiet = 3500, ms = 150000) {
  let last = '', since = Date.now()
  for (let t = 0; t < ms; t += 500) {
    const cur = await p.evaluate(`return String(${js})`).catch(() => '')
    if (cur !== last) { last = cur; since = Date.now() } else if (Date.now() - since > quiet && cur.length > 40) return
    await sleep(500)
  }
}

// ------------------------------------------------------------------ takes
const TAKES = {
  // Hook still: top of the release page (verdicts red and green, 3 of 12).
  async 'cps-hook'(p, u, rec) {
    await go(p, CPS_REL, cpsReady)
    await cpsPick(p)
    await rec.start(); await rec.mark('page'); await sleep(2500)
    await u.moveToEl(T('Not audit-ready', { exact: true, nth: 0 }), 1200); await rec.mark('red'); await sleep(2000)
    await u.moveToEl(T('3 of 12 changes', { exact: false }), 1200); await rec.mark('tile'); await sleep(3000)
  },
  async 'cps-release'(p, u, rec) {
    await go(p, CPS_REL, cpsReady)
    await cpsPick(p)
    await rec.start(); await rec.mark('page'); await sleep(2000)
    await u.moveToEl(T('3 of 12 changes', { exact: false }), 900); await rec.mark('tiles'); await sleep(1800)
    await u.moveToEl(T('Segregation-of-duties violations'), 700); await sleep(1200)
    await u.moveToEl(T('Edited after approval'), 700); await sleep(1200)
    await p.evaluate(`const e = ${T('Work items in Sample 2.4', { exact: false })}; e.scrollIntoView({ behavior: 'smooth', block: 'start' }); return 1`)
    await rec.mark('table'); await sleep(1500)
    await u.moveToEl(T('Not audit-ready', { exact: true, nth: 0 }), 900); await sleep(2500)
    await u.moveToEl(T('Audit-ready', { exact: true, nth: 1 }), 900); await sleep(1500)
    await p.evaluate(`const e = ${T('Gaps to close before the audit', { exact: false })}; e.scrollIntoView({ behavior: 'smooth', block: 'start' }); return 1`)
    await rec.mark('gaps'); await sleep(1500)
    await u.moveToEl(T('Self-approval', { exact: false, nth: 0 }), 1000); await sleep(4000)
  },
  // TRY-1: self-approval (C2 fails); compact verdict, then all controls with the evidence.
  async 'cps-issue'(p, u, rec) {
    await go(p, `${SITE}/browse/${process.env.ISSUE ?? KEY + '-1'}`, has('Audit evidence'))
    await openAuditPanel(p, u)
    await p.evaluate(`${T('Audit evidence', { exact: false })}.scrollIntoView({ block: 'start' }); return 1`); await sleep(600)
    await rec.start(); await rec.mark('loaded'); await sleep(2500)
    await u.moveToEl(T('C2 Independent approver', { exact: false }), 1000); await rec.mark('badge'); await sleep(2500)
    await u.clickEl(T('Show all 7 controls')); await sleep(800)
    await p.evaluate(`[...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Show all 7 controls')?.click(); return 1`)
    await waitFor(p, T('Self-approval', { exact: false }), 20000); await rec.mark('expanded'); await sleep(2000)
    await u.moveToEl(T('Self-approval', { exact: false }), 900); await rec.mark('evidence'); await sleep(4500)
  },
  // TRY-1: the Teamwork Graph section; C8 fails (PR merged by its author, no other review), supplementary.
  async 'cps-c8'(p, u, rec) {
    await go(p, `${SITE}/browse/${process.env.ISSUE ?? KEY + '-1'}`, has('Audit evidence'))
    await openAuditPanel(p, u)
    await p.evaluate(`[...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Show all 7 controls')?.click(); return 1`)
    await waitFor(p, T('C8 Code reviewed by someone else', { exact: false }), 60000)
    await p.evaluate(`${T('C7 Emergency change follow-up', { exact: false })}.scrollIntoView({ block: 'start' }); return 1`); await sleep(800)
    await rec.start(); await rec.mark('page'); await sleep(1500)
    await u.moveToEl(T('Code and deployments (Teamwork Graph)', { exact: false }), 900); await rec.mark('section'); await sleep(1800)
    await u.moveToEl(T('C8 Code reviewed by someone else', { exact: false }), 900); await rec.mark('c8'); await sleep(2200)
    await u.moveToEl(T('no approval from someone other than its author (', { exact: false }), 900); await rec.mark('evidence'); await sleep(2500)
    await u.moveToEl(T('MERGED', { exact: false }), 900); await rec.mark('pr'); await sleep(2500)
    await u.moveToEl(T('Supplementary (not in the audit-ready verdict)', { exact: false }), 900); await rec.mark('supp'); await sleep(2500)
    await p.evaluate(`${T('Audit evidence', { exact: false })}.scrollIntoView({ behavior: 'smooth', block: 'start' }); return 1`); await sleep(900)
    await u.moveToEl(T('1 control fails', { exact: false }), 900); await rec.mark('verdict'); await sleep(3000)
  },
  // Seal Sample 2.4 and show the new seal with its SHA-256.
  async 'cps-seal'(p, u, rec) {
    await go(p, CPS_REL, cpsReady)
    await cpsPick(p)
    await rec.start(); await rec.mark('page'); await sleep(1800)
    const before = await p.evaluate(`return document.body.innerText.match(/Baseline seal\\s+[^\\n]+/g)?.join('|') ?? ''`)
    await u.clickEl(T('Seal evidence pack', { tag: 'button' })); await rec.mark('seal-click'); await sleep(2500)
    if ((await p.evaluate(`return document.body.innerText.match(/Baseline seal\\s+[^\\n]+/g)?.join('|') ?? ''`)) === before)
      await p.evaluate(`[...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Seal evidence pack')?.click(); return 1`)
    const confirm = await p.evaluate(`return !!document.querySelector('[role=dialog]')`)
    if (confirm) { await u.clickEl(`[...document.querySelectorAll('[role=dialog] button')].reverse().find(b => /seal|confirm/i.test(b.innerText))`); await rec.mark('confirm') }
    await waitFor(p, `(document.body.innerText.match(/Baseline seal\\s+[^\\n]+/g)?.join('|') ?? '') !== ${JSON.stringify(before)}`, 60000)
    await rec.mark('sealed'); await sleep(2500)
    await u.moveToEl(T('Baseline seal', { exact: false }), 900); await sleep(1500)
    if (await p.evaluate(`return !!${T('SHA-256', { exact: true })}`)) { await u.moveToEl(T('SHA-256', { exact: true }), 800) }
    await rec.mark('sha'); await sleep(3500)
  },
  async 'cps-export'(p, u, rec) {
    await go(p, CPS_REL, cpsReady)
    await cpsPick(p)
    await p.evaluate(`${T('Export this seal', { tag: 'button' })}.scrollIntoView({ block: 'center' }); return 1`); await sleep(600)
    await rec.start(); await rec.mark('page'); await sleep(1500)
    await u.moveToEl(T('Export this seal', { tag: 'button' }), 700)
    await p.evaluate(`[...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Export this seal')?.click(); return 1`); await rec.mark('export')
    await waitFor(p, has('Export sealed evidence pack'), 30000); await sleep(3500)
    await u.moveToEl(T('JSON (fingerprinted)'), 700)
    await p.evaluate(`${T('JSON (fingerprinted)')}.click(); return 1`); await rec.mark('json'); await sleep(4500)
  },
  // Space settings -> Apps -> ChangeProof -> Create sample release, in an empty space (CREATE_KEY).
  async 'cps-create'(p, u, rec) {
    await go(p, `${SITE}/jira/software/c/projects/${CREATE_KEY}/settings/details`, has('Space settings'))
    await rec.start(); await rec.mark('page'); await sleep(1500)
    const dom = async (sel, ms = 900) => { await u.moveToEl(sel, ms); await p.evaluate(`${sel}.click(); return 1`) }
    await dom(`[...document.querySelectorAll('a,button')].find(e => e.innerText.trim() === 'Apps')`, 900); await sleep(1200)
    await dom(`[...document.querySelectorAll('a')].find(a => a.innerText.trim().startsWith('ChangeProof') && a.href.includes('/settings/apps/'))`, 900)
    await rec.mark('nav')
    await waitFor(p, T('Create sample release', { tag: 'button' }), 60000); await p.evaluate(PAGE_JS); await rec.mark('settings'); await sleep(1500)
    await p.evaluate(`const e = ${T('Sample release', { exact: true })}; e.scrollIntoView({ behavior: 'smooth', block: 'start' }); return 1`)
    await sleep(1500)
    await u.moveToEl(T('Create sample release adds a version', { exact: false }), 1000); await sleep(2000)
    if (DRY) return
    await dom(T('Create sample release', { tag: 'button' })); await rec.mark('click')
    await sleep(5000); await rec.mark('progress')
    await waitFor(p, `/is ready: |were created completely|could not/.test(document.body.innerText)`, 300000, 'sample result')
    await rec.mark('done'); await sleep(1000)
    const msg = await p.evaluate(`return (document.body.innerText.match(/[^\\n]*(is ready: |were created completely|could not)[^\\n]*/) ?? [''])[0].slice(0, 400)`)
    console.log('  result:', msg)
    await u.moveToEl(T('is ready:', { exact: false }), 900); await sleep(4500)
    if (process.env.SHOT) {  // still for the gallery: 1920 wide, after the recording ends
      await rec.stop(); rec.stop = async () => {}
      await u.hideCursor(); await setViewport(p, 1920, 1200, 1); await sleep(2500)
      await p.evaluate(`const e = ${T('is ready:', { exact: false })}; e.scrollIntoView({ block: 'center' }); return 1`); await sleep(1200)
      const shot = await p.send('Page.captureScreenshot', { format: 'png' })
      ;(await import('node:fs')).writeFileSync(process.env.SHOT, Buffer.from(shot.data, 'base64')); console.log('  shot', process.env.SHOT)
    }
  },
}

// ------------------------------------------------------------------ main
if (!TAKES[take]) { console.error('takes: ' + Object.keys(TAKES).join(' ')); process.exit(2) }
const tab = await openTab('about:blank')  // background tab in the existing window (cdp.mjs open)
const p = { tab, ...(await connect(tab.webSocketDebuggerUrl)) }
await p.send('Page.enable'); await p.send('Runtime.enable')
await setViewport(p, VIEW.width, VIEW.height, VIEW.scale)
const rec = DRY ? { start: async () => {}, mark: async (n) => console.log('  mark', n), stop: async () => {} }
  : new Recorder(p, join(HERE, 'capture', take + (process.env.SUFFIX ?? '')), { width: VIEW.width * VIEW.scale, height: VIEW.height * VIEW.scale, quality: 88 })
const u = new User(p)
try {
  await TAKES[take](p, u, rec)
  await rec.stop()
  console.log('OK', take)
} catch (e) {
  console.error('FAILED', take, e.message)
  const shot = await p.send('Page.captureScreenshot', { format: 'png' }).catch(() => null)
  if (shot) (await import('node:fs')).writeFileSync(join(HERE, 'capture', `${take}-failed.png`), Buffer.from(shot.data, 'base64'))
  if (!DRY) await rec.stop().catch(() => {})
  process.exitCode = 1
} finally {
  p.close(); await closeTab(tab.id)
}
process.exit(process.exitCode ?? 0)
