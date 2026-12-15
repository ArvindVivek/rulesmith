# Rulesmith

**Turn a timing requirement into a small, fixed-size C monitor that watches
your device live on QNX: a model drafts the rule at design time, you approve six
example timelines, and a plain generator writes the C.**

An entry in the Robotics & Medical category of the QNX Global Hackathon 2026.

[Demo video](https://youtu.be/TDtupeRh1_s) (under 3 minutes) · [Devpost page](https://devpost.com/software/rulesmith-yom0h9)

## What it is

Medical devices are full of timing rules like this one:

> If the line pressure stays above 15 psi for 2 seconds, the pump shall sound
> the occlusion alarm within 1 second.

Rulesmith turns a sentence like that into a program that checks the rule
while the device runs:

1. **Rule.** An AI model drafts the rule once, at design time, in a small
   fixed language of signals, named limits and time windows (a subset of
   Signal Temporal Logic, a standard notation for timing rules). Every guess
   it makes is written down as an assumption you can read.
2. **Six timelines.** Rulesmith draws three timelines that should pass and
   three that should fail, each on a boundary, such as the alarm exactly at
   the deadline or one millisecond late. You approve the examples, not the
   formula.
3. **C monitor.** A plain generator, with no AI, writes C99 with one fixed
   block of state, no memory allocation and a known delay.
4. **Checks.** Two links. Rulesmith's own TypeScript evaluators are compared
   with RTAMT, an independent reference tool, on 10,000 random traces per
   rule. The generated C is compared with the TypeScript streaming monitor at
   every tick. (There is no direct C-against-RTAMT run.) Small changes to the
   rule are run against the timelines to see whether the examples would
   notice.
5. **On QNX 8.0.** `rulesmithd` is a resource manager: each rule is a file at
   `/dev/rulesmith/<rule>`. A timer pulse steps it once per tick (1 ms for the occlusion rule, 10 ms for the drafted one); device processes write
   values to it; watchers get a pulse when the verdict changes; every
   violation goes to the system log (slogger2).

No AI runs on the device.

## Status (2026-11-30)

Everything below was run. Host results are from macOS and from Linux (WSL2,
gcc 15) with the same counts. **QNX results are from QNX 8.0 in a QEMU/KVM
guest inside WSL2 on a Windows 11 desktop (2 virtual CPUs), not from device
hardware**, and the timing numbers were taken while other virtual machines
were running on the same PC.

### On QNX 8.0

| What | Result | File |
|---|---|---|
| Build with `qcc -Vgcc_ntox86_64`, `-Wall -Wextra -Werror` | `rulesmithd`, `pumpsim`, `rswatch`, five probes and the C tests build with no source change | `evidence/day1-probes.txt` |
| C tests run on the guest | 169/169 runtime checks, 4074/4074 pump simulator checks | `evidence/qnx-tests.txt` |
| `rulesmithd` serves `/dev/rulesmith/<rule>` | read gives the status line; good writes accepted, bad names and values refused with "Invalid argument" | `evidence/qnx-demo.txt` |
| A missing alarm is caught | `rswatch` (an `ionotify` subscriber) prints `SAT -> VIOL` when the 2 s hold and the 1 s deadline have run out, then `VIOL -> SAT`; a second watcher sees the same | `evidence/rswatch.txt` |
| The violation is logged | `rule occlusion_alarm broken at tick ...; window ticks ...; recent inputs: ...` in slogger2 | `evidence/slog2info.txt` |
| QNX-built monitors against host-built ones | 70,400 traces, 76,654,000 ticks, 308 generated monitors: the same verdict at every tick, 0 differ (and the same as the TypeScript streaming monitor) | `evidence/qnx-equivalence.txt` |
| A rule drafted from a real requirement, end to end | Open PCA R7.2.0(5) → saved model reply → six timelines → 116 bytes of C state → on the guest, `SAT -> VIOL` one second after the pressure crosses 10 psi | `evidence/demo-drafted-rule.txt` |
| `rulesmithd` runs as an ordinary user | Started by root with `-u 1000:1000`, it keeps one ability, `PROCMGR_AID_PATHSPACE` (and `PROCMGR_AID_PRIORITY` only for a priority above 63), and drops the rest. `pidin` shows uid, euid and suid 1000; the same user without the ability is refused by `resmgr_attach` | `evidence/unprivileged.txt` |
| A second requirement, end to end | Open PCA R6.4.0(8) (sentence t15, "the pump overheated alarm") → saved model reply → six timelines → 116 bytes of C state → on the guest the pump heats past 55 C with the alarm late, `rswatch` prints `SAT -> VIOL`, then `VIOL -> SAT` when the alarm sounds | `video/clips/05-second-requirement.txt`, `evidence/demo-drafted-rule.txt` |

**How the two demo sentences were chosen.** They were not picked at random.
Of the 15 usable drafts from the second translation check, these two
(t16, R7.2.0(5), the occlusion alarm; t15, R6.4.0(8), the overheated alarm)
are the ones whose signals are one real-valued measurement and one alarm
flag, which is what the pump simulator can drive. Both drafts have the same
shape: a threshold, then an alarm within an assumed one second. The other 13
need signals the simulator does not have (key presses, battery, reservoir,
bolus state), so they were not run on QNX. Both demos replay saved model
replies. The demo film drafts the occlusion rule with a live model call instead
(2026-12-11, [video/take/README.md](video/take/README.md)); that draft made the same
assumption, one second.

#### The 1 ms timer: the quiet-machine run

Measured on 2026-12-01: one guest, idle PC, QNX 8.0 x86_64 under QEMU 10.2.1 with KVM inside WSL2 (nested under Hyper-V), 2 virtual CPUs; no other guest, no build, nothing else
heavy running (the file header says `Other QEMU guests ... 0`; host load
average 1.0 before, 1.6 after). QNX in a virtual machine, not device
hardware. "Late" is my own bound: `rulesmithd` steps by the clock, and a step
that ran a whole tick late is counted as an overrun. `p5_timer` is 60,000
pulses at priority 30 (mean / p99 / max in µs, and gaps over 2 ms).

| Case | `p5_timer` gaps | Late steps of `rulesmithd` | File |
|---|---|---|---|
| Idle guest | 1001.2 / 1099 / 7373, 19 over 2 ms | 64 of 60,372 (0.11%) | `evidence/timer-jitter-quiet.txt` |
| Loaded guest (2 busy loops at priority 10) | 1000.2 / 1052 / 1978, 0 over 2 ms | 5 of 60,389 (0.008%) | `evidence/timer-jitter-quiet.txt` |

Fewer than one step in a hundred ran late. The quiet PC did **not** remove the
long gaps: the idle guest had 19 gaps over 2 ms and a worst gap of 7.4 ms, which
is not better than the development runs below, and the loaded guest was
the cleaner of the two. What the late steps coincide with: nothing the host
log can see. The log (`evidence/timer-jitter-quiet-host.csv`, printed beside
the run in `evidence/timer-jitter-quiet.txt` by `scripts/qnx/attribute.sh`) has
steal ticks at 0 in every second; in the idle phase the 22 seconds that held
late steps and the others had the same host busy share (4.9% against 5.0%) and
the same CPU use by this guest's QEMU (10% against 9%), and no other QEMU
existed. So other guests were not the cause. Late steps came in bursts (18 in
one second, 7 and 8 in others). The cause is the machine under the guest, not
QNX or rulesmith, and that is measured: a 60,000-tick twin of the timer test with
no guest running at all (a plain C program on the WSL2 host, `probes/hostjit.c`)
had gaps over 2 ms in every set of runs: 26 in 300,000 on the idle host, worst
6.6 ms, in bursts, and the same effect from busy loops as in the guest (p99 lower,
gaps over 2 ms stay: 19 in 180,000). The guest's rate is higher than the bare
host's (inferred: nested KVM adds layers that can be delayed the same way).
The method and raw numbers are in `evidence/defects/timer_gaps_root_cause.txt`.

The three development runs, taken earlier while other guests and their builds
were running on the same PC, for comparison (the gap columns are the same):

| Run | Other guests | Idle guest: gaps | Loaded guest (2 busy loops): gaps | Late steps, idle | Late steps, loaded | File |
|---|---|---|---|---|---|---|
| 1 | 5 | 1006.4 / 1292 / 7889, 117 over | 1000.2 / 1049 / 2000, 1 over | 20 of 60,006 | 1 of 60,648 | `evidence/timer-jitter-run1.txt` |
| 2 | 7 | 1012.2 / 1673 / 5131, 268 over | 1018.8 / 1799 / 7354, 338 over | 85 of 60,007 | 448 of 60,646 | `evidence/timer-jitter-run2.txt` |
| 3 | 6 | 1000.4 / 1088 / 3023, 8 over | 1000.3 / 1029 / 2940, 5 over | 15 of 60,006 | 5 of 60,609 | `evidence/timer-jitter.txt` |

Across all four runs, 1 to 448 steps were late per 60,000: under 1% even in
the worst (0.74%). The quiet run is inside that range, and it is the one quoted
elsewhere (one command, in [docs/windows-runbook.md](docs/windows-runbook.md)
section 7). The ordering of idle against loaded is not stable between runs
(run 2 is worse loaded; runs 1, 3 and the quiet run are worse idle). What was
measured about the long gaps: with one busy loop per
virtual CPU, so that the virtual CPUs never halt (`evidence/timer-idle-test.txt`,
`timer-idle-test-run2.txt`, two runs of five rounds), the p99 gap was lower in
8 of 10 rounds, but gaps over 2 ms still happened (289 and 184 with the
loops, 74 and 138 on the idle guest) and came in bursts that hit both cases.
QEMU's `cpu-pm` option, the one switch that stops the guest halting a virtual
CPU, cannot run under this PC's nested KVM (`evidence/timer-idle-test-cpu-pm.txt`);
the host-only twin test in `evidence/defects/timer_gaps_root_cause.txt` shows the
same two effects with no guest, which places the cause on the host.
A fourth development run, made only to test the host log
(`evidence/timer-jitter-hostlog.txt`; four other guests, host load average
about 6), is inside the same range: 353 late steps of 60,413 idle (0.58%) and
106 of 60,405 loaded (0.18%). In it, too, the host's steal ticks read 0 in every
second and no single host figure separated the seconds with late steps from the
others.

### On the host

| Part | Result |
|---|---|
| `make test` | typecheck clean; 83/83 TypeScript tests; 10/10 Python tests; 169/169 C runtime checks; 4074/4074 pump simulator checks |
| Demo rules | `occlusion_alarm`, `occlusion_stop`, `watchdog_alarm`: 6 of 6 timelines agree for each (`evidence/mutation.txt`) |
| `occlusion_alarm` size | looks ahead 1000 ticks (1000 ms); monitor state 1024 bytes |
| Mutation | 19 of 20, 16 of 16 and 16 of 16 small changes caught; the one survivor ("the eventually window starts one tick later") barely matters because the alarm stays on once raised |
| TypeScript evaluators vs RTAMT, 10,000 traces per rule | 0 disagreements in 41.6 min: 58,527,008 instants for `occlusion_alarm`, 6,094,240 for `occlusion_stop`, 5,530,000 for `watchdog_alarm`, plus 10,000 random formulas (`evidence/diff-full.txt`) |
| Generated C vs the TypeScript streaming monitor | 1,212 traces, 772,020 ticks, every verdict the same (`make test`) |

### How good is the model's draft? Two attempts, both reported

| Attempt | Result |
|---|---|
| First (2026-11-29), 20 real pump sentences, prompt `translate.v1` | **STOP: 3 of 20** usable with at most one edit; 10 were needed (`evidence/translation-check.txt`). 11 of the 17 failures were surface errors: rule names over 32 characters, a number written after the signal, a time with no unit |
| Second (2026-11-30), 20 **new** pump sentences, prompt `translate.v2` | **GO: 15 of 20** usable with at most one edit (11 as drafted, 4 with one edit); all 20 drafts passed every automatic check (`evidence/translation-check-v2.txt`). v2 states the three surface rules; the new sentences and their expected verdicts were committed before the run, and the prompt was not tuned on them. One run, same model and scoring |

The drafting step is a design-time aid that rests on the second attempt (one
run, 15 of 20), so a person still approves the six timelines for every rule,
and a rule can be written by hand with no model. No model is called by the tests or
the demo scripts: they replay saved replies. The demo film's recording made one
live call ([video/take/README.md](video/take/README.md)).

## For judges

| Criterion | Where to look |
|---|---|
| Technology | QNX layer design with every API and its 8.0 page: [docs/design.md](docs/design.md) §6. Results from the guest in `evidence/`; the demo film is one continuous screen recording on the guest ([video/footage/](video/footage/), made by [video/take/](video/take/README.md)); earlier terminal recordings in `video/clips/` (`asciinema play <file>.cast`, or read the `.txt`) |
| Design | The six timelines and the plain status line; [docs/design.md](docs/design.md) §1 |
| Impact | Why timing rules in medical devices matter, with sources: [docs/research.md](docs/research.md) §1 to 2 |
| Innovation & AI | AI at design time only, checked by timelines, RTAMT and mutation: [docs/design.md](docs/design.md) §8 to 9 |

### Screenshots

Stills from the demo film (`video/`, see [video/README.md](video/README.md) for how it is built). The terminals are
the screen recording made on the build host and the QNX 8.0 guest; the numbers in the graphics are from `evidence/`.

| | |
|---|---|
| ![The requirement sentence, its limit, and the part it leaves out](media/screenshots/01-requirement-sentence.jpg) | ![Six timelines to approve, the one with the alarm a step late in red](media/screenshots/02-six-timelines.jpg) |
| ![On QNX 8.0 the verdict flips from SAT to VIOL 1.07 s after the fault begins](media/screenshots/03-violation-on-qnx.jpg) | ![What QNX supplies: timer pulse, monitor, watcher, path namespace, slogger2](media/screenshots/04-what-qnx-supplies.jpg) |
| ![64 late steps of 60,372 in one minute on the QNX virtual machine](media/screenshots/05-late-steps.jpg) | ![Thumbnail](submission/youtube-thumbnail.png) |

## Build and run

- **QNX version:** QNX SDP 8.0 (QNX OS 8.0).
- **Target:** a QNX 8.0 x86_64 guest under QEMU with KVM, inside WSL2 on
  Windows 11 (KVM nested under Hyper-V), 2 virtual CPUs. No hardware.
- **Toolchain:** `qcc -Vgcc_ntox86_64` (GCC 12.2) from the Linux-host SDP
  8.0, here in WSL2, with `-std=gnu11 -Wall -Wextra -Werror -O2
  -ffp-contract=off`. The host gate needs Node 23.6 or newer, Python 3.12 and
  `cc`.

```sh
make test                      # host gate on macOS or Linux (typecheck, TS, Python, C)
. ~/qnx800/qnxsdp-env.sh       # then, on a machine with QNX SDP 8.0:
make qnx qnx-test qnx-demo     # rulesmithd, pumpsim, rswatch, the C tests, the two drafted-rule demos
scripts/qnx/deploy.sh          # builds all of the above plus the probes and copies them to /data/rs on the guest
scripts/qnx/collect.sh         # probes, C tests and the demo flow on the guest; writes evidence/
make qnx-equiv                 # host-built against QNX-built verdicts; writes evidence/qnx-equivalence.txt
scripts/qnx/measure.sh         # the 1 ms timer measurement
```

On the target (`/data/rs`, three ssh sessions):

```sh
./rulesmithd -p 30 -u 1000:1000 &        # SCHED_FIFO priority 30, drops to uid 1000
cat /dev/rulesmith/occlusion_alarm       # the status line
./rswatch /dev/rulesmith/occlusion_alarm # prints SAT -> VIOL when the verdict changes
./pumpsim --rule occlusion_alarm --fault alarm-missing --at 2s --for 10s
slog2info -b rulesmithd | grep "rule occlusion_alarm broken at tick"
```

Booting the guest and every step with its expected output:
[docs/windows-runbook.md](docs/windows-runbook.md).

## Quickstart (macOS or Linux)

Needs Node 23.6 or newer (an official build; some distro builds of Node have
no TypeScript support), Python 3.12 and a C compiler.

```
make test
node --no-warnings host/rulesmith/src/cli.ts check rules/occlusion_alarm.json
node --no-warnings host/rulesmith/src/cli.ts mutate rules/occlusion_alarm.json
```

`make test` creates `.venv/`, installs RTAMT 0.4.10 there and runs every Mac
check. It needs no API key: the AI client replays saved replies by default.
`make diff-full` runs the full 10,000-trace comparison (about 42 minutes on this Mac).

Running on QNX: [docs/windows-runbook.md](docs/windows-runbook.md).

## Repository layout

```
host/rulesmith/src/    parser, analysis, evaluators, timelines, mutation, AI client, CLI
host/rulesmith/prompts/  the versioned AI prompt
host/rulesmith/fixtures/ saved AI replies used by tests
host/oracle/           RTAMT reference oracle (Python)
host/eval/             translation check on 20 real pump sentences
rules/                 rule files (occlusion_alarm, occlusion_stop, watchdog_alarm)
target/core/           portable C runtime and the monitor ABI
target/qnx/            QNX 8.0 resource manager, pump simulator main, watcher
tests/                 TypeScript, Python and C tests
probes/                day-1 probe programs for the QNX guest
scripts/qnx/           deploy, collect evidence, measure, demo scenes, record
video/                 the demo film (Remotion): footage/ is the take, take/ records it, clips/ holds earlier terminal recordings
submission/            YouTube and Devpost sheet, captions, thumbnails, gallery
media/                 chart data (CSV)
evidence/              results: host checks and the QNX guest runs
docs/                  research, design, build plan, runbook, probes, video, form
```

## Prior art

- **NASA FRET → Ogma → Copilot.** FRET turns structured English requirements
  into temporal logic; Ogma and Copilot generate runtime monitors in C from
  them. Rulesmith differs by starting from free-form sentences, by asking
  people to approve concrete timelines, and by running as a QNX resource
  manager. Details: [docs/research.md](docs/research.md) §3.
- **RTAMT** (BSD-3-Clause) is the Signal Temporal Logic monitoring library I
  compare against. I match its window rules exactly, as listed in
  [docs/research.md](docs/research.md) §6.

## License

Apache-2.0, see [LICENSE](LICENSE).

The 20 requirement sentences in `host/eval/translation_check/sentences.json`
are short quotations from two public documents and are not covered by this
license. Each keeps its own terms: the GIP infusion pump requirements (UPenn,
2009) state no license and are quoted briefly for evaluation; the Open PCA
Pump Requirements (Kansas State, 2020) are CC BY-SA 3.0. The full documents
are never committed; see [docs/research.md](docs/research.md) §4.
