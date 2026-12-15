# Rulesmith demo film

The demo film, "The margin", is a program: [Remotion](https://www.remotion.dev) (React) draws every frame
from the real inputs in this repo, and one command renders the MP4. Nothing is edited by hand. It runs
2:48.5 with my recorded voice (limit 2:58), 1920x1080 at 30 fps. It is the only light-themed one of the five
entries. Shots: `../docs/video-script.md`.

- `footage/take.mp4`: one continuous screen recording of Rulesmith, from the requirement sentence on the build
  host to the monitor on the QNX 8.0 guest, with `footage/take.events.json` (the marks: named moments, the box
  of each line, the values they carry) and `footage/EDL.json` (which stretch of the take each paragraph shows).
  Recorded on Windows by `take/demo.sh`; see `take/README.md`. Six of the ten paragraphs play over it.
- `src/data.ts`: the timeline, the narration and every evidence number on screen, each with the file it
  comes from. The numbers in the margin notes are the marks' values, and the build stops if they differ from
  the numbers the narration speaks.
- `../docs/voiceover-script.md`: the narration; the words in `src/data.ts` are copied from it exactly.

## Render it (macOS, Linux or Windows)

Prerequisites: Node 20 or newer and npm. Nothing else: Remotion downloads its own headless browser on the first render
and ships its own ffmpeg, and the fonts come from npm.

```
cd video
npm ci
npm run render        # writes out/rulesmith-demo-draft.mp4 (1920x1080, 30 fps, H.264), a few minutes
npm run thumbnail     # writes ../submission/youtube-thumbnail.png (1280x720)
npm run frames        # optional: review frames every 5 s into out/frames/ (or: npm run frames -- 12 47.5)
npm run audit         # optional: re-renders at quarter size and checks the layout rules in the real DOM
npm run typecheck     # optional
npm run studio        # optional: preview and scrub in the browser
```

`npm run render` uses four browser tabs (`--concurrency=4`); pass `-- --concurrency=8` on a machine with memory to
spare. On macOS nothing in the project is platform specific.

## Record and rebuild on the Mac

Everything the build needs is committed, including the take (`footage/`). On the Mac there is one step:
run `npm run render` (section 3). The recorded voice, `voiceover.mp3`, is committed.
Nothing on the Mac touches QNX. To record the take again, do it on the Windows PC that runs the guest:
`take/README.md`, "Recording".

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
picture change in a graphic paragraph, nudge its cue in `src/scenes/graphics.tsx`: `cue(sQ, 'ionotify', -0.3)`
(seconds). Margin notes on the take are tied to marks (`src/scenes/takes.tsx`), so the voice does not move them;
the fit (`npm run take`) changes how much of the take each paragraph shows. To change a
scene's length, record it again. If the words in `src/data.ts` change, run `npm run voice` again; the render
stops with "voice-timing.json is stale" otherwise. To go back to estimated times, delete `voiceover.mp3` and run
`npm run voice`.

### 6. What was tested where

The final film was built on macOS on 2026-12-14 with my recorded voice, with caption timing from speech
recognition (whisper-cpp large-v3-turbo). It runs 2:48.5 (limit 2:58); 102.5 s of it (60.8 %) is the real take; 43
caption cues were written; the voice measures -16.0 LUFS integrated at a true peak of -1.9 dB; the 18 video tests
pass; and typecheck and `npm run audit` are clean.

The Windows synthetic-voice pipeline (`scripts/dev/`, the Tests subsection below) is still how the splitter's accuracy
was measured. Measured on 2026-12-11 with the test voice for an earlier script
(10 paragraphs, about 2 s between them, room noise, one paragraph read slowly, 3:10.1 long): the step found the 9
gaps for 10 paragraphs, sped the voice up 5.5 % to fit, and the film came out at 2:54.0 (limit 2:58); 43 subtitle
cues were written, their starts a median 0.011 s from the spoken word (largest 0.130 s); word starts were a median
0.047 s from the synthesizer's own truth (90th percentile 0.144 s); the soundtrack file measured -16.1 LUFS
integrated at a true peak of -1.6 dB; and `npm run take` fitted the take to those scene lengths (waits between
1.6x and 5.3x, paragraph 6 at 1.0x), 109.4 s of the 174.0 s on the take (62.9 %). That run is why the `ls -l` typing
in paragraph 5 is a wait: with it played at 1.0x, the test voice's 15.9 s paragraph needed its waits at 18.2x, over
the 12x limit. The rendered MP4 was last measured on 2026-12-02 (-16.08 LUFS integrated in the MP4 for Replug, the
same audio path); the audio path of the render has not changed since.

### Tests

`scripts/dev/` (Windows only) builds a test recording from the narration in `src/data.ts` with System.Speech,
placing every word itself, so the exact word times are known:

```
node scripts/dev/make-test-voice.mjs                 # out/test-voice/test.mp3 and truth.json
node scripts/voice.mjs --input out/test-voice/test.mp3 --script-check off
node scripts/dev/check-voice.mjs                     # split accuracy, word and subtitle error, silences
node scripts/dev/show-cues.mjs                       # every cue(...) in frames, flags out-of-order ones
```

## The identity: "the margin"

A document rather than a console: paper, ink, a serif for the requirement and the notes, and a camera that
steps instead of gliding.

| | |
|---|---|
| Palette | paper `#f6f4ee`, surfaces `#ffffff` and `#ebe7dc`, ink `#161f33`, muted `#5c6578`; teal `#0e6f6a` (the rule, SAT), burnt orange `#b4530a` (the assumption), green `#1f7a3a`, red `#b42318`; the take is an ink panel (`#161f33`) on the paper |
| Type | Source Serif 4 for the requirement, titles and margin notes, Inter for text, IBM Plex Mono for the take's terminals, verdicts and the product name; all from `@fontsource`, so no network is needed |
| Motion | stepped: the camera moves to a target in four steps of three frames, then holds; every tween advances in whole steps of 3 frames (`stepped` and `tw` in `src/kit/theme.ts`); paragraphs change with a 14-frame page turn |
| Signature | the margin (`MarginNote` in `src/kit/demo.tsx`): notes in the 344 px right-hand margin joined to their terminal line by a thin rule, never over the text; in paragraph 6 a ruler there counts real seconds from the start of the fault to `SAT -> VIOL` (`LatencyTimer`); `Passage` (`src/kit/Passage.tsx`) types the requirement in word by word with its limit in teal and its gap in orange |

The paragraphs and what each shows: `../docs/video-script.md`.

## What the kit enforces

- **Stage.** The take fills an ink panel of 1536x864 at (40, 24); the right margin (x 1576 to 1920, text from
  1596 to 1840) holds the margin notes, the timer and the speed badge; nothing goes below y 888 on the take
  paragraphs. Graphic paragraphs keep their content inside the 80 px side margins and the content band.
- **Fit.** `scripts/take.mjs` fits every paragraph's stretch of the take to its voiced length and stops the
  build if one cannot fit. Action plays between 0.9x and 1.15x, waits at most 12x; stretches marked `fixed`
  play at exactly 1.0x (the fault in paragraph 6); a freeze is at most 0.4 s; stretches are checked to run
  forward in take time.
- **Speed badge.** Any stretch faster than 1.05x carries a badge with its rate (doc 15 requires one above
  1.15x; the kit is stricter).
- **One pane per shot.** Every camera shot frames one terminal pane (`pane-a`, `pane-b`, `pane-bc`): pane A
  shots are centred on the pane at 1.8x, so lines start at column 0 and the pane fills the stage; the narrower
  device pane is centred on the stage at the same 1.8x (rows 48 px), with the masked take around it running past
  the take's edge where needed, and the violation shot frames its last rows above the whole verdict pane; outside the
  framed pane the take is masked in its own background colour (a band under a third of the view is covered, a
  wider one dimmed), so no sliver of a neighboring pane or of the tmux status line shows. A text row cut by the
  top or bottom edge of the view is covered too, so the stage shows whole rows only. The 2 px seam under each pane is
  covered as well: the font's descenders reach 1 to 2 px below a 50 px cell, and the terminal never redraws the
  row under a pane's last row, so ink from scrolled lines stays there (measured at y 1574 and 924). Mark boxes are drawn
  trimmed to the ink of their rows (rows are 50 px, measured on the take, with no drift down the screen), so an
  outline or sweep never touches the row above.
- **No false values on the way in.** Numbers on the graphic paragraphs appear at their final value; the bars in
  paragraph 9 appear at full length. The only number that changes is the timer, which shows the real elapsed
  take time at every frame.
- **Margin notes.** Five words at most (the build stops otherwise); placed by mark and joined to their line; the
  rule drops when later output scrolls the line away (`lineUntil`), so it never points at the wrong row.
- **Numbers from the take.** `src/data.ts` reads `1s`, `12 of 13` and `116 bytes` from the marks and stops the
  build if a mark is missing its value or differs from what the narration says.
- **No mid-word wraps.** Every text container inherits `overflow-wrap: normal; hyphens: none; word-break:
  keep-all; text-wrap: balance`.
- **Audit.** `npm run audit` checks every frame for text under 28 px, text outside the margins or the content
  band, text spilling out of its box, and overlapping text, and exits non-zero if it finds any. Text over the
  take paragraphs (notes, chips, the speed badge) is held to y 0 to 888 and the side margins; what the take
  itself shows is checked by the stills review.
- **Clean on-screen text.** No file paths, host names, commit hashes or keys; the take's prompts are `$` and
  `qnx#`. The only logo is the QNX logo (`assets/brand/qnx-logo.png`, shown whole and in its own colors).

The draft in the take is a live model call, and the film says so ("live model call"). The virtual-machine
line, "QNX 8.0 in a QEMU/KVM virtual machine, not device hardware", is on screen at the start of paragraph 2
and beside the measured numbers in paragraph 9.

## Caption timing

`voiceover.mp3` is a straight conversion of my original recording, `voiceover-original.m4a`, which is kept beside it.

`npm run voice` times every caption word. When `whisper-cli` (whisper.cpp, `brew install whisper-cpp`) and its
model `~/.cache/whisper-models/ggml-large-v3-turbo.bin` are installed, it transcribes each paragraph's take on this
machine, matches the heard words to the script, and starts each clause at the pause the speaker actually made; the
log says "word times from speech recognition (N of M script words heard)". `--asr off` or a missing tool falls back to
the pauses alone ("word times from the pauses only"), which can put a caption up to about 2 s off. The captions'
words always come from the script, never from the transcript. The committed `src/voice-timing.json` was made with
speech recognition on a Mac; a rerun without it (for example on Windows) changes the caption times, so do not commit
that run.

## Layout of the project

```
kit.config.json     output names, the thumbnail, the voice options
footage/            the take, its marks and the EDL (committed)
take/               demo.sh and lib.sh: how the take is recorded (Windows, WSL)
scripts/prep.mjs    assets -> public/, the manifest, then the take fit
scripts/take.mjs    fits footage/EDL.json to the scene lengths, writes src/generated/take.json
scripts/voice.mjs   the voice step: split, cut, level, time the words, subtitles
scripts/dev/        Windows-only test harness for the voice step
scripts/render.mjs  prep, then render (video or thumbnail)
scripts/frames.mjs  review frames from the MP4
scripts/audit.mjs   layout audit of every frame
src/kit/            reusable: nothing in here knows about Rulesmith
  theme.ts          colors (and the dark terminal tokens), type, layout bands, stepped motion
  timing.ts         scene specs, cue(scene, phrase), caption chunks
  edl.ts            the take's types and the fitting (tested by edl.test.ts)
  demo.tsx          DemoTake, Camera, MarginNote, SpeedBadge, LatencyTimer, Outline, Sweep, TakeChip
  Passage.tsx       a paragraph with highlighted spans, a gap marker and a word-by-word type-in
  StepTrace.tsx     a signal drawn as a staircase
  TimeAxis.tsx      an axis with pills, spans, markers and a cursor
  Charts.tsx        Counter, StatCard, BarChart, StackedBar, RangeChart
  ArchDiagram.tsx   boxes, arrows that draw themselves, packets
  UI.tsx            Header, TargetBadge, QnxLogo, SceneTitle, Chip, Rise, Captions, SceneRule
  Audit.tsx         the layout audit
src/data.ts         entry-specific: scenes, narration, numbers and their sources, the take's values
src/scenes/         takes.tsx (paragraphs on the take), graphics.tsx, Thumbnail.tsx
src/voice-timing.json  written by the voice step; committed ({} until a voice is recorded)
src/Video.tsx       scenes in order, header or badge, captions or voiceover
```

`src/generated/` and `public/` are written by `prep` and are not committed.

## Reviewing the cut before the voice

`npm run voice -- --say` times the film with a placeholder voice (macOS `say`, or the Windows synthesizer),
and `npm run studio` shows it. Do not commit the `src/voice-timing.json` it writes (`git checkout
src/voice-timing.json`). `clips/` holds the earlier terminal recordings; they are evidence cited by
`docs/build-plan.md` and the README, not film sources.
