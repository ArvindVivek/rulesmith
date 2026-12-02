# Submission form (Devpost)

Every field, ready to paste. Every number is in a file under `evidence/`.
The timer figures are the quiet-machine run of 2026-12-01 (`evidence/timer-jitter-quiet.txt`). Only the repository and
video links are still in `[brackets]`. Never claim
proof or certification: say what was checked and against what (the
banned-word check is in build-plan.md M-19). Deadline:
**2026-12-15, 2:00 pm ET**; submit by noon.

## Project name

Rulesmith

## Tagline (elevator pitch)

Write a timing rule in plain English, approve six example timelines, and get
a small fixed-size C monitor that watches your device live on QNX.

## Category

Robotics & Medical

## About the project

### Inspiration

Medical device requirements are full of sentences like "if the line pressure
stays above 15 psi for 2 seconds, the pump shall sound the occlusion alarm
within 1 second." Each one hides choices that matter: does the two seconds
include both ends, is the deadline inclusive, what happens if the pressure
dips for one sample. Field reports, such as pumps raising false occlusion
alarms after a software update, show how much these details matter
([research.md](research.md) §2). Tools already exist for experts: NASA's
FRET, Ogma and Copilot turn structured English into runtime monitors, and
RTAMT checks Signal Temporal Logic. We wanted a path that starts from the
sentence an engineer actually wrote and ends in a monitor running on the
device's own real-time OS.

### What it does

1. **Writing the rule.** You write the rule, or an AI model drafts it once, at design
   time, in a small fixed language: named signals, named limits, and time
   windows (a subset of Signal Temporal Logic). Every guess is written down
   as an assumption.
2. **Six example timelines.** Rulesmith draws three timelines that should
   pass and three that should fail, each on a boundary (the alarm exactly at
   the deadline, one millisecond late, the pressure high for one sample less
   than the hold time). You approve examples, not formulas.
3. **A deterministic C monitor.** A plain generator, with no AI, writes C99:
   one fixed block of state (1,024 bytes for the occlusion rule), no memory
   allocation, a known verdict delay (1,000 ticks).
4. **Checks.** Our TypeScript evaluators are compared against RTAMT on 10,000
   random traces per rule (58,527,008 instants for the occlusion rule, no
   disagreements); the generated C is compared with our streaming monitor at
   every tick; the same C built for QNX and run on the guest is compared
   with the host build (70,400 traces, 76,654,000 ticks, 308 generated
   monitors, no verdict differs); and twenty small
   changes to the rule are run against the timelines to see whether they
   would notice (19 of 20 caught; the one survivor is shown, not hidden).
5. **On QNX 8.0.** `rulesmithd` is a resource manager: each rule is a file at
   `/dev/rulesmith/<rule>`. A 1 ms timer pulse steps it at a fixed real-time
   priority. Device processes write values with `write()` or `devctl()`;
   watchers subscribe with `ionotify` and get a pulse when the verdict
   changes; every violation goes to slogger2 with the tick, the window and
   the recent inputs. `rulesmithd` runs as an ordinary user: started by root
   with `-u 1000:1000`, it keeps one ability (`PROCMGR_AID_PATHSPACE`, plus
   `PROCMGR_AID_PRIORITY` only above priority 63) and drops the rest
   (`evidence/unprivileged.txt`). We ran it on QNX 8.0 in a QEMU/KVM guest: a
   simulated pump blocks its line, the alarm never sounds, and the watcher
   prints `SAT -> VIOL`. A second rule drafted from another real requirement
   (Open PCA R6.4.0(8), an overheating alarm) runs the same way, with a late
   alarm instead of a missing one. The two sentences were not picked at
   random: of the 15 usable drafts, they are the two whose signals are one
   real-valued measurement and one alarm flag, which is what the pump
   simulator can drive; both have the same shape (a threshold, then an alarm
   within an assumed one second). The other 13 need signals the simulator
   does not have (key presses, battery, reservoir, bolus state), so they were
   not run on QNX.

No AI runs on the device.

### How we built it

- **Host tools in TypeScript** (Node 23, run directly with type stripping):
  the parser, the rule's internal form, the look-ahead and memory analysis,
  an offline evaluator, a streaming monitor, the timeline drawer, the
  mutation check, the C generator and the AI client.
- **RTAMT 0.4.10 in Python** as an independent reference, driven over JSON.
- **Portable C11 runtime** (`target/core`) behind a small platform interface,
  tested on macOS and Linux with 169 checks, and again on QNX (169/169, and
  4064/4064 for the pump simulator).
- **QNX layer** (`target/qnx`): dispatch, `resmgr_attach`, `iofunc_*`
  handlers, `timer_create` with a `SIGEV_PULSE`, `ionotify` with
  `iofunc_notify_trigger`, `slog2f`, built with `qcc -Vgcc_ntox86_64`
  (GCC 12.2, warnings as errors) and run in a QNX 8.0 x86_64 guest under
  QEMU/KVM inside WSL2 on Windows 11.
- **The AI step** uses Claude through the Anthropic API at design time only,
  with saved replies so every test runs with no key and no network.
- Everything on the host side was built and tested before the QNX work. The
  QNX code then compiled with qcc with no source change, and the guest found
  two things the documents had not told us (see Challenges).

### Challenges we ran into

- **Matching a reference to the instant.** RTAMT clips time windows at the
  ends of a trace in specific ways. We probed it with hand-made vectors and
  matched it exactly, skipping only instants where the signal sits exactly on
  a threshold (robustness zero), where the sign is undefined.
- **Bounded memory for "until".** The streaming monitor keeps two queues per
  `until`. A property test on 400 random formulas found the peak was one over
  the computed size; popping before pushing fixed it, and the bound is now
  checked on every run.
- **QNX 8.0 changes.** PPS and global channels are gone, `mlockall` is a
  no-op, `TIMER_PRECISE` has no effect and clients must call
  `MsgRegisterEvent` before `ionotify`. We designed around the 8.0
  documentation from the start.
- **What the guest taught us.** A slogger2 line shows at most 505
  characters, not 512, so the violation line is now built to fit. And timer
  pulses arrive on the clock tick, whose phase drifts against the monotonic
  clock: our first late-step counter booked plain jitter as lateness (5,396
  "late" steps in a minute while a timer probe showed none). The monitor now
  steps by the clock and counts a step as late only when it really ran a
  tick late.
- **No hardware.** The pump is a simulator that writes pressure and alarm
  values to the device file, with faults on command. The QNX target is a
  virtual machine, so we report timing as "QNX in a QEMU/KVM guest".

### Accomplishments that we're proud of

- A monitor whose memory and delay are known before it runs, and printed:
  "looks ahead 1000 ticks (1000 ms), monitor state 1024 bytes".
- Agreement with RTAMT at every compared instant on 10,000 traces per rule,
  and generated C that gives the same verdict at every one of 76,654,000
  ticks whether it is built on the host or built with qcc and run on QNX
  (`evidence/qnx-equivalence.txt`).
- Two rules drafted by the model from real requirements (Open PCA Pump
  R7.2.0(5) and R6.4.0(8)) running on QNX: one catches a missing alarm one
  second after the pressure crossed the limit, the other a late overheating
  alarm (`evidence/demo-drafted-rule.txt`). They were chosen because the pump
  simulator can drive them, not at random (see "What it does", item 5).
- Showing the honest mutation result, 19 of 20, and explaining the
  survivor.
- 1 kHz ticks counted against our own bound: a step is late only if it
  misses the next 1 ms tick, and the status line counts those as overruns.
  In the quiet-machine run of 60,000 ticks (one guest, idle PC, QNX 8.0 x86_64 under QEMU 10.2.1 with KVM inside WSL2 (nested under Hyper-V), 2 virtual CPUs),
  64 steps ran a tick late on an idle guest (0.11%) and 5 with two busy loops
  running (0.008%): under 1% (`evidence/timer-jitter-quiet.txt`; three
  earlier development runs with other guests on gave 1 to 448, in
  `timer-jitter-run1.txt`, `-run2.txt`, `timer-jitter.txt`). This is QNX in
  a virtual machine, not device hardware. We looked for the cause of the long
  gaps (19 over 2 ms on the idle guest, worst 7.4 ms): other guests were not
  it, since the quiet run has them too; the host log shows no steal and no
  difference in host load between the late seconds and the others, so
  the same gaps (worst 6.6 ms, 26 over 2 ms in 300,000 ticks) occur on the
  WSL2 host with no guest running, so the cause is the host below the guest,
  not QNX or rulesmith (`evidence/defects/timer_gaps_root_cause.txt`).
  Keeping the virtual CPUs from halting lowered the typical gap (p99 in 8 of
  10 rounds) but not the gaps over 2 ms, and busy loops on the host do the
  same (`evidence/timer-idle-test.txt`, `timer-idle-test-run2.txt`).
- The translation check on 20 real pump sentences from two public
  requirement sets, reported as two attempts. First: 3 of 20 usable with at
  most one edit (10 were needed); 11 of the 17 failures were surface errors
  such as a rule name over 32 characters. Second, with a prompt that states
  those rules and 20 new sentences fixed before the run: 15 of 20 (11 as
  drafted, 4 with one edit), so the English-input claim stands
  (`evidence/translation-check.txt`, `evidence/translation-check-v2.txt`).

### What we learned

- People judge concrete timelines far better than formulas, so the examples
  are the real interface.
- A resource manager is a natural home for a monitor on QNX: shell tools,
  device processes and subscribers all use the same file.
- Keeping the AI to design time makes every runtime claim checkable.

### What's next

- More of the rule language (rates of change, counting events).
- Package each generated monitor with its timelines and check results, as
  review material for a device's safety file.
- Feed real pump logs into the differential checks.
- A small web view of the six timelines for review by clinicians.

## Built with

TypeScript, Node.js, C, Python, QNX SDP 8.0, QNX Neutrino RTOS 8.0, qcc,
slogger2, RTAMT, Claude (Anthropic API), QEMU, KVM, WSL2, asciinema, Make

## Try it out

- Repository: `[repo URL — added only after the owner approves publishing]`

## Video

- `[video URL]` (under 3 minutes; shots in [video-script.md](video-script.md),
  narration in [voiceover-script.md](voiceover-script.md))

## Image gallery

Stills from the captures in `video/clips/` (play with `asciinema play`):

1. `01-sentence-to-c`: the requirement, the drafted rule with its stated and
   assumed limits, and the six timelines all "ok".
2. `01-sentence-to-c`: the generated state struct, "state 116 bytes", and the
   qcc line.
3. `02-qnx-catches-violation`: `ls -l /dev/rulesmith`, then `SAT -> VIOL`
   and the slogger2 line.
4. `04-qnx-checks`: 169/169 and 4064/4064 on QNX, and the host-against-QNX
   total with "0 differ".
5. A chart of `media/timer-gaps.csv`, labeled "QNX 8.0 in a QEMU/KVM guest".
