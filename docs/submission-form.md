# Submission form (Devpost)

Every field, ready to paste. Numbers in `[brackets]` come from `evidence/`
before submitting (task W-13 in [build-plan.md](build-plan.md)). Never claim
proof or certification: say what was checked and against what (the
banned-word check is in build-plan.md M-19). Deadline:
**2026-12-15, 2:00 pm ET**; submit by noon.

## Project name

Rulesmith

## Tagline (elevator pitch)

Write a timing rule, approve six example timelines, and get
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
   random traces per rule ([instants] instants, no disagreements); the
   generated C is compared with our streaming monitor at every tick (772,020
   ticks, no disagreements); and twenty small
   changes to the rule are run against the timelines to see whether they
   would notice (19 of 20 caught; the one survivor is shown, not hidden).
5. **On QNX 8.0.** `rulesmithd` is a resource manager: each rule is a file at
   `/dev/rulesmith/<rule>`. A 1 ms timer pulse steps it at a fixed real-time
   priority. Device processes write values with `write()` or `devctl()`;
   watchers subscribe with `ionotify` and get a pulse when the verdict
   changes; every violation goes to slogger2 with the tick, the window and
   the recent inputs.

No AI runs on the device.

### How we built it

- **Host tools in TypeScript** (Node 23, run directly with type stripping):
  the parser, the rule's internal form, the look-ahead and memory analysis,
  an offline evaluator, a streaming monitor, the timeline drawer, the
  mutation check, the C generator and the AI client.
- **RTAMT 0.4.10 in Python** as an independent reference, driven over JSON.
- **Portable C11 runtime** (`target/core`) behind a small platform interface,
  tested on macOS with 169 checks.
- **QNX layer** (`target/qnx`): dispatch, `resmgr_attach`, `iofunc_*`
  handlers, `timer_create` with a `SIGEV_PULSE`, `ionotify` with
  `iofunc_notify_trigger`, `slog2f`, built with `qcc -Vgcc_ntox86_64`
  and run in a QNX 8.0 x86_64 VMware guest.
- **The AI step** uses Claude through the Anthropic API at design time only,
  with saved replies so every test runs with no key and no network.
- Everything on the Mac side was built and tested before the QNX work, so
  the QNX days were build, run and measure.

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
- **No hardware.** The pump is a simulator that writes pressure and alarm
  values to the device file, with faults on command.

### Accomplishments that we're proud of

- A monitor whose memory and delay are known before it runs, and printed:
  "looks ahead 1000 ticks (1000 ms), monitor state 1024 bytes".
- Agreement with RTAMT at every compared instant on 10,000 traces per rule,
  and generated C that matches our streaming monitor at every tick.
- Showing the honest mutation result, 19 of 20, and explaining the
  survivor.
- 1 kHz ticks that stay inside our own bound: a step is late only if it misses
  the next 1 ms tick, and the status line counts those as overruns
  (`[overruns]` in `evidence/timer-jitter.txt`; 99% of intervals within
  `[p99]` µs of 1 ms). All QNX numbers come from a QNX 8.0 VMware guest on
  a desktop PC, not from device hardware.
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
slogger2, RTAMT, Claude (Anthropic API), VMware, Make

## Try it out

- Repository: `[repo URL — added only after the owner approves publishing]`

## Video

- `[video URL]` (under 3 minutes; script in [video-script.md](video-script.md))

## Image gallery

1. The opening split screen: the English sentence and the live status line.
2. The six timelines with the boundary cases marked.
3. The `diff-full` summary and the mutation result.
4. `rswatch` showing `SAT -> VIOL` and the slogger2 line.
