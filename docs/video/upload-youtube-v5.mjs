// Copied from bittensor-2026-submission/video (12 Dec). Uploads the ChangeProof v5 demo to YouTube Studio on the channel "Vladimir Radev" (UCdhssvHz_a4jVREozTydRxw) in a
// BACKGROUND tab of the debugging Chrome. Aborts unless Studio shows that exact channel. Public, not made for kids.
//   node upload-youtube-v5.mjs <mp4> [thumbnail.jpg]
//   DRAFT="<draft title>" node upload-youtube-v5.mjs     finish an earlier upload that stayed a draft (no new upload)
import { readFile } from 'node:fs/promises'
import { newPage, closeTab, sleep } from './lib/cdp.mjs'

const CHANNEL = 'UCdhssvHz_a4jVREozTydRxw', NAME = 'Vladimir Radev'
const [file, thumb] = process.argv.slice(2)
const title = 'ChangeProof: which changes would fail the audit? Jira release evidence | Codegeist 2026'
// youtube-v5.txt holds a TITLE: block, then a DESCRIPTION: block that runs to the end of the file
const description = (await readFile(new URL('./youtube-v5.txt', import.meta.url), 'utf8')).split(/^DESCRIPTION:$/m)[1].trim()
const p = await newPage(`https://studio.youtube.com/channel/${CHANNEL}/videos/upload?${process.env.DRAFT ? '' : 'd=ud&'}authuser=1`)
const until = async (src, ms = 60000) => { for (let t = 0; t < ms; t += 500) { const v = await p.evaluate(src); if (v) return v; await sleep(500) } throw new Error('timeout: ' + src.slice(0, 120)) }
const click = (sel) => p.evaluate(`return (() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true })()`)
async function typeInto(sel, text) {
  await p.evaluate(`return (() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); document.execCommand('selectAll'); document.execCommand('delete'); return true })()`)
  await p.send('Input.insertText', { text })
}
try {
  await p.send('Emulation.setFocusEmulationEnabled', { enabled: true }) // a background tab has no focus: insertText would go nowhere
  await sleep(5000)
  const who = await p.evaluate(`return { cid: window.ytcfg?.get?.('CHANNEL_ID'), name: document.querySelector('#entity-name')?.innerText?.trim() }`)
  console.log('studio channel', JSON.stringify(who))
  if (who.cid !== CHANNEL || who.name !== NAME) throw new Error('wrong channel, aborting')
  if (process.env.DRAFT) {
    await until(`return [...document.querySelectorAll('ytcp-video-row')].some((r) => r.innerText.includes(${JSON.stringify(process.env.DRAFT)}))`)
    await p.evaluate(`return (() => { const row = [...document.querySelectorAll('ytcp-video-row')].find((r) => r.innerText.includes(${JSON.stringify(process.env.DRAFT)})); const b = [...row.querySelectorAll('ytcp-button, button, a')].find((x) => /^Edit draft$/i.test(x.innerText.trim())); b.click(); return true })()`)
  } else {
    await until(`return !!document.querySelector('input[name=Filedata]')`)
    const { root } = await p.send('DOM.getDocument', { depth: -1, pierce: true })
    const { nodeId } = await p.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[name=Filedata]' })
    await p.send('DOM.setFileInputFiles', { nodeId, files: [file] })
  }
  await until(`return !!document.querySelector('#title-textarea #textbox')`, 120000)
  await sleep(2500)
  await typeInto('#title-textarea #textbox', title)
  await typeInto('#description-textarea #textbox', description)
  await sleep(1000)
  const typed = await p.evaluate(`return { t: document.querySelector('#title-textarea #textbox').innerText.trim(), d: document.querySelector('#description-textarea #textbox').innerText.trim().length }`)
  console.log('typed', JSON.stringify(typed))
  if (typed.t !== title || typed.d < description.length * 0.9) throw new Error('title or description did not stick')
  if (thumb) { // custom thumbnails need a verified channel; without the input the default frame stays
    const { root: r2 } = await p.send('DOM.getDocument', { depth: -1, pierce: true })
    const q = await p.send('DOM.querySelector', { nodeId: r2.nodeId, selector: 'input#file-loader' })
    if (q?.nodeId) { await p.send('DOM.setFileInputFiles', { nodeId: q.nodeId, files: [thumb] }); await sleep(4000); console.log('thumbnail set') }
    else console.log('no thumbnail input: default frame stays')
  }
  await until(`return !!document.querySelector('tp-yt-paper-radio-button[name=VIDEO_MADE_FOR_KIDS_NOT_MFK]')`)
  await click('tp-yt-paper-radio-button[name=VIDEO_MADE_FOR_KIDS_NOT_MFK]')
  // The narration is a voice clone: answer "Altered content" with Yes (YouTube's synthetic-content disclosure).
  // That question sits under "Show more".
  await click('#toggle-button')
  await sleep(2000)
  const radios = await p.evaluate(`return [...document.querySelectorAll('tp-yt-paper-radio-button')].map((r) => r.getAttribute('name'))`)
  console.log('radios', JSON.stringify(radios))
  const yes = radios.find((n) => /ALTERED/i.test(n || '') && /YES/i.test(n || ''))
  if (!yes) throw new Error('no altered-content Yes radio found: the upload stays a private draft; set it in Studio')
  await click(`tp-yt-paper-radio-button[name=${yes}]`)
  if (!(await p.evaluate(`return document.querySelector('tp-yt-paper-radio-button[name=${yes}]').hasAttribute('checked') || document.querySelector('tp-yt-paper-radio-button[name=${yes}]').getAttribute('aria-checked') === 'true'`))) throw new Error('altered-content Yes did not stick')
  // Click Next until the Visibility step shows (a Checks step can hold it back while the upload runs).
  for (let i = 0; i < 40 && !(await p.evaluate(`return !!document.querySelector('tp-yt-paper-radio-button[name=PUBLIC]')`)); i++) {
    await sleep(3000); await click('#next-button')
    if (i % 5 === 4) console.log('step', (await p.evaluate(`return document.querySelector('ytcp-uploads-dialog')?.innerText?.replace(/\\s+/g, ' ').slice(0, 300)`)))
  }
  await until(`return !!document.querySelector('tp-yt-paper-radio-button[name=PUBLIC]')`)
  await click('tp-yt-paper-radio-button[name=PUBLIC]')
  const link = await until(`return [...document.querySelectorAll('a')].map((a) => a.href).find((h) => /youtu\\.be\\//.test(h))`, 120000)
  console.log('link', link)
  // Wait for the upload itself to finish before Save/Publish.
  await until(`return !/Uploading|Uploaded \\d+%|\\d+% uploaded/i.test(document.querySelector('ytcp-video-upload-progress, .progress-label')?.innerText || '')`, 600000)
  await sleep(2000)
  await click('#done-button')
  await sleep(6000)
  const after = await p.evaluate(`return document.querySelector('ytcp-uploads-still-processing-dialog, ytcp-video-share-dialog, tp-yt-paper-dialog')?.innerText?.slice(0, 400) || document.body.innerText.slice(0, 300)`)
  console.log('after publish:', after.replace(/\s+/g, ' '))
  console.log('done', link)
} finally { p.close(); await closeTab(p.tab.id) }
