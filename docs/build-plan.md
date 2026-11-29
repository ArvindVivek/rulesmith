# Rulesmith build plan

32 tasks: 19 [MAC], 13 [WIN]. Done: 10 of 19 [MAC], 0 of 13 [WIN].

Status as of 2026-11-28. The deadline is **2026-12-15, 2:00 pm ET**. The
contracts these tasks build against are in [design.md](design.md); the need,
prior art and QNX 8.0 facts are in [research.md](research.md). Windows
commands are in [windows-runbook.md](windows-runbook.md), and the kill checks
are in [day1-probes.md](day1-probes.md).

Every task has a tag, a goal, the files it touches and an acceptance check:
a command and the result it must give. A task is done only when its check
gives that result. All [MAC] checks run from the repo root on macOS. All [WIN]
checks run on the Windows host in the shell set up by the runbook, or on the
QNX guest where it says so.

## Mac gate (today)

| Check | Result |
|---|---|
| `make typecheck` | clean |
| `make test-ts` | 50/50 |
| `make test-py` | 8/8 |
| `make test-c` | 169/169 |
| `make diff-full` (10,000 traces per rule) | running, output to `evidence/diff-full.txt` |

## [MAC] tasks

### Done

| ID | Goal | Files | Acceptance check |
|---|---|---|---|
| M-1 | Parse the rule language and lower it to the IR (design.md §2–3) | `host/rulesmith/src/parse.ts`, `spec.ts`, `ir.ts`; `tests/ts/parse.test.ts`, `spec.test.ts` | `make test-ts`: parse and spec suites pass |
| M-2 | Compute look-ahead and memory per node, and refuse rules over 1 MiB (design.md §4) | `analyze.ts`; `tests/ts/analyze.test.ts` | `make test-ts`: analyze suite passes; `cli.ts check` prints "looks ahead 1000 ticks (1000 ms), monitor state 1024 bytes" for `occlusion_alarm` |
| M-3 | Offline evaluator and streaming monitor with bounded queues (until pops before it pushes) | `evaluate.ts`, `online.ts`; `tests/ts/evaluate.test.ts`, `online.test.ts` | `make test-ts`: peak queue ≤ capacity on 400 random formulas |
| M-4 | Render and check the six example timelines | `timeline.ts`; `tests/ts/timeline.test.ts`; `rules/occlusion_alarm.json` | `cli.ts check rules/occlusion_alarm.json`: 6 of 6 "ok"; f1–f3 first broken at tick 3000 |
| M-5 | Mutation check against the approved timelines | `mutate.ts` | `cli.ts mutate rules/occlusion_alarm.json`: "19 of 20 small changes ... are caught"; survivor named |
| M-6 | AI client with saved-reply, live and record modes; prompt in a versioned file | `host/rulesmith/src/ai/*`, `translate.ts`; `tests/ts/ai_client.test.ts` | `make test-ts`: ai_client suite passes with no key set |
| M-7 | Translation check: 20 real pump sentences, automatic checks, review sheet, GO/STOP score | `host/eval/translation_check/*`; `tests/ts/translation_check.test.ts` | `make test-ts`: suite passes; fixture mode passes 2 and skips 18 |
| M-8 | RTAMT 0.4.10 oracle and the differential test | `host/oracle/rtamt_oracle.py`, `rtamt.ts`; `tests/ts/differential.test.ts`, `tests/py/test_oracle.py` | `make test-py`: 8/8; `make test-ts`: differential passes at 100 traces |
| M-9 | C ABI and the portable runtime (no allocation, violation line ≤ 512 bytes) | `target/core/rs_monitor.h`, `rs_runtime.h`, `rs_runtime.c`; `tests/c/test_runtime.c` | `make test-c`: 169/169 |
| M-10 | Makefile and the Mac gate | `Makefile`, `package.json`, `.gitignore`, `LICENSE` | `make test`: all four steps pass |

### In progress

| ID | Goal | Files | Acceptance check |
|---|---|---|---|
| M-11 | Full comparison against RTAMT, 10,000 traces per rule | `evidence/diff-full.txt` | `make diff-full` exits 0; the file shows every suite passing and the instants compared per rule. Copy those numbers into the README and the video script |

### To do

| ID | Goal | Files | Acceptance check |
|---|---|---|---|
| M-12 | C emitter: IR to `rs_<rule>.c` plus `rs_rules.c` (design.md §7), a `rulesmith emit` command, and a C-vs-TS differential that compiles the generated monitor on the Mac and replays the same traces | `host/rulesmith/src/codegen.ts`, `cli.ts`; `tests/ts/codegen.test.ts`; `tests/c/replay_main.c`; `Makefile` (`test-gen` added to `test`) | `make test` passes; `node --no-warnings host/rulesmith/src/cli.ts emit rules/occlusion_alarm.json --out build/gen` writes two files that build with `cc -std=c11 -Wall -Wextra -Werror`; generated C agrees with `online.ts` at every instant on 100 traces per rule |
| M-13 | Download the two requirement corpora into the gitignored `corpora/` | `host/eval/fetch_corpora.ts`; `.gitignore` | `node --no-warnings host/eval/fetch_corpora.ts` writes `corpora/gip/` and `corpora/openpca/`; `git status --short` shows nothing under `corpora/` |
| M-14 | Pump simulator logic as portable C: a pressure ramp, an occlusion fault on command, and an alarm that is late or missing on command; a Mac harness that drives the generated monitor in-process | `target/core/pumpsim/pumpsim.h`, `pumpsim.c`; `tests/c/test_pumpsim.c`; `Makefile` | `make test-c`: new pumpsim checks pass; the harness reports SAT for a healthy run and VIOL at the expected tick for "alarm missing" |
| M-15 | `rulesmithd` resource manager source, against design.md §6 exactly; Makefile `qnx` target links `-lslog2` and compiles `build/gen/*.c` | `target/qnx/rs_resmgr.c`, `rs_dcmd.h`, `rs_qnx_platform.c`; `Makefile`; `target/qnx/README.md` | Mac: `make test` still passes (this folder is not compiled on the Mac); every QNX call used appears in design.md §6.7 (`grep` each name). Real build check is W-5 |
| M-16 | `rswatch` (ionotify client that prints verdict changes) and the QNX `pumpsim` main (writes `pressure` and `alarm` to the device) | `target/qnx/rswatch.c`, `target/qnx/pumpsim_main.c`; `Makefile` (three binaries) | Same as M-15; `make qnx` is set to build `rulesmithd`, `pumpsim` and `rswatch`; command-line flags match windows-runbook.md step 9 (`rulesmithd -p`, `pumpsim --rule --fault --at --for`, `rswatch <path>`) |
| M-17 | Day-1 probe programs for P3–P7 | `probes/p3_hello.c`, `p4_attach.c`, `p5_timer.c`, `p6_notify.c`, `p7_slog.c`; `probes/Makefile` | Each file uses only calls listed in design.md §6.7; `make -C probes` is the build line in day1-probes.md |
| M-18 | Demo rule set: `occlusion_alarm` plus two more pump rules from the translation sentences (s04, s09), each with six approved timelines | `rules/*.json` | `cli.ts check` gives 6 of 6 "ok" for each; `cli.ts mutate` result recorded per rule; `make test` passes |
| M-19 | Doc updates: README status, design.md §6 notes from the code, §7 file names, video and form numbers from evidence | `README.md`, `docs/*.md` | Every number in README matches a file in `evidence/` or a command output; `grep -riE "verifie[d]" README.md docs/` returns nothing (the bracket keeps the pattern from matching itself) |

## [WIN] tasks

None are done. Each one names the probe that must pass first.

| ID | Goal | Files | Acceptance check |
|---|---|---|---|
| W-1 | Install QNX SDP 8.0 and its license through the QNX Software Center | none in the repo (keys and SDK stay outside it) | `qcc -V` in the SDP shell lists `gcc_ntox86_64`; `git -C <repo> status --short` shows no SDK or license files |
| W-2 | Build and boot the QNX 8.0 x86_64 VMware guest, with network and ssh | none in the repo | `ssh root@<guest-ip> uname -a` prints a QNX 8.0 line (probe P2) |
| W-3 | Install Git, Node 23+, Python 3.12; `npm ci`; run the Mac gate on Windows | none | `make test` in the runbook shell gives the same counts as the Mac (probe P8) |
| W-4 | Run day-1 probes P1–P8 and write the results | `evidence/day1-probes.txt` | All eight marked PASS, or a STOP decision written down per day1-probes.md |
| W-5 | `make qnx` builds `rulesmithd`, `pumpsim`, `rswatch` with `-lslog2` | `Makefile` fixes only, if needed | `make qnx` exits 0; `file build/qnx/rulesmithd` (Git Bash) reports an x86-64 ELF |
| W-6 | Copy the build to the guest | none | `scp build/qnx/* root@<guest-ip>:/tmp/rs/` succeeds; `ssh root@<guest-ip> ls /tmp/rs` lists three files |
| W-7 | `rulesmithd` serves `/dev/rulesmith/occlusion_alarm` | none | On the guest: `cat /dev/rulesmith/occlusion_alarm` prints `rule=occlusion_alarm verdict=...`; `echo "pressure=5" > /dev/rulesmith/occlusion_alarm` succeeds; `echo "nope=1" > ...` fails with "Invalid argument" |
| W-8 | Measure 1 kHz timer jitter, idle and under load | `evidence/timer-jitter.txt` | File holds min, mean, p99 and max interval over 60,000 ticks, both cases, plus `overruns=` from the status line. That number goes in the README |
| W-9 | Pulse demo: `rswatch` prints every verdict change | `evidence/rswatch.txt` | With `pumpsim --fault alarm-missing` running, `rswatch` prints `PENDING -> SAT` at start, then `SAT -> VIOL` about 3 s after the fault begins (the 2 s hold, then the 1 s deadline must run out before the verdict is final) |
| W-10 | `slog2info` shows the violation line | `evidence/slog2info.txt` | `slog2info \| grep "rule occlusion_alarm broken at tick"` prints a line with the window and the recent inputs |
| W-11 | Live translation check | `host/eval/translation_check/out/` (gitignored), `evidence/translation-check.txt` | `RULESMITH_AI=record` run completes for 20 sentences; after review, `--score` prints GO (at least 10 of 20 usable with at most one edit). STOP means the English-input claim is cut from the pitch |
| W-12 | Record and edit the video | `docs/video-script.md` (final numbers) | Under 3:00; narration matches the script; every number on screen matches `evidence/` |
| W-13 | Submit on Devpost | `docs/submission-form.md` (final text) | Submission page shows "Submitted" before 2:00 pm ET on 2026-12-15 |

## Schedule (planned backward from the deadline)

| Date (2026) | Work | Latest-safe rule |
|---|---|---|
| Dec 15 | W-13 submit by 12:00 pm ET | Two hours of buffer before 2:00 pm |
| Dec 14 | W-12 edit, captions, upload; M-19 final numbers; form text final | Video uploaded and playable by end of day |
| Dec 12–13 | W-12 record; reshoot anything weak | All evidence files exist before recording |
| Dec 10–11 | W-9, W-10, W-11 | W-11 result decides the pitch; do it no later than Dec 11 |
| Dec 8–9 | W-5, W-6, W-7, W-8 | `rulesmithd` running by end of Dec 9 |
| Dec 5–7 | W-1, W-2, W-3, W-4 (probes) | Every probe run by end of Dec 7; any STOP is handled that day |
| Nov 28 – Dec 4 | M-11 to M-19 on the Mac | M-12, M-15, M-16, M-17 must be done before the Windows phase starts |

If the Windows phase starts earlier, keep the order and pull the dates in.
If it starts later than Dec 5, cut M-18 to `occlusion_alarm` only and drop
the idle-vs-load split in W-8, in that order.

## Known gaps

- The `qnx` target in `Makefile` does not yet link `-lslog2` or compile the
  generated sources; M-15 and M-16 fix it, and W-5 proves it.
- `host/eval/translation_check/sentences.json` refers to
  `host/eval/fetch_corpora.ts`, which M-13 writes.
- Three QNX signatures in design.md §6.7 (`iofunc_read_verify`,
  `iofunc_write_verify`, `MsgReceivePulse`) are not yet confirmed against
  their 8.0 pages; probes P4 and P6 compile code that uses them.
- The Makefile assumes a POSIX shell and `.venv/bin/python`. On Windows the
  venv puts Python at `.venv/Scripts/python.exe`; the runbook overrides `PY`
  on the command line. Check on day 1 (probe P8).
