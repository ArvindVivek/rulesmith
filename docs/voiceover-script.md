# Rulesmith voiceover script

Narration for the demo video, written in a formal, explanatory register for a single speaker. Target length 2:54;
the hard limit is under 3:00. Shots are in `docs/video-script.md`; the two files use the same scene numbers and times.

**Rule for numbers:** every number spoken here is in `evidence/`. The last table says where. The QNX numbers are from
QNX 8.0 in a QEMU/KVM guest under WSL2 on a Windows 11 desktop: one guest, idle PC (the quiet-machine run of 2026-12-01),
and the timer gaps are explained by the host measurement of 2026-12-02 (`evidence/defects/timer_gaps_root_cause.txt`).

## Recording note

Record the whole script as one file, `video/voiceover.mp3`, and pause about 2 seconds between paragraphs. Each
paragraph under "The script" is one scene of the video, so one paragraph is read straight through without a
long pause inside it. The build finds the gaps, cuts the paragraphs, times the scenes and the subtitles to the
voice, and checks the length: see `video/README.md`, "Record and rebuild on the Mac".

## The script

### Scene 1. The problem (0:00 to 0:26)

> Consider one sentence from the requirements of an open infusion pump: a downstream
> occlusion alarm shall be triggered if the pressure exceeds ten psi. The sentence does
> not say how quickly the alarm must sound, and for a sleeping patient whose line has
> become kinked, that silence matters. Rulesmith turns such a sentence into a monitor that
> watches the pump on QNX.

### Scene 2. From sentence to C (0:26 to 1:04)

> A model drafts a formal rule from the sentence, once, at design time, and records an
> assumption wherever the text is silent; here it chose an alarm latency of one second.
> Rulesmith then draws six timelines for an engineer to approve, three that should pass
> and three that should fail, including one where the alarm arrives a single step late. A
> plain generator without AI writes the C code, which needs 116 bytes of fixed state. This
> demonstration replays a saved model reply, so no model is called.

### Scene 3. Live on QNX (1:04 to 1:37)

> The generated monitor then runs on QNX 8.0 inside a resource manager, a server process
> that presents itself as a file, so each rule can be read from a path. A simulated pump
> blocks its line and never raises the alarm. About one second after the pressure crosses
> the limit, the verdict changes from satisfied to violated, a watcher is notified, and
> the system log records the broken rule. A second requirement, an overheating alarm,
> behaved the same way.

### Scene 4. What is specific to QNX (1:37 to 2:03)

> QNX supplies most of this. The file comes from the path namespace, and timer pulses at
> real-time priority thirty drive the steps. The watcher is woken through ionotify, and
> slogger2, the QNX system logger, writes the entry. One finding changed the design: QNX
> timers fire on the clock tick, so the monitor steps by the clock and counts every late
> step.

### Scene 5. The measured numbers (2:03 to 2:54)

> Three checks were made. Seventy thousand four hundred traces, more than seventy-six
> million ticks, were replayed through the monitor built on the host and the same code
> built for QNX, and the verdicts never differed. On an idle PC, a minute of
> one-millisecond steps included sixty-four late steps, about one in a thousand. The same gaps
> appear on the WSL2 host with no guest running, so they come from the machine beneath
> this QNX virtual machine, not from device hardware. Of twenty real pump sentences, fifteen
> drafts were usable, against three on a first attempt, which is why a person approves the
> timelines and no AI runs on the device. Rulesmith is open source, and every number comes
> from a recorded run.

Total: 412 words, about 145 words a minute over 2:54. If a take runs long, drop the last sentence of scene 3 first, then
the first sentence of scene 4.

## What must be on screen while a line is spoken

- Scene 1: the caption "illustration, not a reported case" beside the sentence. The clause is Open PCA Pump
  requirement R7.2.0(5).
- Scene 2: the caption "saved reply replayed, no model call".
- Scenes 3 to 5: the caption "QNX 8.0 in a QEMU/KVM virtual machine, not device hardware" (scene 2 carries "built on the
  host for QNX 8.0" with the same disclosure).
- Scene 5: the late-step counts and the translation counts, each pair together: 64 of 60,372 idle with 5 of 60,389
  loaded, and 3 of 20 (first attempt) with 15 of 20 (second attempt).
- No file names or paths appear on screen anywhere in the video (owner rule, 2026-12-01).

## Where each spoken number or claim comes from

| Scene | Spoken | Value in the evidence | File |
| --- | --- | --- | --- |
| 1 | the sentence and ten psi | "A downstream occlusion alarm shall be triggered if the pump senses a downstream (patient side) occlusion exceeding Pdo = 10 psi." (Open PCA Pump R7.2.0(5)) | `evidence/demo-drafted-rule.txt` |
| 1 | the sentence does not say how quickly | the model records `alarm_latency = 1s (assumed)`: the requirement states no response time | `evidence/demo-drafted-rule.txt` |
| 1 | the sleeping patient | an imagined scene, an illustration; not a claim about a real patient | none |
| 2 | one second, assumed | `limit alarm_latency = 1s (assumed)` | `evidence/demo-drafted-rule.txt` |
| 2 | six timelines, three pass and three fail, one a single step late | `check`: 3 `expected pass`, 3 `expected fail`, `fail_alarm_one_period_late`; 6 of 6 | `evidence/demo-drafted-rule.txt` |
| 2 | 116 bytes of fixed state | `monitor state 116 bytes` | `evidence/demo-drafted-rule.txt` |
| 2 | the generator is plain code with no AI | `rulesmith emit` is deterministic; `grep -c malloc|calloc|free` is 0 | `evidence/demo-drafted-rule.txt` |
| 2, 3 | saved reply replayed, no model call | `saved reply replayed, no model call` | `evidence/demo-drafted-rule.txt` |
| 3 | about one second after the pressure crosses the limit | broken at tick 1947, `SAT -> VIOL tick=2048`, 10 ms ticks (101 ticks) | `evidence/demo-drafted-rule.txt` |
| 3 | a resource manager presenting a file | `/dev/rulesmith/<rule>` listed by `ls -l` and read with `cat` | `evidence/demo-drafted-rule.txt` |
| 3 | the system log records the broken rule | the `slog2info` line `rule downstream_occlusion_alarm broken at tick 1947` | `evidence/demo-drafted-rule.txt` |
| 3 | a second requirement, an overheating alarm, behaved the same way | R6.4.0(8): `SAT -> VIOL tick=1424`, then `VIOL -> SAT tick=1673` | `evidence/demo-drafted-rule.txt` |
| 4 | priority thirty | `rulesmithd` one thread, `30f RECEIVE` | `evidence/pidin.txt` |
| 4 | QNX timers fire on the clock tick, so the monitor steps by the clock and counts late steps | design finding, section 6.2; the `overruns=` counter | `docs/design.md`, `evidence/timer-jitter-quiet.txt` |
| 5 | seventy thousand four hundred traces, more than seventy-six million ticks, no difference | `TOTAL: 70400 traces, 76654000 ticks, 308 generated monitors ... 0 differ` | `evidence/qnx-equivalence.txt` |
| 5 | sixty-four late steps in a minute on an idle PC, about one in a thousand | `ticks=60372 overruns=64 (0.106% ...)` | `evidence/timer-jitter-quiet.txt` |
| 5 | the same gaps appear on the WSL2 host with no guest | gaps over 2 ms up to 6.6 ms and late steps with no guest running (26 and 41 in 300,000 ticks) | `evidence/defects/timer_gaps_root_cause.txt` |
| 5 | fifteen of twenty usable, three on the first attempt | `3 of 20 usable` (translate.v1) and 15 of 20 (translate.v2) | `evidence/translation-check.txt`, `evidence/translation-check-v2.txt` |

## What the narration does not say, on purpose

- It does not call the demonstration a live translation: the reply is saved and replayed, and scene 2 says so.
- It does not give the loaded-guest count (5 of 60,389) in words; the chart on screen shows it beside the idle count.
- It does not say the gaps are a rulesmith or QNX defect, or that they would occur on device hardware: the measurement
  shows them on the WSL2 host with no guest, and says the value on target hardware is not known.
- Never "proved", "certified" or "guaranteed": it says what was checked and against what.

## Rules for changing this text

- Keep the formal, explanatory register: complete sentences, little first person, no lists read aloud, and a spoken
  link from each scene to the next.
- A number changes here only after the file it comes from changes.
- Both translation attempts stay together: never "fifteen of twenty" without the first attempt's three.
- The words "QNX virtual machine" stay next to the late-step counts.
- The opening is a picture, not a report. Do not turn it into a claim about a real patient or incident.
