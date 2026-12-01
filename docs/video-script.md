# Video script

Target length 2:47, hard limit 3:00. This page is the shot list. The spoken
text is in [voiceover-script.md](voiceover-script.md), scene by scene, and the
two are kept in step: same five scenes, same times, same numbers. Every
number on screen or in the narration is in a file under `evidence/`.

The footage is real terminal capture from the QNX phase (2026-11-30), in
`video/clips/`: asciinema casts with a plain-text transcript beside each.
Play one with `asciinema play video/clips/<name>.cast`; record again with
`scripts/qnx/record.sh`. Chart data is in `media/`.

| Clip | Shows |
|---|---|
| `01-sentence-to-c` | The requirement, the model's saved draft, six timelines, the mutation check, the generated C, the qcc build |
| `02-qnx-catches-violation` | That monitor on the QNX guest: the device files, the watcher, `SAT -> VIOL`, the slogger2 line |
| `03-qnx-pump-rule` | The hand-written 1 ms rule `occlusion_alarm`: `pidin`, good and bad writes, a missing alarm, a healthy run |
| `04-qnx-checks` | The C tests on QNX, the timer probe, host-built against QNX-built verdicts |
| `05-second-requirement` | A second real requirement (Open PCA R6.4.0(8), the overheating alarm) drafted, linked and run on the guest: `SAT -> VIOL`, then `VIOL -> SAT` when the late alarm sounds, and the slogger2 line |

The first ten seconds must make it clear that a sentence goes in and a
monitor comes out, so nobody files this as another infusion-pump monitor
([research.md](research.md) §5).

Never claim proof or certification on screen or in narration: say what was
checked and against what.

**What changed from the plan.** The demo sentence is now a real requirement
(Open PCA Pump R7.2.0(5), sentence t16 of the second translation check) with
the model's reply saved on 2026-11-30, replayed with no model call. The
hand-written rule "pressure above 15 psi for 2 seconds, alarm within 1
second" (`occlusion_alarm`, 1 ms period, 1,024 bytes) is still on the guest
and is what the timer numbers are measured on; it appears in clip 03. The
target is QNX 8.0 in a QEMU/KVM guest under WSL2, not VMware.

## Scenes

### Scene 1 — the problem (0:00–0:24)

**Shot.** A still or simple drawing: a bed, a pump, a line. Then the
requirement sentence from the first lines of clip 01, alone on screen. Title
card: "Rulesmith: a sentence in, a QNX monitor out".

**On screen.** "A downstream occlusion alarm shall be triggered if the pump
senses a downstream (patient side) occlusion exceeding Pdo = 10 psi." and
its source, "Open PCA Pump Requirements R7.2.0(5)".

### Scene 2 — from sentence to C (0:24–1:06)

**Shot.** Clip 01, cut to four moments: the `translate` output (hold on
`limit pdo_psi = 10 (stated)` and `limit alarm_latency = 1s (assumed)`, and
on assumption 2); the six "ok" lines of `check` (hold on
`pass_alarm_at_deadline` and `fail_alarm_one_period_late`); the generated
state struct with "state 116 bytes" and the `_Static_assert`; the qcc line
and the `file` output.

**On screen.** Keep the capture's own note visible: "This replays the reply
saved on 2026-11-30; no model is called." Caption on the mutation output if
it is shown: "12 of 13 small changes caught; the one missed is shown".

### Scene 3 — live on QNX (1:06–1:36)

**Shot.** Clip 02: `uname -a` (one second, to show it is QNX 8.0),
`ls -l /dev/rulesmith`, `cat` of the status line, then the watcher and the
pump: `verdict=SAT`, "fault alarm-missing starts at 2.000 s",
`SAT -> VIOL tick=2075`. Then the `slog2info` line, with "broken at tick
1974 (19.740 s); window ticks 1974..2074" highlighted.

**On screen.** Small label for the whole scene: "QNX 8.0 in a QEMU/KVM
guest".

### Scene 4 — what is QNX-specific (1:36–2:01)

**Shot.** Clip 03: `pidin -p rulesmithd` (one thread, `30f`, `RECEIVE`), the
good write and the refused write, then `SAT -> VIOL` and `VIOL -> SAT` for
the 1 ms rule. Overlay four labels as they are named: path namespace
(`resmgr_attach`), timer pulse, `ionotify`, slogger2.

### Scene 5 — the measured numbers (2:01–2:47)

**Shot.** Clip 04: the two test lines (169/169, 4064/4064), then the
host-against-QNX lines ending in the full-run total. Then a chart from
`media/timer-gaps.csv` (gaps between 1 ms pulses, idle and loaded) with the
late-step counts of the three development runs from `media/overruns.csv`. Then two bars from
`media/translation-check.csv`: 3 of 20, 15 of 20. Close on the title card.

**On screen.** "70,400 traces · 76,654,000 ticks · 308 monitors · 0 differ".
"Steps a tick late in about 60,000, three development runs: 1 to 448, under
1% — QNX 8.0 in a QEMU/KVM guest on a shared desktop". Mark them "to be
replaced by the quiet-machine run" until that run is done. "Drafts usable: 15 of 20
(first attempt: 3 of 20)". "No AI runs on the device."

## Notes for the edit

- The casts are 132 columns by 36 rows. Render them large (at least 20 px
  text at 1920×1080) and crop to the lines named above; the transcripts give
  the exact text for captions.
- Record the narration last, to the cut.
- The translation numbers always appear as a pair, on screen and spoken. Do
  not say every sentence translates. The demo sentence is one of the 15 good
  drafts. It and the second demo sentence (clip 05) were chosen because they
  are the two whose signals the pump simulator can drive (one real-valued
  measurement and one alarm flag, the same rule shape); they were not picked
  at random, and the other 13 usable drafts were not run on QNX.
- The timer numbers always carry "QEMU/KVM guest". If
  `evidence/timer-jitter-quiet.txt` exists by then, use its numbers and
  `media/timer-gaps-quiet.csv` instead of the three development runs.
- Clip 03's last status line shows `overruns=35` after 60 s on a shared PC
  (0.06% of about 60,000 steps). Do not zoom on it, and do not hide it. After
  the quiet-machine measurement, `scripts/qnx/record.sh 03` records the clip
  again so that the count comes from the quiet machine.
- Numbers not spoken but safe to show, with their files: 19 of 20 mutation
  result for `occlusion_alarm` (`evidence/mutation.txt`); RTAMT agreement on
  10,000 traces per rule, 0 disagree (`evidence/diff-full.txt`).
