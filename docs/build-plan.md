# Rulesmith build plan

32 tasks: 21 [MAC], 11 [WIN]. Done: 19 of 21 [MAC], 2 of 11 [WIN] (W-11 and
W-3). The two open [MAC] tasks are M-20 (edit the video, needs the
footage) and M-21 (submit).

## Status: resume here (2026-11-30, end of the first Windows session)

The Windows machine has no QNX SDP and no VMware guest yet, so this session
did only the work that needs neither. Everything below was run, not inferred,
unless it says so; details are in `evidence/host-gate-windows-wsl.txt`.

- **Host gate under Linux (WSL2 Ubuntu 26.04, gcc 15.2, official Node
  24.23, Python 3.12.16): green.** `make test` exits 0: typecheck clean,
  TS 81/81, Py 10/10, C 169/169 and 4064/4064. The Mac gate was 75 TS tests;
  6 were added today. Same differential counts as the Mac, and
  `make diff-full` (10,000 traces per rule) gave 0 disagreements with totals
  identical to the Mac's (`evidence/diff-full-wsl.txt`, 24.9 min).
- **Windows native (Node 22.11 with `--experimental-strip-types`, Python
  3.12.1): TS 76/81, Py 10/10, typecheck clean.** The 5 failures are the
  codegen tests that call a C compiler; this machine has no gcc, clang, cl
  or make outside WSL, so `make test-c` cannot run there. Build in WSL.
- **Three portability bugs found and fixed**: gcc 15 rejected the generated
  `#pragma STDC FP_CONTRACT OFF` under `-Werror` (now guarded, and
  `-ffp-contract=off` is passed; qcc is GCC, so `make qnx` would have hit
  this); a CRLF checkout broke the prompt loader (`.gitattributes` now forces
  LF); `emit` wrote a backslash path into generated C on Windows (now
  byte-identical on both hosts).
- **W-11 second attempt: GO, 15 of 20** (`evidence/translation-check-v2.txt`).
  The "plain English" line stays in the pitch; README, form and video script
  report both attempts.
- **Open, blocked on the owner installing QNX SDP 8.0 and VMware**: W-1, W-2,
  then W-4 to W-10 and W-12. Nothing in `target/qnx/` or `probes/` has been
  compiled yet. First thing to check at W-5: that qcc accepts
  `-ffp-contract=off` (inferred from qcc being GCC, not run).

To rerun the gate in WSL (as root, clone under `/srv/qnx/`, not `/mnt/c`):
`PATH=/srv/qnx/.node/current/bin:$PATH make test PYTHON_BOOT=/srv/qnx/.uv-python/cpython-3.12-linux-x86_64-gnu/bin/python3.12`.
Ubuntu's own Node 22 has no TypeScript support and its Python 3.14 is too new
for RTAMT 0.4.10, which is why both are installed under `/srv/qnx/`.

The deadline is **2026-12-15, 2:00 pm ET**. The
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

One trace count per place: `make test` compares with RTAMT on **100** traces
per rule; `make diff-full` on **10,000**, written to `evidence/diff-full.txt`.

| Check | Result |
|---|---|
| `make typecheck` | clean (`tsc --noEmit`) |
| `make test-ts` | 75/75 tests (81/81 in WSL on 2026-11-30, after 6 new tests) |
| `make test-py` | 10/10 tests |
| `make test-c` | 169/169 runtime checks, 4064/4064 pump simulator checks |
| `make diff-full` (10,000 traces per rule) | 0 disagreements, DONE in 41.6 min (2026-11-29; limits raised for a low-memory Mac) |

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
| M-7 | Translation check: 20 real pump sentences, automatic checks, mechanical GO/STOP score against committed expected verdicts | `host/eval/translation_check/*` (`expected.json` holds 2–3 hand-written timelines with verdicts per sentence); `tests/ts/translation_check.test.ts` | `make test-ts`: suite passes; fixture mode prints "2 of 20 usable with at most 1 edit ... STOP" (18 have no saved reply) |
| M-8 | RTAMT 0.4.10 oracle and the differential test | `host/oracle/rtamt_oracle.py`, `rtamt.ts`; `tests/ts/differential.test.ts`, `differential.ts`, `oracle.ts`, `diff_full.ts`; `tests/py/test_oracle.py` | `make test-py` passes; `make test-ts`: differential passes at 100 traces per rule. Oracle I/O goes through temp files, with a per-call time limit and progress lines |
| M-9 | C ABI and the portable runtime (no allocation, violation line ≤ 512 bytes) | `target/core/rs_monitor.h`, `rs_runtime.h`, `rs_runtime.c`; `tests/c/test_runtime.c` | `make test-c`: 169/169 runtime checks |
| M-10 | Makefile and the Mac gate | `Makefile`, `package.json`, `.gitignore`, `LICENSE` | `make test`: all four steps pass |
| M-12 | C emitter: IR to `rs_<rule>.c` plus `rs_rules.c` (design.md §7), a `rulesmith emit` command, and a C-vs-TS comparison that compiles the generated monitors and replays traces | `host/rulesmith/src/codegen.ts`, `cli.ts`; `tests/ts/codegen.test.ts` (runs inside `make test-ts`); `tests/c/replay_main.c`; `target/core/rs_rules.h`; `Makefile` (`gen`) | `make gen` writes `build/gen/` for every `rules/*.json`; the files build with `cc -std=c11 -Wall -Wextra -Werror`; the C agrees with `online.ts` at every tick on 100 traces per rule plus 304 formulas × 3 traces (772,020 ticks) |
| M-13 | Download the two requirement corpora into the gitignored `corpora/` | `host/eval/fetch_corpora.ts`; `tests/ts/fetch_corpora.test.ts` | `node --no-warnings host/eval/fetch_corpora.ts` writes both files and checks each sha256; `git status --short` shows nothing under `corpora/` |
| M-14 | Pump simulator logic as portable C, and a Mac harness that drives the generated monitor in-process | `target/core/pumpsim/pumpsim.h`, `pumpsim.c`; `tests/c/test_pumpsim.c`; `Makefile` | `make test-c`: 4064/4064 pumpsim checks; healthy and on-time runs never break the rule; "alarm missing" and "alarm late" first break at step tick 8058 (instant 7058, the first high reading at tick 5058 + 2000) |
| M-15 | `rulesmithd` resource manager source, against design.md §6; Makefile `qnx` target links `-lslog2` and compiles `build/gen/*.c` | `target/qnx/rs_resmgr.c`, `rs_dcmd.h`, `rs_qnx_platform.c`, `rs_qnx_platform.h`; `Makefile`; `target/qnx/README.md` | Mac: `make test` still passes (this folder is not compiled on the Mac); every QNX-specific name used appears in design.md §6.7. Real build check is W-5 |
| M-16 | `rswatch` (ionotify client that prints verdict changes) and the QNX `pumpsim` main | `target/qnx/rswatch.c`, `target/qnx/pumpsim_main.c`; `Makefile` (three binaries) | Same as M-15; `make qnx` builds `rulesmithd`, `pumpsim` and `rswatch`; flags match windows-runbook.md step 9 |
| M-17 | Day-1 probe programs for P3–P7 | `probes/p3_hello.c`, `p4_attach.c`, `p5_timer.c`, `p6_notify.c`, `p7_slog.c`; `probes/Makefile` | Each file uses only calls listed in design.md §6.7; `make -C probes` is the build line in day1-probes.md |
| M-18 | Demo rule set: `occlusion_alarm` plus `occlusion_stop` (s04) and `watchdog_alarm` (s09), each with six approved timelines | `rules/*.json`; `evidence/mutation.txt` | `cli.ts check`: 6 of 6 "ok" for each; `cli.ts mutate`: 19 of 20, 16 of 16, 16 of 16 (in `evidence/mutation.txt`) |
| M-19 | Doc updates: README status, design.md §6.7 rows from the code, §7–8, form and video wording | `README.md`, `docs/*.md` | Every number in README matches a file in `evidence/` or a command output; `grep -riE "verifie[d]" README.md docs/` returns nothing (the bracket keeps the pattern from matching itself) |
| M-11 | Full comparison against RTAMT, 10,000 traces per rule | `evidence/diff-full.txt` | Done 2026-11-29: `make diff-full` exited 0; TOTAL lines show 0 disagreements for all four checks, then DONE (41.6 min). Numbers are in the README and design.md §8 |

### Open

**Next step:** M-20 once the W-12 footage exists. The pitch keeps "plain English": the second W-11 attempt was GO (see W-11 below).

| ID | Goal | Files | Acceptance check |
|---|---|---|---|
| M-20 | Edit the video from the W-12 footage (moved from [WIN]: only capture needs the VM) | `docs/video-script.md` (final numbers) | Under 3:00; narration matches the script; every number on screen matches `evidence/` |
| M-21 | Submit on Devpost (moved from [WIN]: browser only) | `docs/submission-form.md` (final text) | Submission page shows "Submitted" before 2:00 pm ET on 2026-12-15 |

## [WIN] tasks

W-11 and W-3 are done. The rest wait for QNX SDP 8.0 and the VMware guest (W-1, W-2), which the owner installs by hand; the order is in the runbook, starting at W-1.

| ID | Goal | Files | Acceptance check |
|---|---|---|---|
| W-11 | **Day 0, first hour.** Live translation check; needs only Node and the key, no VM | `host/eval/translation_check/out/` (gitignored), `evidence/translation-check.txt` | `RULESMITH_AI=record` run completes for 20 sentences and prints GO (at least 10 of 20 usable with at most one edit, scored against `expected.json`). STOP means the English-input claim is cut from the pitch that evening. **Done 2026-11-29 on the Mac: STOP, 3 of 20** (`evidence/translation-check.txt`). **Second attempt 2026-11-30 on Windows: GO, 15 of 20** (11 as drafted, 4 with one edit) with prompt `translate.v2` on 20 new sentences (`sentences.v2.json`, `expected.v2.json`, committed before the run); 20 model calls, `claude-opus-5-5` (`evidence/translation-check-v2.txt`). README, form and video script report both attempts and keep the English-input claim |
| W-1 | **Day 0.** Install QNX SDP 8.0 and its license through the QNX Software Center (shared with the other entries) | none in the repo (keys and SDK stay outside it) | `qcc -V` lists `gcc_ntox86_64`; `git -C <repo> status --short` shows no SDK or license files |
| W-2 | **Day 0.** Build and boot the shared QNX 8.0 x86_64 VMware guest, with network and ssh | none in the repo | `ssh root@<guest-ip> uname -a` prints a QNX 8.0 line (probe P2) |
| W-3 | Only if building from Git Bash on the Windows host, not in WSL2: install Git, Node 23+, Python 3.12; `npm ci`; run the Mac gate | none | `make test` gives the same counts as the Mac (probe P8). **Done 2026-11-30 in WSL2 instead of Git Bash**: `make test` exits 0 with TS 81/81, Py 10/10, C 169/169 and 4064/4064. Native Windows has no C compiler: TS 76/81, Py 10/10 (`evidence/host-gate-windows-wsl.txt`) |
| W-4 | Run day-1 probes P1–P8 (Day 0 if time allows) and write the results | `evidence/day1-probes.txt` | All marked PASS, or a STOP decision written down per day1-probes.md |
| W-5 | `make qnx` builds `rulesmithd`, `pumpsim`, `rswatch` with `-lslog2` | `Makefile` fixes only, if needed | `make qnx` exits 0; `file build/qnx/rulesmithd` reports an x86-64 ELF |
| W-6 | Copy the build to the guest | none | `scp build/qnx/* root@<guest-ip>:/tmp/rs/` succeeds; `ssh root@<guest-ip> ls /tmp/rs` lists three files |
| W-7 | `rulesmithd` serves `/dev/rulesmith/occlusion_alarm` | none | On the guest: `cat /dev/rulesmith/occlusion_alarm` prints `rule=occlusion_alarm verdict=...`; `echo "pressure=5" > /dev/rulesmith/occlusion_alarm` succeeds; `echo "nope=1" > ...` fails with "Invalid argument" |
| W-8 | Measure 1 kHz timer behavior, idle and under load, against our own bound | `evidence/timer-jitter.txt` | File holds min, mean, p99 and max interval over 60,000 ticks, both cases, plus `overruns=` from the status line. Report it against our bound (a step is late only if it misses the next 1 ms tick, counted as an overrun), not as a bare QNX timing number, and say "VMware guest" next to the first number |
| W-9 | Pulse demo: `rswatch` prints every verdict change | `evidence/rswatch.txt` | With `pumpsim --fault alarm-missing` running, `rswatch` prints `PENDING -> SAT` at start, then `SAT -> VIOL` about 3 s after the fault begins (the 2 s hold, then the 1 s deadline must run out before the verdict is final) |
| W-10 | `slog2info` shows the violation line | `evidence/slog2info.txt` | `slog2info \| grep "rule occlusion_alarm broken at tick"` prints a line with the window and the recent inputs |
| W-12 | Record the video footage on the guest | raw footage outside the repo | Every shot in `docs/video-script.md` captured; editing is M-20 |

## Schedule (planned backward from the deadline)

| Date (2026) | Work | Latest-safe rule |
|---|---|---|
| Dec 15 | M-21 submit by 12:00 pm ET | Two hours of buffer before 2:00 pm |
| Dec 14 | M-20 edit, captions, upload; final numbers; form text final | Video uploaded and playable by end of day |
| Dec 12–13 | W-12 record; reshoot anything weak | All evidence files exist before recording |
| Dec 8–11 | W-5 to W-10 | `rulesmithd` running by end of Dec 9 |
| Day 0 (first day with QNX SDP and the guest, by Dec 5) | W-1, W-2, W-4 (W-3 and W-11 done 2026-11-30) | Probes P1 to P7 answered |
| Nov 28 – Dec 4 | M-11 to M-19 on the Mac | Done |

If the Windows phase starts earlier, keep the order and pull the dates in.
If it starts later than Dec 5, drop the idle-vs-load split in W-8 and show
only `occlusion_alarm` on the guest, in that order.

## Known gaps

- Nothing in `target/qnx/` or `probes/` has been compiled: there is no QNX SDK
  on the Mac. Every call is checked against its 8.0 page in design.md §6.7;
  W-5 and probe P3 are the first real compile.
- Open questions about the QNX code, each answered on the guest: whether
  `iofunc_notify` sets `ctp->iov` for its reply; whether the 8.0 read64 and
  notify64 messages need their own handlers; how two watchers on one rule
  behave; whether the timer's pulse event must be registered with
  `MsgRegisterEvent`; and whether `instant = tick − 1 − D` in the status line
  matches the tick the monitor reports.
- The Makefile assumes a POSIX shell, `make`, a C compiler and
  `.venv/bin/python`. Under WSL2 this holds and is where the build runs. On
  native Windows there is no `make` or compiler; the TS and Python suites run
  by hand with `RULESMITH_PYTHON=.venv/Scripts/python.exe` and, on Node 22,
  `--experimental-strip-types`.
- `-ffp-contract=off` was added to the QNX flags on 2026-11-30 and has not
  been tried with qcc.
- The translation check's expected verdicts were written by the same author
  as the rules and timelines, so GO is a mechanical check of the drafts
  against those verdicts, not an independent review. In the second attempt
  one of the 15 (t14) passes by the mechanical rule but not by meaning, and
  v2 was not run on the first 20 sentences.
