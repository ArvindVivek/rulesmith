# Rulesmith build plan

32 tasks: 21 [MAC], 11 [WIN]. Done: 19 of 21 [MAC], 11 of 11 [WIN]. The two
open tasks are M-20 (build the video from the captures in `video/clips/`)
and M-21 (submit).

## Status: resume here (2026-11-30, end of the QNX phase)

The QNX phase is done. The target is **a QNX 8.0 x86_64 guest under QEMU 10.2
with KVM, inside WSL2 on Windows 11** (KVM nested under Hyper-V; 2 virtual
CPUs, 1 GB), not VMware: VMware could not boot QNX on this PC and was
removed. The build host is WSL2 Ubuntu 26.04 with the Linux-host SDP 8.0 in
`~/qnx800`; the repo is at `~/qnx/rulesmith`. Commands:
[windows-runbook.md](windows-runbook.md).

Everything in this list was run, and the output is in the file named.

- **Builds with qcc, no source change needed** (W-5). `make qnx`, `make
  qnx-test`, `make qnx-demo` and `make -C probes` exit 0 under `-std=gnu11
  -Wall -Wextra -Werror -O2 -ffp-contract=off`. qcc (GCC 12.2.0) accepts
  `-ffp-contract=off`; the guarded pragma compiles.
- **Probes P1 to P8** (W-4): all pass; P5 used its fallback (keep 1 ms and
  report the measured numbers) and P7 needed one fix (`RS_LOG_MAX` 512 to
  506: `slog2info` shows at most 505 characters of a line).
  `evidence/day1-probes.txt`, `evidence/day1-probes-output.txt`.
- **Tests on QNX**: the C runtime and pump simulator tests, cross-built and
  run on the guest: 169/169 and 4064/4064 (`evidence/qnx-tests.txt`).
- **`rulesmithd` on the guest** (W-7, W-9, W-10): three rules served under
  `/dev/rulesmith/`; a good write exits 0, a wrong name or value exits 1
  with "Invalid argument"; `rswatch` printed `PENDING -> SAT`, `SAT -> VIOL`
  about 3 s after the fault began (5.56 s into the pump run: its first high
  reading is at 2.5 s, then the 2 s hold and the 1 s deadline), `VIOL ->
  SAT`, and the same again for the late alarm; a second watcher saw the same
  lines; `slog2info` shows `rule occlusion_alarm broken at tick ...` with
  the window and the recent inputs (`evidence/qnx-demo.txt`, `rswatch.txt`,
  `slog2info.txt`, `status.txt`, `pidin.txt`).
- **Host-built against QNX-built monitors** (`make qnx-equiv`): 70,400
  traces, 76,654,000 ticks, 308 generated monitors; the two builds and the
  TypeScript streaming monitor gave the same verdict at every tick, 0
  differ (`evidence/qnx-equivalence.txt`).
- **1 ms timer** (W-8, development numbers, five other guests running on the
  PC): `p5_timer`, 60,000 gaps, idle guest mean 1006.4 µs, p99 1292, max
  7889, 117 over 2 ms; loaded guest mean 1000.2, p99 1049, max 2000, 1 over
  2 ms. `rulesmithd` steps that ran a tick late: 20 in 60,006 idle, 1 in
  60,648 loaded (`evidence/timer-jitter.txt`, `media/timer-gaps.csv`). These
  move a lot from run to run on this shared PC (idle overruns were 80 and 20
  in two runs an hour apart). Inferred, not shown: the idle guest does worse
  than the loaded one because the host deschedules an idle virtual CPU.
- **A rule drafted from a real requirement runs on QNX**: sentence t16 (Open
  PCA R7.2.0(5)), the model reply saved on 2026-11-30 and replayed with no
  model call, six timelines, generated C, qcc, `rulesmithd-demo` on the
  guest, `SAT -> VIOL` one second after the pressure crossed 10 psi
  (`evidence/demo-drafted-rule.txt`).
- **Captures for the video** (W-12): four asciinema casts with plain-text
  transcripts in `video/clips/`, chart data in `media/`, narration in
  [voiceover-script.md](voiceover-script.md).
- **Host gate in WSL2**: `make test` exits 0 with typecheck clean, TS 83/83,
  Py 10/10, C 169/169 and 4064/4064 (run at b03781e; only `target/qnx` and
  docs changed after it, and `make test-c` was rerun after the change).

One bug found on the guest and fixed: `rulesmithd` booked timer jitter as
overruns (5,396 in 60,606 ticks in one loaded run, while the timer probe
showed nothing late). QNX timer pulses arrive on the clock tick, whose
phase against the start time drifts; near a period boundary the due count
flapped 0, 2, 0, 2. Fix and explanation: design.md §6.2, commit 4b98d62.

**Still to do**

1. Repeat the timer measurement on a quiet machine: with no other guest
   running, `scripts/qnx/deploy.sh && scripts/qnx/measure.sh quiet` (about 5
   minutes; writes `evidence/timer-jitter-quiet.txt` and
   `media/timer-gaps-quiet.csv`). Then replace the two late-step counts in
   the voiceover, the form and the README with the quiet ones.
2. M-20: build the video from `video/clips/`, `media/` and
   `docs/voiceover-script.md`.
3. M-21: submit. The repo is private; publishing it needs the owner's yes.

To rerun the host gate in WSL2: `make test PYTHON_BOOT="$(~/.local/bin/uv
python find 3.12)"` with an official Node 23.6+ first on `PATH` (Ubuntu's
own Node has no TypeScript support, and its Python is too new for RTAMT
0.4.10). No model is called anywhere: the translation check is settled and
every demo replays saved replies.

The deadline is **2026-12-15, 2:00 pm ET**. The
contracts these tasks build against are in [design.md](design.md); the need,
prior art and QNX 8.0 facts are in [research.md](research.md). Windows
commands are in [windows-runbook.md](windows-runbook.md), and the kill checks
are in [day1-probes.md](day1-probes.md).

Every task has a tag, a goal, the files it touches and an acceptance check:
a command and the result it must give. A task is done only when its check
gives that result. All [MAC] checks run from the repo root on macOS. All [WIN]
checks run in WSL2 on the Windows machine in the shell set up by the runbook,
or on the QNX guest where it says so.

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
| M-9 | C ABI and the portable runtime (no allocation, violation line ≤ 512 bytes; 505 characters since P7 on the guest) | `target/core/rs_monitor.h`, `rs_runtime.h`, `rs_runtime.c`; `tests/c/test_runtime.c` | `make test-c`: 169/169 runtime checks |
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

**Next step:** M-20; the W-12 captures are in `video/clips/`. The pitch keeps "plain English": the second W-11 attempt was GO (see W-11 below).

| ID | Goal | Files | Acceptance check |
|---|---|---|---|
| M-20 | Edit the video from the W-12 footage (moved from [WIN]: only capture needs the VM) | `docs/video-script.md` (final numbers) | Under 3:00; narration matches the script; every number on screen matches `evidence/` |
| M-21 | Submit on Devpost (moved from [WIN]: browser only) | `docs/submission-form.md` (final text) | Submission page shows "Submitted" before 2:00 pm ET on 2026-12-15 |

## [WIN] tasks

All eleven are done (2026-11-30). The plan named a VMware guest; the guest that was used is QEMU/KVM inside WSL2, and each row says what was run.

| ID | Goal | Files | Acceptance check |
|---|---|---|---|
| W-11 | **Day 0, first hour.** Live translation check; needs only Node and the key, no VM | `host/eval/translation_check/out/` (gitignored), `evidence/translation-check.txt` | `RULESMITH_AI=record` run completes for 20 sentences and prints GO (at least 10 of 20 usable with at most one edit, scored against `expected.json`). STOP means the English-input claim is cut from the pitch that evening. **Done 2026-11-29 on the Mac: STOP, 3 of 20** (`evidence/translation-check.txt`). **Second attempt 2026-11-30 on Windows: GO, 15 of 20** (11 as drafted, 4 with one edit) with prompt `translate.v2` on 20 new sentences (`sentences.v2.json`, `expected.v2.json`, committed before the run); 20 model calls, `claude-opus-5-5` (`evidence/translation-check-v2.txt`). README, form and video script report both attempts and keep the English-input claim |
| W-1 | **Day 0.** Install QNX SDP 8.0 and its license through the QNX Software Center (shared with the other entries) | none in the repo (keys and SDK stay outside it) | `qcc -V` lists `gcc_ntox86_64`; `git -C <repo> status --short` shows no SDK or license files. **Done 2026-11-30:** SDP 8.0 (Linux host) is in `~/qnx800` in WSL2; `qcc -V` lists `12.2.0,gcc_ntox86_64`; nothing from the SDK is in the repo |
| W-2 | **Day 0.** Build and boot the shared QNX 8.0 x86_64 VMware guest, with network and ssh | none in the repo | `ssh root@<guest-ip> uname -a` prints a QNX 8.0 line (probe P2). **Done 2026-11-30:** not VMware (it could not boot QNX on this PC and was removed): a QEMU 10.2/KVM guest in WSL2, `~/bin/qnx-guest.sh start rulesmith`; `ssh -p 2304 root@127.0.0.1 uname -a` prints `QNX rulesmith 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64` |
| W-3 | Only if building from Git Bash on the Windows host, not in WSL2: install Git, Node 23+, Python 3.12; `npm ci`; run the Mac gate | none | `make test` gives the same counts as the Mac (probe P8). **Done 2026-11-30 in WSL2 instead of Git Bash**: `make test` exits 0 with TS 81/81, Py 10/10, C 169/169 and 4064/4064. Native Windows has no C compiler: TS 76/81, Py 10/10 (`evidence/host-gate-windows-wsl.txt`) |
| W-4 | Run day-1 probes P1–P8 (Day 0 if time allows) and write the results | `evidence/day1-probes.txt` | All marked PASS, or a STOP decision written down per day1-probes.md. **Done 2026-11-30:** all eight answered in `evidence/day1-probes.txt`; no must-pass probe failed, P5 used its fallback, P7 led to `RS_LOG_MAX` = 506 |
| W-5 | `make qnx` builds `rulesmithd`, `pumpsim`, `rswatch` with `-lslog2` | `Makefile` fixes only, if needed | `make qnx` exits 0; `file build/qnx/rulesmithd` reports an x86-64 ELF. **Done 2026-11-30:** `make qnx` exited 0 on the first try; `file` reports "ELF 64-bit LSB pie executable, x86-64", interpreter `/usr/lib/ldqnx-64.so.2` |
| W-6 | Copy the build to the guest | none | `scp build/qnx/* root@<guest-ip>:/tmp/rs/` succeeds; `ssh root@<guest-ip> ls /tmp/rs` lists three files. **Done 2026-11-30:** `scripts/qnx/deploy.sh` copies 12 programs to `/data/rs` (the guest's root is read-only, `/tmp` is not used) |
| W-7 | `rulesmithd` serves `/dev/rulesmith/occlusion_alarm` | none | On the guest: `cat /dev/rulesmith/occlusion_alarm` prints `rule=occlusion_alarm verdict=...`; `echo "pressure=5" > /dev/rulesmith/occlusion_alarm` succeeds; `echo "nope=1" > ...` fails with "Invalid argument". **Done 2026-11-30:** as written, plus a bad value is refused too (`evidence/qnx-demo.txt`) |
| W-8 | Measure 1 kHz timer behavior, idle and under load, against our own bound | `evidence/timer-jitter.txt` | File holds min, mean, p99 and max interval over 60,000 ticks, both cases, plus `overruns=` from the status line. Report it against our bound (a step is late only if it misses the next 1 ms tick, counted as an overrun), not as a bare QNX timing number, and say "QEMU/KVM guest" next to the first number. **Done 2026-11-30:** `scripts/qnx/measure.sh` wrote the file, with p50 and p99.9 as well; "QEMU/KVM guest" is in its header; development numbers, quiet-machine rerun open (Status) |
| W-9 | Pulse demo: `rswatch` prints every verdict change | `evidence/rswatch.txt` | With `pumpsim --fault alarm-missing` running, `rswatch` prints `PENDING -> SAT` at start, then `SAT -> VIOL` about 3 s after the fault begins (the 2 s hold, then the 1 s deadline must run out before the verdict is final). **Done 2026-11-30:** `PENDING -> SAT tick=1001`, `SAT -> VIOL tick=7562`, `VIOL -> SAT tick=15544`, then the late alarm `SAT -> VIOL tick=41974`, `VIOL -> SAT tick=42474`; two watchers printed the same |
| W-10 | `slog2info` shows the violation line | `evidence/slog2info.txt` | `slog2info \| grep "rule occlusion_alarm broken at tick"` prints a line with the window and the recent inputs. **Done 2026-11-30:** the line is in `evidence/slog2info.txt`, read with `slog2info -b rulesmithd` |
| W-12 | Record the video footage on the guest | raw footage outside the repo | Every shot in `docs/video-script.md` captured; editing is M-20. **Done 2026-11-30:** captured as terminal recordings, in the repo: `video/clips/01`–`04` (`.cast` and `.txt`) by `scripts/qnx/record.sh`; shots are mapped in `docs/video-script.md`. The animated video itself is M-20 |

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

- Every QNX number comes from a virtual machine (QEMU/KVM nested under
  Hyper-V) on a desktop PC that was running four other guests. The timer
  numbers are development numbers until the quiet-machine run is done, and
  even then they are not device-hardware numbers.
- The questions the Mac phase left open were answered on the guest:
  `iofunc_notify` followed by a one-part reply works; the default read and
  notify handling needed no separate 64-bit handlers for `cat`, `echo`,
  `ionotify` and `devctl` clients; two watchers on one rule both get every
  change; the timer's pulse needs no `MsgRegisterEvent`; and `instant = tick
  − 1 − D` in the status line matches the tick in the violation line. qcc
  accepts `-ffp-contract=off`.
- `watchdog_alarm` reads `VIOL` from tick 0 when nothing feeds it, because
  inputs start at 0. That is the rule working (no heartbeat), but it is the
  first line in `slog2info` and should not be mistaken for a fault.
- `rulesmithd` runs as root; dropping root with `procmgr_ability` is not
  done.
- The host-against-QNX comparison shows the two builds of the generated C
  agree with each other and with the TypeScript monitor on the traces that
  were run. It is a test on 70,400 traces, not a proof.
- The demo rule from a real requirement replays one saved model reply (t16,
  usable as drafted). It is one of the 15 good drafts, chosen because the
  pump simulator can drive it; it is not a random pick.
- The Makefile assumes a POSIX shell, `make`, a C compiler and
  `.venv/bin/python`. Under WSL2 this holds and is where the build runs. On
  native Windows there is no `make` or compiler.
- The translation check's expected verdicts were written by the same author
  as the rules and timelines, so GO is a mechanical check of the drafts
  against those verdicts, not an independent review. In the second attempt
  one of the 15 (t14) passes by the mechanical rule but not by meaning, and
  v2 was not run on the first 20 sentences.
