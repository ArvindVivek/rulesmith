# Rulesmith

**Write a timing rule in plain English. Approve six example timelines. Get a
small, fixed-size C monitor that watches your device live on QNX.**

An entry in the Robotics & Medical category of the QNX Global Hackathon 2026.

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
   `/dev/rulesmith/<rule>`. A 1 ms timer steps it; device processes write
   values to it; watchers get a pulse when the verdict changes; every
   violation goes to the system log (slogger2).

No AI runs on the device.

## Status (2026-11-30)

Done on the Mac, and repeated under Linux (WSL2, gcc 15) on 2026-11-30 with the
same counts (`evidence/host-gate-windows-wsl.txt`), with real numbers:

| Part | Result |
|---|---|
| Parser, rule analysis, evaluators, timelines, mutation, AI client, translation check, RTAMT comparison, C generator, C runtime, pump simulator | written and tested |
| `make test` | typecheck clean; 75/75 TypeScript tests; 10/10 Python tests; 169/169 C runtime checks; 4064/4064 pump simulator checks |
| Demo rules | `occlusion_alarm`, `occlusion_stop`, `watchdog_alarm`: 6 of 6 timelines agree for each (`evidence/mutation.txt`) |
| `occlusion_alarm` size | looks ahead 1000 ticks (1000 ms); monitor state 1024 bytes |
| Mutation | 19 of 20, 16 of 16 and 16 of 16 small changes caught; the one survivor ("the eventually window starts one tick later") barely matters because the alarm stays on once raised |
| TypeScript evaluators vs RTAMT, 100 traces per rule | run by `make test`; no disagreements |
| TypeScript evaluators vs RTAMT, 10,000 traces per rule | 0 disagreements in 41.6 min: 58,527,008 instants for `occlusion_alarm`, 6,094,240 for `occlusion_stop`, 5,530,000 for `watchdog_alarm`, plus 10,000 random formulas (`evidence/diff-full.txt`) |
| Generated C vs the TypeScript streaming monitor | 1,212 traces, 772,020 ticks, every verdict the same (`make test`) |
| Live translation check, first attempt (2026-11-29), 20 real pump sentences, prompt `translate.v1` | **STOP: 3 of 20** usable with at most one edit; 10 were needed (`evidence/translation-check.txt`). 11 of the 17 failures were surface errors: rule names over 32 characters, a number written after the signal, a time with no unit |
| Live translation check, second attempt (2026-11-30), 20 **new** pump sentences, prompt `translate.v2` | **GO: 15 of 20** usable with at most one edit (11 as drafted, 4 with one edit); all 20 drafts passed every automatic check (`evidence/translation-check-v2.txt`). v2 states the three surface rules; the new sentences and their expected verdicts were committed before the run, and the prompt was not tuned on them. One run, same model and scoring. This is what the "plain English" line rests on; a person still approves the six timelines for every rule |

Written but not yet run (no QNX SDK on the Mac): the QNX layer in
`target/qnx/` (`rulesmithd`, the QNX `pumpsim` main, the `rswatch` watcher)
and the probes in `probes/`. Every QNX result (timer behavior, the pulse
demo, the slogger2 line) comes from a QNX 8.0 VMware guest on Windows; see
[docs/build-plan.md](docs/build-plan.md).

## For judges

| Criterion | Where to look |
|---|---|
| Technology | QNX layer design with every API and its 8.0 page: [docs/design.md](docs/design.md) §6. Evidence files in `evidence/` |
| Design | The six timelines and the plain status line; [docs/design.md](docs/design.md) §1 |
| Impact | Why timing rules in medical devices matter, with sources: [docs/research.md](docs/research.md) §1–2 |
| Innovation & AI | AI at design time only, checked by timelines, RTAMT and mutation: [docs/design.md](docs/design.md) §8–9 |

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
target/qnx/            QNX 8.0 resource manager (written, not yet compiled)
tests/                 TypeScript, Python and C tests
probes/                day-1 probe programs for the QNX guest (written, not yet run)
evidence/              results from the QNX runs
docs/                  research, design, build plan, runbook, probes, video, form
```

## Prior art

- **NASA FRET → Ogma → Copilot.** FRET turns structured English requirements
  into temporal logic; Ogma and Copilot generate runtime monitors in C from
  them. Rulesmith differs by starting from free-form sentences, by asking
  people to approve concrete timelines, and by running as a QNX resource
  manager. Details: [docs/research.md](docs/research.md) §3.
- **RTAMT** (BSD-3-Clause) is the Signal Temporal Logic monitoring library we
  compare against. We match its window rules exactly, as listed in
  [docs/research.md](docs/research.md) §6.

## License

Apache-2.0, see [LICENSE](LICENSE).

The 20 requirement sentences in `host/eval/translation_check/sentences.json`
are short quotations from two public documents and are not covered by this
license. Each keeps its own terms: the GIP infusion pump requirements (UPenn,
2009) state no license and are quoted briefly for evaluation; the Open PCA
Pump Requirements (Kansas State, 2020) are CC BY-SA 3.0. The full documents
are never committed; see [docs/research.md](docs/research.md) §4.
