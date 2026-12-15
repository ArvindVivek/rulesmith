# Submission: Rulesmith (YouTube and Devpost)

Copy each field into the Devpost form as is. Every number below is in a file under `evidence/`, and the QNX numbers
are from QNX 8.0 in a QEMU/KVM guest inside WSL2 on Windows 11, not from device hardware. Deadline: 2026-12-15,
2:00 PM ET.

Everything to upload is in this folder, `/Users/arvind/Documents/Hackathons/QNX Global Hackathon 2026/rulesmith/submission`.

| File | Where it goes |
|---|---|
| `rulesmith-demo.mp4` | YouTube video (my voice, no burned captions, 2:48.5). Not in git, only on the MacBook Pro |
| `rulesmith-demo.srt` | YouTube captions |
| `youtube-thumbnail.png` | YouTube thumbnail (1280x720) |
| `devpost-thumbnail.png` | Devpost thumbnail (1500x1000) |
| `gallery-01.png` to `gallery-05.png` | Devpost image gallery, in that order |

## Before you submit

- [ ] The video is on YouTube as **Public**, with its captions and thumbnail (Part 1).
- [ ] Its URL is pasted under "Demo video URL" in Part 2 and into the Devpost form.
- [ ] The Devpost thumbnail and the 5 gallery images are uploaded.

# Part 1: YouTube

**Title** (100 characters max)

```
Rulesmith: timing rules for an infusion pump, checked live on QNX 8.0
```

**Description**

```
Rulesmith takes a timing requirement from a medical device, like "a downstream occlusion alarm shall be triggered if the pump senses an occlusion exceeding 10 psi", and turns it into a small C monitor with a fixed block of state and no memory allocation. A model drafts the formal rule once at design time and writes down every guess it makes (here, that the alarm must sound within one second), then I approve six example timelines instead of reading a formula, and a plain generator with no AI writes the C.

The monitor runs on QNX 8.0 inside a resource manager, so each rule is a file under /dev/rulesmith. A timer pulse steps it once per tick (1 ms for the hand-written occlusion rule, 10 ms for the drafted one), a watcher gets an ionotify pulse when the verdict changes, and every violation goes to slogger2. In the video a simulated pump blocks its line and never sounds the alarm, and the verdict flips from SAT to VIOLATED about one second after the pressure crosses the limit. Most of the film is one continuous screen recording, from the requirement on the build host to the monitor on the QNX guest, and the draft in it comes from a live model call made while recording. Everything runs in a QEMU/KVM virtual machine inside WSL2 on Windows 11, not on device hardware, and every number on screen comes from a recorded run in the repo.

Chapters:

0:00 The requirement
0:12 The draft
0:29 The approval
0:48 The C code
1:03 The monitor on QNX
1:18 The violation
1:39 The record
1:55 What QNX supplies
2:12 Three checks
2:35 The close

Source, evidence and build steps: https://github.com/ArvindVivek/rulesmith

Built for the QNX Global Hackathon.
```

**Tags**

```
Rulesmith, QNX, QNX 8.0, QNX Neutrino, RTOS, real-time, resource manager, runtime verification, Signal Temporal Logic, medical devices, infusion pump, embedded C, QEMU, hackathon
```

**Settings**

- Thumbnail: `youtube-thumbnail.png`
- Made for kids: No
- Category: Science & Technology
- Captions: Subtitles > Add language > English > Upload file > "With timing" > `rulesmith-demo.srt`
- Visibility: Public (Devpost rejects unlisted and private videos)

To rebuild the same film, run `npm --prefix video ci` and then `npm --prefix video run render`, and copy
`video/out/rulesmith-demo-draft-nosubs.mp4` and `video/out/rulesmith-demo-draft.srt` here under the names above.

# Part 2: Devpost

## 1. Project overview

**Project name** (60 characters max)

Rulesmith

**Elevator pitch** (200 characters max)

Rulesmith turns a timing requirement, like a pump alarm that must sound within a second, into a fixed-size C monitor served by a QNX 8.0 resource manager, which flags the tick where the rule breaks.

**Thumbnail** (3:2, 5 MB max)

`devpost-thumbnail.png` (1500x1000)

## 2. Project details

**About the project**

```markdown
## Inspiration
Medical device requirements are full of sentences like "a downstream occlusion alarm shall be triggered if the pump senses a downstream occlusion exceeding 10 psi" (that one is requirement R7.2.0(5) of the open Open PCA Pump set). What I kept noticing is how much each one leaves out, because that sentence never says how quickly the alarm has to sound, and for a patient asleep with a kinked line that gap is the whole point. A 2023 FDA Class I recall of an infusion pump that raised false upstream-occlusion alarms after a software upgrade shows how much these small timing details matter.

Tools for this already exist for specialists. NASA's FRET turns structured English into temporal logic and Ogma and Copilot generate C monitors from it, while RTAMT checks Signal Temporal Logic (a standard notation for rules like "if X holds for 2 seconds, Y must happen within 1 second"). I wanted a path that starts from the sentence an engineer actually wrote, puts a person in the loop through concrete examples instead of formulas, and ends in a monitor running on the device's own real-time OS.

## What it does
Rulesmith gives you a monitor that runs on QNX 8.0 as a file under `/dev/rulesmith`, stepped by a timer pulse once per tick (1 ms for the hand-written occlusion rule, 10 ms for the drafted one), and it tells a watcher the moment a timing rule breaks.

A model drafts the rule from the requirement sentence once, at design time, in a small fixed language of named signals, named limits and time windows (a subset of Signal Temporal Logic). Wherever the sentence is silent, the draft writes its guess down as an assumption, so for the occlusion sentence it records `alarm_latency = 1s (assumed)` where you can see it. Rulesmith then draws six example timelines, three that should pass and three that should fail, each sitting on a boundary such as the alarm arriving exactly at the deadline or one step late, and the engineer approves those examples rather than reading the formula. You can also write the rule by hand in the same language and skip the model entirely.

From the approved rule, a plain generator with no AI in it writes C99 with one fixed block of state, no memory allocation and a verdict delay known before it runs. The tool prints those numbers up front, for example "looks ahead 1000 ticks (1000 ms), monitor state 1024 bytes" for the hand-written occlusion rule and 116 bytes for the drafted Open PCA rule.

On QNX 8.0, `rulesmithd` is a resource manager, which on QNX means an ordinary process that registers a path and answers file calls on it, so each rule shows up as a file at `/dev/rulesmith/<rule>`. The timer pulse (a small message QNX delivers to the process) steps the monitors at a fixed real-time priority. Device processes feed values with `write()` or `devctl()`, watchers subscribe with `ionotify` and get a pulse whenever the verdict changes, and every violation goes to slogger2, the QNX system logger, with the tick, the window and the recent inputs. In the demo a simulated pump blocks its line and never raises the alarm, and about one second after the pressure crosses 10 psi the watcher prints `SAT -> VIOL`. A second requirement drafted from the same document, an overheating alarm (R6.4.0(8)), is caught the same way when its alarm comes late. No AI runs on the device, and the demos replay saved model replies.

## How I built it
The host side is TypeScript run directly by Node with type stripping: the parser, the rule's internal form, the look-ahead and memory analysis, an offline evaluator, a streaming monitor, the timeline drawer, a mutation checker, the C generator and the model client. RTAMT 0.4.10 in Python acts as the independent reference, driven over JSON, and the C runtime in `target/core` is portable C11 behind a small platform interface, tested on macOS and Linux with 169 checks plus 4074 for the pump simulator.

The QNX layer in `target/qnx` uses a dispatch loop with `resmgr_attach` and the `iofunc_*` handlers, `timer_create` with a `SIGEV_PULSE`, `ionotify` backed by `iofunc_notify_trigger`, `slog2f`, and `procmgr_ability` so the daemon can drop root. It is built with `qcc -Vgcc_ntox86_64` (GCC 12.2, warnings as errors) from the Linux-host SDP 8.0 and runs in a QNX 8.0 x86_64 guest under QEMU with KVM inside WSL2 on Windows 11. I had no device hardware, so the pump is a simulator that writes pressure and alarm values to the rule's file and injects faults on command.

I built and tested everything on the host before touching QNX, which paid off: the QNX code compiled with qcc with no source change, and the same 169 and 4074 checks pass on the guest. The model step uses Claude through the Anthropic API at design time only, with saved replies, so every test and demo script runs with no key and no network; the demo film's recording is the one place it made a live call.

## Challenges I ran into
Matching RTAMT at every instant was harder than it sounds, because RTAMT clips time windows at the ends of a trace in specific ways. I probed it with hand-made vectors until my evaluators agreed exactly, skipping only the instants where the signal sits exactly on a threshold, where the sign of the result is undefined. Bounding memory for "until" was another one: the streaming monitor keeps two queues per `until`, and a property test on 400 random formulas found the peak was one entry over my computed size, which popping before pushing fixed, and the bound is now checked on every run.

QNX itself taught me a few things. Version 8.0 dropped PPS and global channels, `mlockall` is a no-op, `TIMER_PRECISE` has no effect and clients must call `MsgRegisterEvent` before `ionotify`, so I designed around the 8.0 documentation from the start. On the guest I found that a slogger2 line shows at most 505 characters rather than 512, so the violation line is now built to fit. The bigger surprise was that timer pulses arrive on the clock tick, whose phase drifts against the monotonic clock, so my first late-step counter booked plain jitter as lateness (5,396 "late" steps in a minute while a timer probe showed none). The monitor now steps by the clock and counts a step as late only when it really ran a whole tick late.

The English step was humbling. My first accuracy check on 20 real pump sentences gave only 3 usable drafts out of 20, against a bar of 10 I had set in advance, and 11 of the 17 failures were surface errors like rule names over 32 characters or a time with no unit. I wrote those rules into a second prompt, committed 20 new sentences and their expected verdicts before calling the model, and got 15 of 20 usable with at most one edit (11 as drafted). That is one run on 20 sentences, scored against verdicts I wrote myself, and one of the 15 only counts by the mechanical rule, so I report both attempts together and keep a person approving the six timelines for every rule.

## Accomplishments that I'm proud of
I'm proud that the checks line up end to end. My TypeScript evaluators agree with RTAMT at every compared instant on 10,000 random traces per rule (58,527,008 instants for the occlusion rule alone), and the generated C built with qcc and run on the guest gives the same verdict as the host build and the TypeScript streaming monitor at every one of 76,654,000 ticks across 70,400 traces and 308 generated monitors, with 0 differences. I also like that the mutation check is honest: 19 of 20 small changes to the occlusion rule are caught by its six timelines, and the one survivor (the "eventually" window starting one tick later) is shown rather than hidden, since it barely matters when the alarm stays on once raised.

On QNX, `rulesmithd` runs as an ordinary user. Started by root with `-u 1000:1000`, it keeps one ability, `PROCMGR_AID_PATHSPACE` (plus `PROCMGR_AID_PRIORITY` only above priority 63), and drops the rest, and the same user without that ability is refused by `resmgr_attach`. For timing, in a quiet-machine run of 60,372 ticks, 64 steps ran a tick late on the idle guest (0.11%) and 5 with two busy loops running (0.008%). The long gaps behind those late steps also show up on the WSL2 host with no guest running at all (26 gaps over 2 ms in 300,000 ticks, worst 6.6 ms), which places their cause in the machine under the guest rather than in QNX or Rulesmith. That is QNX in a virtual machine, so I don't claim anything about device hardware timing.

## What I learned
People judge concrete timelines far better than formulas, so the six examples ended up being the real interface and the formula is mostly for the generator. I also learned that a resource manager is a natural home for a monitor on QNX, since shell tools like `cat`, the device processes writing values and the subscribers waiting for a pulse all talk to the same file, with no extra protocol.

Keeping the model at design time made every runtime claim checkable, because what runs on QNX is plain generated C that can be compared tick by tick with two other implementations. And measuring the host underneath a virtual machine, instead of guessing, was the only way I could say where the timer gaps come from.

## What's next for Rulesmith
The first thing I'd add is more of the rule language, mainly rates of change and counting events, because a lot of pump requirements are about how fast pressure rises or how many presses happen in a window, and 13 of the 15 usable drafts in my check needed signals like key presses, battery or reservoir state that the pump simulator can't drive yet. Extending the simulator to those signals would let every usable draft run on QNX, not just the two whose shape fits today.

Past the language itself, the next piece is to package each generated monitor with its six timelines, its mutation result and its comparison numbers as review material for a device's safety file, since that bundle is what a reviewer would actually read. I'd also like to feed real pump logs into the differential checks instead of only random traces, run the same daemon on real QNX hardware to get timing numbers without the virtual machine in the way, and build a small web view of the six timelines so clinicians can approve the examples without opening a terminal.
```

**Built with** (25 tags max)

typescript, node.js, c, python, qnx-sdp-8.0, qnx-neutrino-rtos-8.0, qcc, slogger2, rtamt, claude, anthropic-api, qnx, qemu, kvm, wsl2, asciinema, make, remotion, react

**"Try it out" links**

- Source: https://github.com/ArvindVivek/rulesmith

**Image gallery** (upload in this order)

1. `gallery-01.png`: the requirement sentence with its limit marked and the missing deadline marked "how quickly?".
2. `gallery-02.png`: the six example timelines beside their checks, three that must pass and three that must fail; the alarm one step late fails.
3. `gallery-03.png`: on QNX 8.0 the pump fault starts at 2.000 s, the verdict flips from SAT to VIOL and stays violated, with the margin note "the alarm never sounded".
4. `gallery-04.png`: what QNX supplies: the path namespace, the timer pulse at priority 30, the monitor step, the ionotify watcher and slogger2, and one late clock step counted.
5. `gallery-05.png`: 64 late steps of 60,372 in one minute on the QNX virtual machine, with the same gaps on the host alone.

**Demo video URL**

[paste the YouTube URL after upload; it must be Public]

## 3. Additional info (judges only)

**Submitter Type**

Individual

**Submitter Country of Residence**

United States

**Organization name**

(leave blank)

**Is your project new, or did it exist before November 2, 2026?**

New. The first commit is c71e6e4 on 2026-11-28 ("Scaffold the repo: license, TypeScript config, folder layout").

**If it existed before November 2, 2026, explain what you changed**

N/A

**Category**

Robotics & Medical

**Public repo URL**

https://github.com/ArvindVivek/rulesmith

**Build and run instructions (QNX version, target, toolchain)**

```
QNX version: QNX SDP 8.0 (QNX OS 8.0).
Target: QNX 8.0 x86_64 guest under QEMU with KVM, inside WSL2 on Windows 11 (KVM nested under Hyper-V),
        2 virtual CPUs. No hardware.
Toolchain: qcc -Vgcc_ntox86_64 (GCC 12.2) from the Linux-host SDP 8.0, with
           -std=gnu11 -Wall -Wextra -Werror -O2 -ffp-contract=off.
           The host gate needs Node 23.6 or newer, Python 3.12 and cc.

make test                      # host gate on macOS or Linux (typecheck, TS, Python, C)
. ~/qnx800/qnxsdp-env.sh       # then, on a machine with QNX SDP 8.0:
make qnx qnx-test qnx-demo     # rulesmithd, pumpsim, rswatch, the C tests, the two drafted-rule demos
scripts/qnx/deploy.sh          # builds the above plus the probes, copies them to /data/rs on the guest
scripts/qnx/collect.sh         # probes, C tests and the demo flow on the guest; writes evidence/
make qnx-equiv                 # host-built against QNX-built verdicts
scripts/qnx/measure.sh         # the 1 ms timer measurement

On the target (/data/rs):
./rulesmithd -p 30 -u 1000:1000 &
./rswatch /dev/rulesmith/occlusion_alarm
./pumpsim --rule occlusion_alarm --fault alarm-missing --at 2s --for 10s
slog2info -b rulesmithd | grep "rule occlusion_alarm broken at tick"
```

Full steps, including booting the guest: README "Build and run"
(https://github.com/ArvindVivek/rulesmith#build-and-run) and `docs/windows-runbook.md`.

**Explain how your project meets the main technology requirement**

Rulesmith's runtime is a QNX 8.0 program, `rulesmithd`, built with qcc from QNX SDP 8.0 and run on QNX OS 8.0
(x86_64, in a QEMU/KVM guest). These are the QNX pieces it uses and where to find them:

- Resource manager and path namespace: `target/qnx/rs_resmgr.c`, `main()` creates the dispatch loop
  (`dispatch_create`) and registers one file per rule with `resmgr_attach` under `/dev/rulesmith/<rule>`. Reads
  (`rs_io_read`) return the status line, writes (`rs_io_write`, `parse_lines`) and `devctl` (`rs_io_devctl`, codes
  in `target/qnx/rs_dcmd.h`) feed signal values, and bad names or values are refused with EINVAL. Evidence:
  `evidence/qnx-demo.txt`.
- Timer pulses at real-time priority: `target/qnx/rs_resmgr.c`, `main()` attaches a pulse with `pulse_attach` and
  arms `timer_create(CLOCK_MONOTONIC, ...)` with `SIGEV_PULSE_INIT`; `on_tick()` steps the generated monitor by the
  clock and counts a step as late only if it missed a whole tick. The thread runs at SCHED_FIFO priority 30
  (`pidin` shows `30f RECEIVE` in `evidence/pidin.txt`). Measurements: `evidence/timer-jitter-quiet.txt`.
- ionotify for watchers: `rs_io_notify` in `target/qnx/rs_resmgr.c` uses `iofunc_notify`, and
  `rs_qnx_notify` in `target/qnx/rs_qnx_platform.c` calls `iofunc_notify_trigger` on every verdict change. The
  client `target/qnx/rswatch.c` creates a channel, registers its pulse with `MsgRegisterEvent` (required in 8.0)
  and arms `ionotify`. Evidence: `evidence/rswatch.txt`.
- slogger2: `target/qnx/rs_qnx_platform.c` writes each violation with `slog2f`, with the tick, the window and the
  recent inputs, built to fit the 505 characters a slogger2 line shows (`RS_LOG_MAX` in
  `target/core/rs_runtime.h`). Evidence: `evidence/slog2info.txt`.
- Privilege drop: `drop_root()` in `target/qnx/rs_resmgr.c` uses `procmgr_ability` to keep
  `PROCMGR_AID_PATHSPACE` (and `PROCMGR_AID_PRIORITY` above priority 63) and then runs as uid 1000. Evidence:
  `evidence/unprivileged.txt`.
- Cross-build and on-target checks: the `qnx`, `qnx-test`, `qnx-demo` and `qnx-equiv` targets in `Makefile`.
  On the guest, 169/169 runtime checks and 4074/4074 pump simulator checks pass (`evidence/qnx-tests.txt`), and
  QNX-built monitors match host-built ones at every one of 76,654,000 ticks (`evidence/qnx-equivalence.txt`). The
  drafted Open PCA rule end to end is in `evidence/demo-drafted-rule.txt`.

In the demo video: scene 5 (1:03) shows `rulesmithd` started on the guest at priority 30 as user 1000
and the rule as a file, with a second shell reading it twice a second; scene 6 (1:18) shows the verdict
flipping from SAT to VIOL about one second after the fault begins, with the watcher notified; scene 7 (1:39) shows the slogger2 line and `pidin`; scene 8 (1:55) walks through what QNX supplies (path namespace,
timer pulse, ionotify, slogger2) and the clock-tick finding; scene 9 (2:12) gives the host-against-QNX and
timer numbers. The scene numbers are the paragraphs of `docs/voiceover-script.md`; the times are scene starts in the final video. Paragraphs 2 to 7 are one continuous screen
recording on the build host and the guest (`video/footage/`); paragraphs 1 and 8 to 10 are drawn graphics.

**Upstream project URL**

N/A

**Pull request URL**

N/A

**Codelab link**

N/A

**How likely are you to use QNX again?**

Very likely

**How much did this hackathon help you develop new skills?**

A lot

**Which AI tools did you use?** (the AI tools question)

I used Claude Code throughout, for planning, writing the code and tests, the docs and the demo video, while I made the calls on design and checked the results against the evidence files. Inside the project, Rulesmith calls Claude through the Anthropic API at design time only, to draft a formal rule from a requirement sentence and to propose the six example timelines. Its output never reaches the device on trust: every draft goes through automatic checks (schema, parse, type check, memory budget, and each timeline must get the verdict the model claimed), a person approves the timelines, and a plain generator with no AI writes the C. The accuracy of that drafting step is measured and reported as two attempts, 3 of 20 and then 15 of 20 usable drafts, and the tests and demos replay saved replies, so no model runs on QNX.

**Eligibility**

- [x] I am at least the age of majority where I live.
- [x] I live in an eligible jurisdiction.
- [x] I am not an employee or agent of BlackBerry/QNX, Devpost, or their affiliates.

## 4. Submit

- [x] I have read and agree to the Official Rules and Devpost Terms.
