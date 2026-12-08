# Rulesmith demo video

The demo video is a program: [Remotion](https://www.remotion.dev) (React) draws every frame from the real inputs in
this repo, and one command renders the MP4. Nothing is edited by hand. The length is 2:54 (174 s, under the 3:00
limit), 1920x1080 at 30 fps. It is the only light-themed one of the five entries.

- `clips/*.cast`: terminal recordings made on the QNX 8.0 guest and the build host. They are replayed as text, so every
  character in a terminal panel is the recording's.
- `src/data.ts`: the timeline, the narration, the requirement sentence and every number on screen, each with the
  evidence file it comes from (as code comments; no file names are drawn on screen).
- `../docs/voiceover-script.md`: the narration; the scene times in `src/data.ts` are copied from it, and the words are
  copied exactly (the voice step checks this).

## Render it (macOS, Linux or Windows)

Prerequisites: Node 20 or newer and npm. Nothing else: Remotion downloads its own headless browser on the first render
and ships its own ffmpeg, and the fonts come from npm.

```
cd video
npm ci
npm run render        # writes out/rulesmith-demo-draft.mp4 (1920x1080, 30 fps, H.264), a few minutes
npm run thumbnail     # writes ../media/thumbnail.png (1280x720)
npm run frames        # optional: review frames every 5 s into out/frames/ (or: npm run frames -- 12 47.5)
npm run audit         # optional: re-renders at quarter size and checks the layout rules in the real DOM
npm run typecheck     # optional
npm run studio        # optional: preview and scrub in the browser
```

`npm run render` uses four browser tabs (`--concurrency=4`); pass `-- --concurrency=8` on a machine with memory to
spare. On macOS nothing in the project is platform specific.

## Record and rebuild on the Mac

Everything the build needs is committed. On the Mac: clone the repo, record one file, run one command.

### 1. Prerequisites

- Node 20 or newer and npm. Nothing else: the audio steps use the ffmpeg that ships inside Remotion
  (`node_modules/@remotion/compositor-*`), so there is no Homebrew step and no Xcode command-line tools.
- `cd video && npm ci`. The first render also downloads Remotion's headless browser (about 100 MB).

### 2. Record one file

Read `../docs/voiceover-script.md` (the section "The script") from the first paragraph to the last, in one
take. One paragraph is one scene.

- Pause about 2 seconds between paragraphs (count "one-thousand-one, one-thousand-two"). Keep the pauses
  inside a paragraph under a second; the step treats the longest gaps as the paragraph breaks.
- Leave about a second of silence at the start and at the end. Both are trimmed.
- If a sentence goes wrong, do not restart the file: pause 2 seconds and read the whole paragraph again, then
  cut the bad take out of the recording (or list the spans, see "Fix a mis-split"). A retake left in the file is
  one paragraph too many and the step stops with a message saying so.
- Quiet room, mouth about a hand-width from the microphone, normal speaking level, no clipping. The level does
  not need to be exact: every paragraph is normalized to one loudness (about -18 LUFS) and the finished
  soundtrack to -16 LUFS.
- Mono or stereo; mp3, wav or m4a (anything ffmpeg reads). Save it as `video/voiceover.mp3`, or pass another
  file with `npm run voice -- --input path/to/file.m4a`. On macOS the Voice Memos folder cannot be read by other
  programs ("Operation not permitted"): drag the recording to Downloads first.
- Commit `voiceover.mp3`. It is a few MB, and it is the source of truth: with it the repo rebuilds the same
  video on any machine.

### 3. Build

```
cd video
npm run render
```

`npm run render` runs the voice step (`scripts/voice.mjs`) and then renders. To run only the voice step and look
at what it found, without rendering: `npm run voice`. To review the whole cut before recording, with a
placeholder voice (macOS `say`, or the Windows synthesizer): `npm run render -- --say`; do not commit the
`src/voice-timing.json` that run writes (run `npm run voice` with no placeholder to restore it).

The voice step:

1. reads the scenes and their words from `src/data.ts` and checks them against the paragraphs of
   `../docs/voiceover-script.md`; it stops, naming the first differing word, if they disagree;
2. finds the paragraph gaps with ffmpeg's silence detector (-38 dB). The N-1 longest gaps (N = the number of
   spoken scenes) are the paragraph breaks, provided they clearly stand out from every other pause;
3. cuts the N takes, trims the silence at both ends of each (-42 dB) and levels them;
4. finds where each sentence, clause and word starts, from the pauses inside the take;
5. sets every scene to its real length (lead + voice + tail; the silent end card keeps its own length) with a
   tidy gap of about 0.9 s between paragraphs, so the video has no dead air; every picture cue follows the
   words it is tied to;
6. writes the outputs below, prints a table (script time, new start, voice length, scene length) and the film
   length. It fails if the film would run over 2:58, saying by how much; if it is only a little long, it first
   speeds the voice up by at most 10 percent (pitch kept) and says so.

| Output | Where | Committed |
|---|---|---|
| `src/voice-timing.json`: scene times, word times, subtitle cues | `src/` | yes, so a render is reproducible |
| `out/voice-clean.wav`: the soundtrack | `out/` | no, rebuilt from the mp3 on every run |
| `out/rulesmith-demo-draft.srt`: subtitles for YouTube | `out/` | no, rebuilt |

The renders are `out/rulesmith-demo-draft-nosubs.mp4` (upload this one to YouTube together with the `.srt`) and
`out/rulesmith-demo-draft.mp4` (subtitles burned in; skip it with `--no-burned`). Subtitle cues are at most two
lines of 42 characters, split between words only. Timing is by pauses, not by speech recognition, so it is
accurate to a fraction of a second, not to the frame.

### 4. Fix a mis-split

If the number of paragraphs found is not the number in the script, the step stops and prints every gap of 0.6 s
or more with its time, and a suggested command. Then either run it with a threshold, so that every gap at least
that long splits. Run `npm --prefix video run voice -- --min-silence 1.4` until it passes, then add
`"voice": { "minSilence": 1.4 }` to `video/kit.config.json`, because `render` runs the voice step again without the
flag, and render again. Or give the cut times yourself in
`video/voice-splits.json`, which is committed and used automatically:

```
{ "splits": [26.0, 64.0, 97.0, 123.0] }
```

That is N-1 times in seconds into the recording, one inside each paragraph gap (read them in any audio player).
To leave a retake out, give `"spans": [[from, to], ...]` instead, one `[from, to]` per paragraph.

Other options: `--limit <seconds>` (default 178) and `--script-check off` (skip the comparison with the
script). They can also be set in `kit.config.json` under `"voice"`: `minSilence`, `limit`, `scriptCheck`,
`splits` and `script`.

### 5. Re-time or adjust

Do not edit scene times in `src/data.ts` while a recording exists; the voice step writes them. To move one
picture change, nudge its cue in the scene file: `cue(s, 'this flame graph', -0.3)` (seconds). To change a
scene's length, record it again. If the words in `src/data.ts` change, run `npm run voice` again; the render
stops with "voice-timing.json is stale" otherwise. To go back to estimated times, delete `voiceover.mp3` and run
`npm run voice`.

### 6. What was tested where

Tested on Windows 11 with a synthetic voice (next section), not with a human recording. The pipeline uses only Node and
Remotion's own ffmpeg, so it is meant to behave the same on macOS; the macOS-specific parts (the `say` placeholder, the
arm64 ffmpeg package) have not been run on a Mac. Measured with the test voice (about 2 s between 5 paragraphs, room
noise): the step found 4 gaps for 5 paragraphs, the film came out at 2:54.0 (limit 2:58; the synthetic voice needed a
2.9 percent speed-up), 46 subtitle cues were written, every scene showed the right picture at its cue times (checked as
stills at 22 cue times of the rendered timeline), and the soundtrack file measured -16.1 LUFS integrated at a true peak
of -1.6 dB. Word starts were within a median of 0.056 s of the synthesizer's own truth (90th percentile 0.28 s). The
audio mix of the final MP4 was not re-measured for this entry; the same step measured -16.08 LUFS in the MP4 for Replug.

### Tests

`scripts/dev/` (Windows only) builds a test recording from the narration in `src/data.ts` with System.Speech,
placing every word itself, so the exact word times are known:

```
node scripts/dev/make-test-voice.mjs                 # out/test-voice/test.mp3 and truth.json
node scripts/voice.mjs --input out/test-voice/test.mp3 --script-check off
node scripts/dev/check-voice.mjs                     # split accuracy, word and subtitle error, silences
node scripts/dev/show-cues.mjs                       # every cue(...) in frames, flags out-of-order ones
```

## The identity: "the sentence"

A clean document look: paper, ink, a serif for the requirement text, and time that moves in steps like a clock tick.

| | |
|---|---|
| Palette | paper `#f6f4ee`, surfaces `#ffffff` and `#ebe7dc`, ink `#161f33`, muted `#5c6578`; teal `#0e6f6a` (the rule, SAT), burnt orange `#b4530a` (the assumption), green `#1f7a3a`, red `#b42318`; terminal panels stay dark (`#161f33`) inside the light page, like the real guest |
| Type | Source Serif 4 for the requirement sentence and titles, Inter for text, IBM Plex Mono for terminals, verdicts and the product name; all from `@fontsource`, so no network is needed |
| Motion | stepped time: every tween advances in whole steps of 3 frames (`stepped` and `tw` in `src/kit/theme.ts`), traces are drawn one sample at a time, and scenes change with a 14-frame page-turn (the new page fades up while the old one sinks 8 px) |
| Signature | `Passage` (`src/kit/Passage.tsx`): the requirement sentence typing in word by word, its limit turning teal, and the part it leaves out marked by an orange dashed box; `StepTrace` (`src/kit/StepTrace.tsx`): a signal drawn as a staircase, used for the pressure and alarm traces, the six timelines and the thumbnail |

Scenes (times from the script):

| # | Time | On screen |
|---|---|---|
| 1 The problem | 0:00 | The sentence typing in on a paper card; the limit turns teal; "how quickly?" boxed in orange; a pressure trace crossing the 10 psi line while the alarm trace stays flat; the title; the chip "illustration, not a reported case" |
| 2 From sentence to C | 0:26 | The draft recording with "assumed" marked; six timelines to approve, the one that arrives a step late turning red; the generated C with "116 bytes of fixed state" and "0 memory allocations"; "saved reply replayed, no model call" |
| 3 Live on QNX | 1:04 | The guest recording ("each rule is a file"); the verdict card flipping from SAT to VIOLATED while a stepped axis counts 101 ticks; the second requirement (an overheating alarm) caught the same way |
| 4 What is specific to QNX | 1:37 | A diagram built as each piece is named (timer pulse, monitor, watcher, path namespace, slogger2), the priority line of `pidin`, then ten clock steps with one late and counted |
| 5 The measured numbers | 2:03 | The C tests and the host-against-QNX run; 70,400 traces, 76,654,000 ticks, 0 differ; late steps for the idle guest, the loaded guest and the host with no guest, as a rate per thousand ticks, with "QNX 8.0 in a QEMU/KVM virtual machine, not device hardware"; 3 of 20 beside 15 of 20; the end card for the last 7 s |

## What the kit enforces

The rules of `qnx-hackathon/docs/13-video-designs.md` are code, not intentions:

- **No mid-word wraps.** Every text container inherits `overflow-wrap: normal; hyphens: none; word-break: keep-all;
  text-wrap: balance`. Terminal recordings are re-flowed by `scripts/prep.mjs` at word breaks with a hanging indent (the
  `.cast` and `.txt` files are never changed). For fit, `npm run audit` measures the real rendered text.
- **Terminal text is 28 px, 100 columns** (the widest that fits inside the 80 px margins).
- **Label slots.** Chips and captions are placed in named slots in `src/scenes/layout.ts`. Two labels in one slot at the
  same time, or a label shown for under 1.8 s, stops the render with a message.
- **Dense first 3 s.** Frame 0 already has the header, the card, the first word of the sentence typing, and the axes of
  the two traces.
- **Audit.** `npm run audit` checks every frame for text under 28 px, text outside the 80 px margins or the content band,
  text spilling out of its box, and overlapping text, and exits non-zero if it finds any. It is clean.
- **Clean on-screen text.** No file paths, file names, commit hashes, evidence-row names or source lines are drawn by the
  video itself; the words in a terminal panel are the recording's own. The only logo is the QNX logo
  (`assets/brand/qnx-logo.png`, shown whole and in its own colors).

The demonstration replays a saved model reply, and the video says so on screen ("saved reply replayed, no model call").
Numbers that are specific to the QNX virtual machine carry "QNX 8.0 in a QEMU/KVM virtual machine, not device hardware" beside them.

## Layout of the project

```
kit.config.json     which clips to load, and the output names
scripts/prep.mjs    casts -> screen snapshots (through a terminal emulator), assets -> public/
scripts/voice.mjs   the voice step: split, cut, level, time the words, subtitles
scripts/dev/        Windows-only test harness for the voice step
scripts/render.mjs  voice step, prep, then render (video or thumbnail)
scripts/frames.mjs  review frames from the MP4
scripts/audit.mjs   layout audit of every frame
src/kit/            reusable: nothing in here knows about Rulesmith
  theme.ts          colors (and the dark terminal tokens), type, layout bands, stepped motion
  timing.ts         scene specs, cue(scene, phrase), caption chunks
  Terminal.tsx      plays a .cast: pacing map, camera, typed commands, highlight boxes
  Passage.tsx       a paragraph with highlighted spans, a gap marker and a word-by-word type-in (new here)
  StepTrace.tsx     a signal drawn as a staircase (new here)
  TimeAxis.tsx      an axis with pills, spans, markers and a cursor
  Charts.tsx        Counter, StatCard, BarChart, StackedBar, RangeChart
  ArchDiagram.tsx   boxes, arrows that draw themselves, packets
  UI.tsx            Header, TargetBadge, QnxLogo, SceneTitle, Chip, Rise, Captions, SceneRule
  Audit.tsx         the layout audit
src/data.ts         entry-specific: scenes, narration, numbers and their sources
src/scenes/         entry-specific: one file per scene, layout.ts (slots), parts.tsx (end card)
src/voice-timing.json  written by the voice step; committed ({} until a voice is recorded)
src/Video.tsx       scenes in order, header, rule, captions or voiceover
```

`src/generated/` and `public/` are written by `prep` and are not committed.

## The draft

`out/rulesmith-demo-draft.mp4` is the silent render with the narration burned in as captions, so the timing can be
reviewed before recording. Scene times in it are estimates from the word count; with the recording, every scene takes
the length of its real voice.
