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
4. **Checks.** The monitor is compared against RTAMT, an independent
   reference tool, on 10,000 random traces per rule. Small changes to the rule
   are run against the timelines to see whether the examples would notice.
5. **On QNX 8.0.** `rulesmithd` is a resource manager: each rule is a file at
   `/dev/rulesmith/<rule>`. A 1 ms timer steps it; device processes write
   values to it; watchers get a pulse when the verdict changes; every
   violation goes to the system log (slogger2).

No AI runs on the device.

## Status (2026-11-28)

Done on the Mac, with real numbers:

| Part | Result |
|---|---|
| Parser, rule analysis, evaluators, timelines, mutation, AI client, translation check, RTAMT comparison, C runtime | written and tested |
| `make test` | typecheck clean; 50/50 TypeScript tests; 8/8 Python tests; 169/169 C checks |
| `occlusion_alarm` timelines | 6 of 6 agree with the rule; the three failing ones first break at tick 3000 |
| `occlusion_alarm` size | looks ahead 1000 ticks (1000 ms); monitor state 1024 bytes |
| Mutation | 19 of 20 small changes caught; the survivor ("the eventually window starts one tick later") barely matters because the alarm stays on once raised |
| RTAMT comparison, 200 traces per rule | no disagreements; 1,176,121 instants compared for `occlusion_alarm` |
| RTAMT comparison, 10,000 traces per rule | running; results go to `evidence/diff-full.txt` |

Planned, not done yet ([docs/build-plan.md](docs/build-plan.md)):

- the C generator and its comparison with the TypeScript monitor;
- the QNX layer: `rulesmithd`, the `pumpsim` pump simulator and the
  `rswatch` watcher;
- every QNX result: timer jitter, the pulse demo, the slogger2 line, and the
  live translation check on 20 real pump sentences. These run on Windows
  with a QNX 8.0 guest; their numbers will be filled from `evidence/`.

## For judges

| Criterion | Where to look |
|---|---|
| Technology | QNX layer design with every API and its 8.0 page: [docs/design.md](docs/design.md) §6. Evidence files in `evidence/` |
| Design | The six timelines and the plain status line; [docs/design.md](docs/design.md) §1 |
| Impact | Why timing rules in medical devices matter, with sources: [docs/research.md](docs/research.md) §1–2 |
| Innovation & AI | AI at design time only, checked by timelines, RTAMT and mutation: [docs/design.md](docs/design.md) §8–9 |

## Quickstart (macOS)

Needs Node 23.6 or newer, Python 3.12 and a C compiler.

```
make test
node --no-warnings host/rulesmith/src/cli.ts check rules/occlusion_alarm.json
node --no-warnings host/rulesmith/src/cli.ts mutate rules/occlusion_alarm.json
```

`make test` creates `.venv/`, installs RTAMT 0.4.10 there and runs every Mac
check. It needs no API key: the AI client replays saved replies by default.
`make diff-full` runs the full 10,000-trace comparison (about 35 minutes).

Running on QNX: [docs/windows-runbook.md](docs/windows-runbook.md).

## Repository layout

```
host/rulesmith/src/    parser, analysis, evaluators, timelines, mutation, AI client, CLI
host/rulesmith/prompts/  the versioned AI prompt
host/rulesmith/fixtures/ saved AI replies used by tests
host/oracle/           RTAMT reference oracle (Python)
host/eval/             translation check on 20 real pump sentences
rules/                 rule files (occlusion_alarm.json)
target/core/           portable C runtime and the monitor ABI
target/qnx/            QNX 8.0 resource manager (planned)
tests/                 TypeScript, Python and C tests
probes/                day-1 probe programs for the QNX guest (planned)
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
