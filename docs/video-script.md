# Video script

Target length 2:54, hard limit 3:00. This page is the shot list. The spoken text is in
[voiceover-script.md](voiceover-script.md), scene by scene, and the two are kept in step: same five scenes, same
times, same numbers. Every number on screen or in the narration is in a file under `evidence/`.

The video is built by a program, not edited: see [../video/README.md](../video/README.md) (the project, the one-file
voice recording and the one-command rebuild on the Mac). The footage is real terminal capture from the QNX phase
(2026-11-30 and 2026-12-01), in `video/clips/`: asciinema casts with a plain-text transcript beside each. Play one
with `asciinema play video/clips/<name>.cast`; record again with `scripts/qnx/record.sh`. Chart data is in `media/`.

| Clip | Shows | Used in scene |
|---|---|---|
| `01-sentence-to-c` | The requirement, the model's saved draft, six timelines, the mutation check, the generated C, the qcc build | 2 |
| `02-qnx-catches-violation` | That monitor on the QNX guest: the device files, the watcher, `SAT -> VIOL`, the slogger2 line | 3 |
| `03-qnx-pump-rule` | The hand-written 1 ms rule: `pidin`, good and bad writes, a missing alarm, a healthy run | 4 (the `pidin` line) |
| `04-qnx-checks` | The C tests on QNX, the timer probe, host-built against QNX-built verdicts | 5 |
| `05-second-requirement` | A second real requirement (Open PCA R6.4.0(8), the overheating alarm) drafted, linked and run on the guest | 3 (the last seconds) |

The video is the only light one of the five: paper, ink, a serif for the requirement text, and time that moves in
steps. On-screen text is short and plain (no file paths, file names or commit hashes drawn by the video; the words in
a terminal panel are the recording's own). The only logo is the QNX logo. Never claim proof or certification on screen
or in narration: say what was checked and against what.

## Scenes

### Scene 1: the problem (0:00 to 0:26)

The requirement sentence (Open PCA Pump R7.2.0(5)) types in word by word on a paper card, already at frame 0. At "ten
psi" the limit turns teal; at "does not say how quickly" an orange dashed box marks the missing part. A stepped
pressure trace crosses the 10 psi line while the alarm trace stays flat ("silent"). The title closes the scene:
"Rulesmith turns a sentence into a monitor that runs on the pump." Chip: "illustration, not a reported case".

### Scene 2: from sentence to C (0:26 to 1:04)

Clip 01 (host side): the first six lines of the model's saved draft (the reply, the rule, the two signals, the two
limits), with the stated limit and the assumed one-second latency marked, and three short lines beneath: stated,
silent, assumed. Then six timelines to approve (three should pass, three must fail), the one with the alarm a single step
late turning red. Then the generated C with the cards "116 bytes of fixed state" and "0 memory allocations". Chip:
"saved reply replayed, no model call"; the lower-left caption says it was built on the host for QNX 8.0.

### Scene 3: live on QNX (1:04 to 1:37)

Clip 02: the guest (`uname`), `ls -l /dev/rulesmith` highlighted "each rule is a file", then the watcher and the
simulated pump. A verdict card flips from SAT to VIOLATED (teal to red) while a stepped axis counts from tick 1947 to
tick 2048, "101 ticks ≈ 1 s". The slogger2 line is boxed. The scene ends on clip 05: the overheating alarm, `SAT ->
VIOL` and `VIOL -> SAT`. Caption: "QNX 8.0 in a QEMU/KVM virtual machine, not device hardware".

### Scene 4: what is specific to QNX (1:37 to 2:03)

A diagram builds as each piece is named: timer pulse (priority 30), the monitor (one QNX thread), the watcher woken
through ionotify, the path namespace ("each rule is a file") and slogger2. The `pidin` line of clip 03 shows
`30f RECEIVE`. Then the finding that changed the design: "QNX timers fire on the clock tick" over ten clock steps,
one of them late (on screen before "the monitor steps by the clock") and counted ("1 late step, counted").

### Scene 5: the measured numbers (2:03 to 2:54)

Clip 04: the two test lines (169/169, 4064/4064), then the full-run total of host against QNX. Cards: 70,400 traces,
76,654,000 ticks, 0 differ. A bar chart titled "Late steps per thousand ticks": idle guest 1.06 (64 of 60,372), loaded guest 0.08 (5 of
60,389), and the WSL2 host with no guest 0.14 (41 of 300,000), with the caption "QNX 8.0 in a QEMU/KVM virtual machine,
not device hardware". A bar chart of usable rules from 20 real sentences, 3 of 20 (first attempt) beside 15 of 20 (second
attempt), and "A person approves the timelines. No AI runs on the device." The end card holds for the last 7 s.

## Notes for the edit

- Record the narration last, to the cut; the build times the scenes to the recording.
- The translation numbers always appear as a pair, on screen and spoken. Do not say every sentence translates. The demo
  sentence is one of the 15 good drafts. It and the second demo sentence (clip 05) were chosen because they are the two
  whose signals the pump simulator can drive; they were not picked at random, and the other 13 usable drafts were not
  run on QNX.
- The timer numbers always carry "QEMU/KVM guest". Use `evidence/timer-jitter-quiet.txt`, not the development runs. The
  late steps are explained by `evidence/defects/timer_gaps_root_cause.txt`: the same kind of gap appears on the WSL2
  host with no guest running.
