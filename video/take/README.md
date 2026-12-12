# The demo take

The film's demo scenes show one real screen recording of Rulesmith: a terminal on an X display inside WSL,
typed by a script, from the requirement sentence to a violation caught by the generated monitor on the real
QNX 8.0 guest. The script also writes a log of what happened when (keystrokes, marks, values read from the
screen), so the film can step the camera to exact lines, write margin notes beside them and run the one-second
ruler from the log's own timestamps.

Takes are recorded on the Windows PC that runs the QNX guest. The Mac only renders: it needs
`footage/take.mp4`, `footage/take.events.json` and `footage/EDL.json`, all committed in this repo.

## Recording

Needs, in WSL (Ubuntu): `Xvfb xterm tmux xdotool x11-utils ffmpeg node gawk`, the IBM Plex Mono font
(`fonts-ibm-plex`), the QNX SDP 8.0 at `~/qnx800` (step 6 runs `qcc`), and the repo in `RUN_DIR` (default
`~/qnx/rulesmith`).

    GUEST_CPUS=4 ~/bin/qnx-guest.sh start rulesmith 2304
    (. ~/qnx800/qnxsdp-env.sh; ~/qnx/rulesmith/scripts/qnx/deploy.sh)   # pumpsim and rswatch on the guest
    export ANTHROPIC_API_KEY=...                       # step 2 makes one live model call; never printed
    bash "/mnt/c/.../rulesmith/video/take/demo.sh"     # writes video/footage/take.mp4 + take.events.json
    ~/bin/qnx-guest.sh stop rulesmith

Rehearsal: `TAKE_OUT=/tmp/rehearse TAKE_STOP_AFTER=2` records steps 1 and 2 only (one live call) to a temp
folder; `TAKE_AI=saved` replays the saved reply instead (no model call). If any step fails (the draft has no
stated 10 psi limit, no assumed time limit or not 6 of 6 timelines; a timeline is not `ok`; `qcc` prints
anything; the healthy pump run reports a violation), `demo.sh` stops and the whole take is recorded again. The
take file is never trimmed or spliced.

`demo.sh` is the film's script (doc 15 section 4.2, steps 1 to 13). It sources `lib.sh`, which:

- starts Xvfb `:80` at 2880x1620, a full-screen xterm in the film's colours (IBM Plex Mono 31 px), and a tmux
  server with `tmux.conf` (status line, pane titles) and a short teal `$ ` prompt; `rc.sh` adds the helpers
  below to that shell;
- `take_split h|v PCT TITLE` makes panes; `take_focus`, `take_title`, `take_clear`, `take_send` (no typing);
- `take_type PANE TEXT` types at 45-80 ms per key with jitter (about 16 characters a second), logs one `key`
  event per key with the line's box, then presses Return (`TAKE_NO_ENTER=1` to skip);
- `take_wait_for PANE REGEX [TIMEOUT]` polls `tmux capture-pane` until the text appears;
- `take_mark ID [LABEL] [--line PANE RE | --block PANE RE1 RE2 | --match PANE RE TEXT_RE | --box X Y W H]
  [--value PANE RE TEXT_RE | --set TEXT]` logs a named moment, boxed around the last line matching RE (or from
  RE1 to the last line after it matching RE2, or only the text matching TEXT_RE on that line); `--value` stores
  the text matching TEXT_RE as the mark's `value`, `--set` a value the script read itself (the `six` mark
  carries each check row's offset and whether it should pass, for the margin timelines);
- `take_record_start` / `take_record_stop` run ffmpeg x11grab (near-lossless capture to /tmp, then x264 CRF 16,
  30 fps, raised in steps until the file is under 58 MB) and write the events;
- an EXIT trap kills ffmpeg, xterm, tmux and Xvfb. On failure it keeps the temp folder with each pane's text
  and a `failed.png` screenshot.

Helpers in `rc.sh` (each one only shortens a real command, doc 15 section 0):

| Name | Runs |
|---|---|
| `rulesmith` | `node --no-warnings host/rulesmith/src/cli.ts` (the README's "Run it") |
| `qcc` | the QNX SDP 8.0 compiler; its environment is loaded off camera, so no SDK path is on screen |
| `g`, `gput` | from `scripts/qnx/common.sh`: one command on the guest; a copy into the guest's `/data/rs` |
| `device_shell` | an interactive guest shell (`sh -i`) in `/data/rs` with the prompt `qnx# ` over `ssh -T` (panes B and C, started before frame 0) |

The working folder (`~/rs-take`, made fresh by `demo.sh`) holds `requirement.txt` (Open PCA Pump Requirements
R7.2.0(5), word for word) and links to the repo's `target/` and `evidence/`, so every command on screen names
bare files.

## Panes

| Pane | Title | Size | Content |
|---|---|---|---|
| A | `design` | 62 x 30 | build host shell, prompt `$`: translate, check, mutate, emit, qcc |
| B | `device` | 50 x 16 | guest shell, prompt `qnx#`: the monitor, the watcher, the simulated pump, the log |
| C | `verdict` | 50 x 12 | guest shell: the verdict read twice a second |

## Deviations from doc 15 section 4.2

- **Grid 113 x 31, not 110 x 34.** IBM Plex Mono's line height is 1.3 em, taller than the font doc 15 assumed:
  at 31 px the installed font gives a 55 px row. `TAKE_SCALE_HEIGHT=0.9` (xterm's `scaleHeight`) brings it to
  the 50 px row the layout uses, measured on the take, so the grid is 113 x 31 cells of 25 x 50 px, one row of
  which is the status line. Pane A has 30 rows, and B and C are 50 columns wide (doc 15: 47) with 16 and 12
  rows (doc 15: 18 and 15). Every line the film steps to is in the top rows of its pane.
- **Step 1 is `fold -s -w 56 requirement.txt`, not `cat`.** `cat` wraps at the pane edge, in the middle of a
  word and between `Pdo = 10` and `psi`. Folded at word breaks the sentence takes three rows (doc 15: two) and
  the stated limit reads as one piece.
- **Background commands end in `& sleep 1`.** `./rulesmithd-demo ... &` and `./rswatch ... &` print their first
  line a moment after the shell has drawn its next prompt, so that line landed after `qnx#` and the next
  command was typed in the middle of it. With `sleep 1` the output comes first and the prompt after it.
- **Step 10 is two typed lines.** `./rswatch /dev/rulesmith/<rule> & sleep 1` first, then `./pumpsim ...`.
  Joined, the line wraps over five rows of a 50-column pane; split, the watcher's `verdict=SAT` is on screen
  before the pump starts, which is the state the narration describes.
- **The log line is cut to its message.** `slog2info -b rulesmithd | grep broken | cut -c81- | cut -d' '
  -f1-15`: the first 80 columns are the time stamp, buffer and ids, and the full message (all recent inputs)
  wraps past the pane's 16 rows. What stays is the rule, the tick, the time, the window and the first inputs.
- **Step 12 runs the pump with `--limit 10 --hold 0s`.** `pumpsim` models the pump behind the repo's own
  `occlusion_alarm` rule: its alarm rings once the pressure has been above 15 for 2 s, plus 200 ms. The drafted
  rule has a 10 psi limit, no hold and a 1 s deadline, so that pump is late for it by design: the first
  rehearsal of step 12 reported `SAT -> VIOL`. `pumpsim` now takes the pump's alarm limit and hold
  (`--limit`, `--hold`; defaults 15 and 2 s, so every earlier run is unchanged), and step 12 sets them to the
  drafted rule's 10 psi (read from `rule.json`) and no hold. The alarm then rings 200 ms after the crossing and
  stays on while the pressure is high (`test_limit_and_hold` in `tests/c/test_pumpsim.c`), and the verdict
  stays `SAT`.
- **Step 13 is one `pidin` line.** `pidin -p rulesmithd-demo -F "%N %p %U %V"` prints the name, priority, user
  and group in 45 columns; the default `pidin` table and its `users` view are wider than the pane and wrap.
- **`slay -f rswatch` is not typed.** The watcher keeps running through step 12 (it reports nothing because the
  healthy run never breaks the rule) and is stopped off camera after recording.

## Timing accuracy

t0 is the wallclock time of the first captured frame, read from ffmpeg (`-use_wallclock_as_timestamps 1
-debug_ts`); events use bash `$EPOCHREALTIME` on the same clock. `sync-check.sh` (no guest needed) types 30
isolated keys and finds the frame where each lands, then prints frame time minus event time.

## The committed take

Recorded 2026-12-11 on the QNX 8.0 guest (QEMU/KVM, 4 vCPUs, 2304 MB), on the first full attempt, after three
rehearsals that stopped after step 2 (`TAKE_STOP_AFTER=2`): 210.1 s, 6303 frames, 53 MB at CRF 16. Step 2 made
one live model call; it took 23.6 s (`ai-start` 15.10 s to `ai-done` 38.67 s into the take), and the draft
assumed that the alarm must follow within `1s`. The three rehearsals took 23.1, 22.4 and 23.9 s and assumed
`1s`, `500ms` and `1s`; each produced six timelines that ran as expected. Four live calls in all. The mutation
check caught 12 of 13 changes. In step 10 the verdict went from SAT to VIOL at tick 4856, 1.07 s after the
fault began (`fault-start` 153.15 s, `viol` 154.22 s); in step 12 it stayed SAT. The guest ran commit
`3576d36` (the pump's `--limit` and `--hold`).

## take.events.json

    { "take": "take.mp4", "width": 2880, "height": 1620, "seconds": 150.2,
      "events": [
        { "t": 1.234, "kind": "key",  "x": 40, "y": 100, "w": 1550, "h": 50 },
        { "t": 61.45, "kind": "mark", "id": "viol", "box": [1590, 500, 525, 50], "value": "tick=2048" } ] }

`t` is seconds from the first frame. Boxes are take pixels. Kinds: `key`, `mark`, and `move`/`click` (pointer;
not produced by the terminal take). The type is `TakeEvents` in `src/kit/edl.ts`.

## footage/EDL.json

Written by hand after recording: which stretches of the take each scene shows.

    { "scenes": {
        "pump": [ { "from": "fault-start", "to": "viol", "kind": "action", "fixed": true, "freeze": 0.333 } ] } }

`from`/`to` are seconds or mark ids (a mark id may carry an offset: `"viol+3"`). Scene ids are those in
`src/data.ts`.

Fitting (`fitSegments` in `src/kit/edl.ts`, run by `scripts/take.mjs` inside `npm run render`, `studio` and
`audit`): each scene's stretches are fitted to its length (the voiced length once `src/voice-timing.json`
exists). Action plays at 1x, sped up to 1.15x at most or slowed to 0.9x at least; waits absorb the rest, sped up
to 12x at most (a speed badge shows on them); spare time holds the last frame for 1.5 s at most. A `fixed`
stretch always plays at 1.0x (doc 15 rule 2: Rulesmith's one second in P6 is never sped up); `freeze` holds its
last frame that long (at most 0.4 s). A scene that cannot fit stops the build with its id and how many seconds
are too many or too few. `take.mjs` also checks that the scenes' stretches, in film order, never go back in take
time.

`npm test` runs the fitting tests (`src/kit/edl.test.ts`).
