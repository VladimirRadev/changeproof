# Demo video v5 sources

This folder is a reference copy of the v5 video pipeline: the scene timeline, the narration plan, and the
record, build and upload scripts. It does not run on its own. The recorder helpers (`lib/cdp.mjs`,
`lib/recorder.mjs`), most card assets (`cards/gallery.json`, the other card HTML files, `cards.css`, `steps.js`,
`changeproof.svg`, `gallery-src/`), the fonts, the text-to-speech helper and the voice recordings are kept outside
the repository.

Sources of the ChangeProof demo video (v5, 3:58, https://youtu.be/tvYI_-9QG7Q): the scene timeline,
the narration script, the capture and card renderers and the build. Recordings, audio and rendered video are
binaries and stay outside the repository.

- `record-v5.mjs`: records the production-site scenes through the Chrome DevTools Protocol.
- `timeline-v5.json`: scene order, trims, crops and narration text; `lib/build.py` (with `V=-v5`) renders it.
- `lib/narrate_v5.py`: cuts the real-voice narration and adds the cloned sentences.
- `lib/paint_dev_badge.py`: removes the "Dev" badge from the Rovo take, which was recorded on a development site.
- `render-cards.mjs`, `cards/*.html`: the title, controls and thumbnail cards.
- `youtube-v5.txt`: the YouTube title, description and chapters.
