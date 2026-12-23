# music-mesh

Personal tools for preparing and playing DJ sets from a local FLAC library.

| App | What it answers | Runs on | Data lives in |
|---|---|---|---|
| **Mesh 3**: [`index.html`](index.html) | "What can I play after this?" | Chrome / Edge / Arc (desktop) | `.mesh` file in the music folder root, plus FLAC tags |
| **Key Wheel**: [`keywheel/`](keywheel/index.html) | "Which keys can I move to from here?" | iPhone web page | Browser storage only |
| Music Manager: [`music-manager/`](music-manager/index.html) | Retired. Rating lives in Mesh. | | |

---

## Mesh 3

Three pages (Djay, Transition, Rate) and one hidden layer. Design rules: [`DESIGN.md`](DESIGN.md).

**Djay** (one page, two columns): a viewer for the transitions you have saved.
- **Left:** the song playing, with its artwork, title, BPM, key and length. Above it are two arrows: **back** (undoes the last move) and **reset** (empties the Djay; Undo brings the set back). Below it is the waveform, zoomed to 8 bars around a fixed playhead and scrolling as the song plays, like a DJ deck. It is coloured like Serato's (red lows, green mids, blue highs) and drawn from the audio itself. Bar lines come from Serato's beatgrid, and Serato's cue points appear in their Serato colours. A thin line underneath shows the whole song and where you are in it, then the cue list, then the −10, play/pause and +10 icons.
- **Right, "Transition into":** only the songs this one has a saved transition into. Each shows its notes and its **longest chain**: the most songs you can play in a row from it by following saved transitions (≥ means the search stopped early on a very looped mesh). The longest chains come first. Click a song to move to it. The last option, **Add a transition**, opens the Transition page with the current song on the left.
- **Before a song is chosen**, the right side is "Start with": every song that has a transition, longest chain first.

Drag the waveform to move through the song, or click it to jump. Click the whole-song line to jump anywhere. Click a cue (or press `1`–`8`) to jump to it.

**Hover a song** (or move to it with the keyboard) in any list to see a card beside it with its ratings as stars, one per line, plus role, language, key and BPM.

**Transition** (one page, only for adding transitions). The song to transition from is on the left, an arrow and the notes are in the middle, and the song to transition into is on the right. Click either side, then pick from the list below. Its columns are Song, three columns you choose and Key · BPM. Click a column's name to pick what it shows: Move (key move from the other song), Tempo (change from the other song), Key, BPM, Singalong, Energy, Groove, Iconic, Role or Language. Click its arrow to sort by it. The default columns are Move, Tempo and Energy. Once the other side is chosen, the list puts the closest tempo first. It shows the key move and tempo change. Saving keeps the "from" song and clears the "into" side, so you can add several in a row. Transitions already saved from that song are listed underneath; open one to edit its notes or remove it. **Swap** flips the two songs. `Ctrl+Enter` saves.

**Rate** (one page, two columns). The left column lists songs (To rate, Rated or All) with a search box. The right column has the song in focus with its waveform, then star ratings for Singalong, Energy, Groove and Iconic, plus Role, **Cold start**, Language and Comment. Everything is saved straight into the FLAC tags so Serato shows it. `Enter` saves and moves to the next song.

**Icons.** A small fire before the artwork marks a hot song (every rating 4 or more). A snowflake marks a cold start (a song that can open a set from silence). These are the only icons in the app.

### What lives where
| Fact | Stored in |
|---|---|
| Title, artist, artwork, BPM, key | File tags (Serato) |
| Cue points, beatgrid, overview | Serato's tags (`SERATO_MARKERS_V2`, `SERATO_BEATGRID`, `SERATO_OVERVIEW`; MP3 GEOB). Read only, never written |
| Ratings, role (incl. cold start), language, comment | FLAC tags: `GROUPING` codes, `#chill #peak #cold @en` tokens in `COMMENT`/`DESCRIPTION`, `ROLE=chill;cold` etc. |
| Songs, transitions, notes | `.mesh` file (format v2, unchanged from Mesh 2) |
| Waveforms, tag cache, last folder | This browser (IndexedDB) |
| Notation, Transition list columns and sort | This browser (localStorage); lights on/off for this visit only |

### Write safety
Unchanged from Mesh 2. Only the Vorbis comment block is rewritten. STREAMINFO, pictures, Serato data and audio are copied byte for byte. The new header is parsed back before writing, and the saved tags are read back afterwards. Saving is refused if the file changed since it was read. MP3s are read only. The `.mesh` file is merged safely when another computer changed it.

### Keys
`space` play/pause · `←` `→` 10 s · `1`–`8` cues · `/` search · `d` Djay · `t` Transition · `r` rate · `b` previous song · `n` reset Djay · `↑` `↓` move through lists · `esc` close · Rate: `[` `]` previous/next, `Enter` save and next.

### Code
| File | Module |
|---|---|
| `js/serato.js` | Serato Markers2 cues/loops, beatgrid and overview, from FLAC Vorbis comments or MP3 GEOB |
| `js/wave.js` | Decode audio → peak + low/mid/high levels every 10 ms, cached per file |
| `js/suggest.js` | Not loaded since v3.7 (Djay no longer suggests); kept with its tests |
| `js/scheme.js` | Rating scheme + cold start, hot |
| `js/library.js` | One folder walk, tags, ratings, cues, artwork |
| `js/meshstore.js`, `js/flactags.js`, `js/keyrules.js` | Unchanged from Mesh 2 |
| `js/app.js` | Djay, Transition, Rate, Menu, Filter, keyboard |

### Tests
- `node tests/core.test.js [file.flac]`: Serato parsing, cold start, hot, Suggest filters and sorts, FLAC re-tag byte safety.
- `python3 tests/make_library.py SITE/testlib`, then serve SITE with the app linked in at `localhost:8765`, then `python3 tests/e2e.py`. This runs the whole app in Chrome against generated songs with real Serato cues.

### Version history
| Version | Date | Changes |
|---|---|---|
| **v3.9** | 23 Dec 2026 | The Mesh mark in the top bar and on the open screen. No monospace font: labels and numbers use Atkinson Hyperlegible Next with fixed-width digits. |
| v3.8.3 | 23 Dec 2026 | Icon in alternating depth, one colour: near rings, far dots, bars tapering between them. |
| v3.8.1 | 23 Dec 2026 | New icon: open rings joined to solid dots, one dot in signal orange. |
| v3.8 | 8 Dec 2026 | Hovering a song shows a rating card with stars, one rating per line. Artist lines use the normal font, not mono. |
| v3.7 | 8 Dec 2026 | Djay becomes a viewer for saved transitions: the song playing on the left; the songs it transitions into on the right, with notes and longest chain. Click to move, back arrow to undo. “Add a transition” is the last option and opens Transition from the current song. Search, filter and the rating column left Djay. |
| v3.6 | 8 Dec 2026 | Square-cornered buttons. Play/pause, ±10 s and Filter are icons. Transition list: choose what each of its three columns shows, and sort by any of them. |
| v3.5 | 8 Dec 2026 | Clean buttons throughout. Defined column headers. The rating-column menu opens upwards as a vertical list. Transition list gains Move, Tempo and rating columns. Bigger Transition arrow. |
| v3.4.1 | 8 Dec 2026 | Hovering a song shows its ratings, role and language. Play/pause sits between −10s and +10s. |
| v3.4 | 8 Dec 2026 | Transition page: from → arrow and notes → into. Deck renamed Djay. Previous and reset arrows above the song replace Back and New set. Row actions renamed Play and Add transition. |
| v3.3 | 7 Dec 2026 | Filter cut to Song checkboxes (Chill, Peak, Hot, Cold start), Tempo (±6%, ±10%, no limit) and Language. The Key Wheel, rating minimums, mixed-before, order and saved filters are gone. New rating column on Next: pick the rating in its header, sort with the arrow. |
| v3.2 | 7 Dec 2026 | Waveform zoomed to 8 bars and scrolling past a fixed playhead, with bar lines from Serato's beatgrid; whole-song position line under it. |
| v3.1 | 7 Dec 2026 | Deck and Rate are one page each, in two columns; search and filter in place on the deck. Waveform coloured by frequency like Serato. Star ratings. Play/pause icons. New set (restart DJ mode) with Undo. Folder icon and underline on Open your music folder. |
| v3.0 | 7 Dec 2026 | Rebuilt UI to the Least Action rules: one column, one thing in focus, no cards. Deck replaces Home/Add/DJ. Waveform with Serato cue points. Suggestions are every song in the library; the Key Wheel is a filter that only removes. Custom filters you can name and keep. Fire icon for hot songs (was the S-Tier gold border). New Cold start attribute in Rate. Self-hosted Atkinson Hyperlegible fonts (the mono one was dropped in 3.9). |
| v2.1 | 16 Nov 2026 | Rating tags on songs, S-Tier, hover card, larger wheel. |
| v2.0 | 15 Nov 2026 | Rate mode, Key Wheel moves, Suggest, `.mesh` v2. |
| v1.0 | 31 Oct 2026 | First release. Git tag `v1.0`. |

Older versions are git tags or merges on `main`: `git checkout v1.0` restores Mesh v1.0.

---

## Key Wheel

`keywheel/index.html`: a phone page for harmonic mixing on the Camelot wheel. It needs no music files. Uses the same `KeyRules v1` as Mesh.
