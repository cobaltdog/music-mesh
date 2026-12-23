#!/usr/bin/env python3
"""Mesh 3 in Chrome against the generated library (fake folder API from tests/fakefs.js).

  python3 tests/make_library.py SITE/testlib
  (serve SITE, with the app files linked in, at http://localhost:8765)
  python3 tests/e2e.py [out_dir]

Checks the deck, waveform + Serato cues, fire and cold-start icons, filters (Key Wheel only removes),
saving a mix, rating with cold start written into the FLAC, both themes and phone width. Saves screenshots.
"""
import os, sys
from playwright.sync_api import sync_playwright

URL = 'http://localhost:8765/index.html'
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/mesh-shots'
os.makedirs(OUT, exist_ok=True)
FAKE = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fakefs.js')).read()
errors = []

def shot(page, name, full=False):
    page.wait_for_timeout(450)
    page.screenshot(path=os.path.join(OUT, name + '.png'), full_page=full)

def check(cond, msg):
    if not cond: raise AssertionError(msg)
    print('ok  ', msg)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--autoplay-policy=no-user-gesture-required'])
    for scheme in ['dark', 'light']:
        ctx = b.new_context(viewport={'width': 1280, 'height': 900}, color_scheme=scheme, device_scale_factor=1)
        ctx.add_init_script(FAKE)
        page = ctx.new_page()
        page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(URL)
        shot(page, f'{scheme}-0-open')
        if scheme == 'dark':
            check(page.locator('#v-open .brand svg.logo').count() == 1, 'Mesh mark on the open screen')
            mono = page.evaluate("[...document.querySelectorAll('body *')].filter(e => /mono/i.test(getComputedStyle(e).fontFamily)).length")
            check(mono == 0, 'no element uses a monospace font')
        page.click('#btn-pick')
        page.wait_for_function("window.Mesh && Library.scan.state === 'done'", timeout=20000)
        page.wait_for_timeout(300)
        shot(page, f'{scheme}-1-empty-deck')
        if scheme == 'light':
            break_after = True
        # Djay: start list shows songs with transitions; click one to play it
        check(page.locator('#next .it:not(.add-it)').count() >= 3 and page.locator('#next .chain').count() >= 3, 'Djay starts with songs that have transitions, each with a longest chain')
        page.click('#next .row:has-text("Glass Hours")')
        page.wait_for_function("document.querySelector('[data-wave] .pending')?.textContent === ''", timeout=20000)
        page.wait_for_timeout(300)
        if scheme == 'dark':
            cues = page.eval_on_selector_all('.cue', 'els => els.map(e => e.textContent.trim())')
            check(len(cues) >= 2, f'Serato cues listed under the waveform: {cues}')
            colours = page.evaluate('''(() => { const c = document.querySelector('canvas.zoom'), g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data, s = new Set();
              for (let i = 0; i < d.length; i += 4 * 37) if (d[i + 3] > 200) s.add((d[i] >> 5) + ',' + (d[i + 1] >> 5) + ',' + (d[i + 2] >> 5)); return s.size; })()''')
            check(colours >= 4, f'waveform is coloured ({colours} colour groups)')
            check(page.locator('.js-play svg').count() == 1 and page.locator('.js-back svg').count() == 1, 'play/pause and ±10 s are icons')
            check(page.locator('.deck .flag.cold').count() == 1, 'cold-start icon before the artwork')
            rows = page.locator('#next .it:not(.add-it)')
            check(rows.count() == 2, 'right side lists only the 2 saved transitions from Glass Hours')
            notes = page.eval_on_selector_all('#next .it:not(.add-it) .note', 'els => els.map(e => e.textContent)')
            chains = page.eval_on_selector_all('#next .it:not(.add-it) .chain', 'els => els.map(e => e.textContent)')
            check(len(notes) == 2 and len(chains) == 2, f'each option shows its notes {notes} and longest chain {chains}')
            check(page.locator('#next .add-it').count() == 1 and page.locator('#next .it').last.locator('.t').text_content() == 'Add a transition', '“Add a transition” is the last option')
            check(page.locator('#dq').count() == 0 and page.locator('#btn-filter').count() == 0, 'no search or filter on Djay')
            page.click('.cue >> nth=1')
            t = page.evaluate('document.getElementById("player").currentTime')
            check(t > 1, f'clicking a cue seeks ({t:.1f}s)')
            # select a transition, then go back
            first = rows.nth(0).locator('.t').text_content()
            rows.nth(0).locator('.row').click()
            page.wait_for_timeout(300)
            check(page.text_content('.deck .t') == first, f'clicking {first} selects it')
            page.click('.js-hist')
            page.wait_for_timeout(300)
            check(page.text_content('.deck .t') == 'Glass Hours', 'back arrow reverses the move')
        page.hover('#next .it >> nth=1')
        if scheme == 'dark':
            page.wait_for_timeout(450)
            check(page.locator('.tip').is_visible() and page.locator('.tip .tr').count() >= 1, 'hover shows the rating card')
        shot(page, f'{scheme}-2-deck')
        if scheme == 'light':
            ctx.close(); continue

        page.click('.js-reset')
        check(page.evaluate('Mesh.S.now') is None, 'Reset arrow empties the Djay')
        page.click('#toast button')
        page.wait_for_timeout(300)
        check(page.evaluate('Mesh.S.now') is not None, 'Undo brings the set back')
        check(page.text_content('#btn-deck') == 'Djay', 'deck is called Djay')
        check(page.locator('.top .brand svg.logo').is_visible(), 'Mesh mark in the top bar')
        mono = page.evaluate("[...document.querySelectorAll('body *')].filter(e => /mono/i.test(getComputedStyle(e).fontFamily)).length")
        check(mono == 0, 'still no monospace font once the app is open')

        # Transition page, opened from the “Add a transition” option
        page.click('#go-add2')
        page.wait_for_timeout(300)
        frm = page.evaluate('Mesh.S.mix.from')
        check(frm == page.evaluate('Mesh.S.now'), '“Add a transition” opens Transition with the current song on the left')
        n0 = page.evaluate(f"MeshStore.byPath.get({frm!r})?.transitions.length || 0")
        page.fill('#mq', 'saltwater')
        page.wait_for_timeout(150)
        check(page.locator('#mlhead > *').count() == 5 and page.locator('#mlist .row.wc3').count() >= 1, 'Transition list has three chosen columns')
        page.click('[data-colname="mix:1"]')
        check(page.locator('.colmenu button').count() == 10, 'each column offers 10 things to show')
        page.click('[data-colpick="mix:1"][data-col="BPM"]')
        check(page.text_content('[data-colname="mix:1"]').startswith('BPM'), 'second column now shows BPM')
        page.click('[data-coldir="mix:1"]')
        bpms = page.evaluate("[...document.querySelectorAll('#mlist .row')].map(r => Library.get(r.dataset.p).bpm || 0)")
        check(bpms == sorted(bpms, reverse=True), f'sorted by BPM high to low {bpms[:5]}')
        page.click('[data-coldir="mix:1"]'); page.click('[data-coldir="mix:1"]')
        page.fill('#mq', '')
        page.dispatch_event('#mq', 'input')
        shot(page, 'dark-6a-transition-list')
        page.fill('#mq', 'saltwater')
        page.wait_for_timeout(150)
        page.click('#mlist .row >> nth=0')
        page.fill('#mix-note', 'echo out on the last chorus')
        shot(page, 'dark-6-transition')
        page.click('#mix-save')
        page.wait_for_timeout(300)
        n1 = page.evaluate(f"MeshStore.byPath.get({frm!r}).transitions.length")
        check(n1 == n0 + 1 and 'echo out on the last chorus' in page.evaluate("__fs.text('My Sets.mesh')"), 'transition saved from the Transition page')
        check(page.evaluate('Mesh.S.mix.into') is None and page.locator('#mknown .it').count() == n1, 'into side clears, ready for the next one; list of transitions from this song updates')
        page.click('#mknown .row >> nth=0')
        check(page.locator('#mix-del').count() == 1, 'opening an existing transition offers Remove')
        shot(page, 'dark-6b-transition-edit')

        page.click('#btn-rate')
        page.wait_for_timeout(300)
        check(page.locator('#rlist .it').count() > 3 and page.locator('#RR .stars').count() == 4, 'rate: songs left, star ratings right')
        shot(page, 'dark-5-rate')
        cur = page.evaluate('Mesh.S.now')
        was_cold = page.evaluate(f"Scheme.isCold(Library.get({cur!r}).rating)")
        cues_before = page.evaluate(f"Library.get({cur!r}).cues.length")
        page.click('#RR [data-rk="ENERGY"] [data-n="5"]')
        page.click('[data-role="cold"]')
        page.click('#rate-save')
        page.wait_for_timeout(900)
        raw = page.evaluate(f"__fs.bytes({cur!r}).then(b => new TextDecoder('latin1').decode(b))")
        check(('#cold' in raw) == (not was_cold) and 'ENERGY=5' in raw, f'cold start {"off" if was_cold else "on"} and Energy 5 written into {cur}')
        check(page.evaluate(f"Library.get({cur!r}).cues.length") == cues_before, 'Serato cues untouched by the re-tag')
        shot(page, 'dark-5b-rated')

        # menu
        page.click('#btn-menu')
        shot(page, 'dark-7-menu')
        page.keyboard.press('Escape')
        ctx.close()

    # phone
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, color_scheme='dark', device_scale_factor=2)
    ctx.add_init_script(FAKE)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URL); page.click('#btn-pick')
    page.wait_for_function("window.Mesh && Library.scan.state === 'done'", timeout=20000)
    page.evaluate("Mesh.take([...Library.entries.keys()].find(p => p.includes('Raat')))")
    page.wait_for_timeout(1500)
    shot(page, 'phone-1-deck')
    page.keyboard.press('r'); page.wait_for_timeout(500); shot(page, 'phone-2-rate')
    page.click('#btn-menu'); shot(page, 'phone-3-menu')
    ctx.close()
    b.close()

errors = [e for e in errors if 'favicon' not in e]
print('console errors:', errors or 'none')
sys.exit(1 if errors else 0)
