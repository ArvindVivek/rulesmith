# Day-1 probes

**Results (2026-11-30): all eight answered, in
[`evidence/day1-probes.txt`](../evidence/day1-probes.txt).** No must-pass
probe failed; P5 used its fallback and P7 led to one fix. This page is the
plan as written before the run. It names Git Bash and a VMware guest; the
run used WSL2 and a QEMU/KVM guest instead
([windows-runbook.md](windows-runbook.md)), so read "Git Bash" as "the WSL2
shell" and "the VMware adapter" as "the QEMU port forward (ssh port 2304)".

Eight small checks to run on the first Windows day, before any real QNX work.
Each one answers a single question that would otherwise surprise us late:
does the toolchain work, does the guest boot, can we attach a path, is the
1 ms timer good enough, do pulses arrive, does slogger2 log, and does the
host side (including one live AI call) run on Windows.

Run them in order, in the build shell from
[windows-runbook.md](windows-runbook.md) step 3. Write one line per probe
into `evidence/day1-probes.txt`: `P<n> PASS` or `P<n> FAIL: <what you saw>`,
plus the numbers each probe prints.

The probe programs live in `probes/` and are written on the Mac in task
M-17 ([build-plan.md](build-plan.md)). They use only the calls listed in
[design.md](design.md) §6.7, so a compile error there is a fact about the 8.0
API that design.md must learn too.

## Summary

| Probe | Question | Must pass? | Unblocks |
|---|---|---|---|
| P1 | Do `qcc`, `make` and Git Bash work together? | yes | W-5 |
| P2 | Does the guest boot with network and ssh? | yes | W-6 |
| P3 | Does a cross-built binary run on the guest? | yes | W-6 |
| P4 | Can a process attach `/dev/rulesmith/<name>` and answer `read()`? | yes | W-7 |
| P5 | Is a 1 ms timer pulse steady enough? | no, has a fallback | W-8 |
| P6 | Does an `ionotify` pulse arrive on change? | no, has a fallback | W-9 |
| P7 | Does `slog2f` show up in `slog2info`? | yes | W-10, W-5 |
| P8 | Does the host side run on Windows, and does one live AI call work? | no, has a fallback | W-3, W-11 |

**Stop rule.** If a must-pass probe still fails at the end of the day after
the fixes listed below, stop QNX work, write down what failed and the exact
error, and ask the owner before going on. A fallback probe that fails uses its
fallback; record which one in `evidence/day1-probes.txt` and in
[build-plan.md](build-plan.md).

## Building and copying the probes

```
make -C /c/work/rulesmith/probes
ssh root@<guest> mkdir -p /tmp/rs
scp /c/work/rulesmith/probes/build/p3_hello /c/work/rulesmith/probes/build/p4_attach /c/work/rulesmith/probes/build/p5_timer /c/work/rulesmith/probes/build/p6_notify /c/work/rulesmith/probes/build/p7_slog root@<guest>:/tmp/rs/
```

`probes/Makefile` builds each file with
`qcc -Vgcc_ntox86_64 -std=gnu11 -Wall -Wextra -Werror -O2`, and links
`-lslog2` for P7.

## P1. Host toolchain

- **Purpose.** Prove the SDP shell, Git Bash and `make` work together, since
  every later build depends on it.
- **Commands.**
  ```
  echo $QNX_HOST
  echo $QNX_TARGET
  qcc -V 2>&1 | head
  command -v make
  make -C /c/work/rulesmith/probes build/p3_hello
  ```
- **Expected.** Both variables point into `qnx800`; `qcc -V` lists
  `gcc_ntox86_64` (GCC 12); `make` is found; `probes/build/p3_hello` exists.
- **On failure.** Variables empty: Git Bash was not started from the cmd
  window where `qnxsdp-env.bat` ran. No `make`: install
  `ezwinports.make` with winget and reopen. `qcc` says no license: reopen
  the Software Center and check the license is active.
- **Unblocks** W-5.

## P2. Guest boots with network and ssh

- **Purpose.** Prove we can reach the guest from the host, since every copy
  and every evidence file goes over ssh.
- **Commands.** Boot the VM ([windows-runbook.md](windows-runbook.md) step 6),
  then on the guest console `ifconfig`, then on the host:
  ```
  ssh root@<guest> uname -a
  ssh root@<guest> pidin info | head -5
  ```
- **Expected.** `uname -a` prints a `QNX` line with release `8.0.x` and
  `x86_64`; `pidin info` shows the CPU count and memory.
- **On failure.** No address: set the VMware adapter to NAT and reboot. ssh
  refused: check `sshd` is in the image (`pidin | grep sshd` on the console)
  and rebuild with the `mkqnximage` ssh option. Wrong password: see the
  `mkqnximage` help for the default users.
- **Unblocks** W-6.

## P3. A cross-built binary runs

- **Purpose.** Prove the target triple, C library and loader match, before
  we chase any real bug.
- **Commands.**
  ```
  ssh root@<guest> /tmp/rs/p3_hello
  ```
- **Expected.** `p3_hello: QNX 8.0.x x86_64, clock period <n> ns, CPUs <n>`.
  The clock period is read with `ClockPeriod(CLOCK_REALTIME, NULL, &old, 0)`
  (8.0 can only query it). Copy the period into `evidence/day1-probes.txt`;
  P5 needs it.
- **On failure.** "not found" or a loader error: the binary was built for the
  wrong target; check `-Vgcc_ntox86_64` in `probes/Makefile`. Permission
  denied: `chmod +x /tmp/rs/*` on the guest (`scp` from Windows can drop the
  execute bit).
- **Unblocks** W-6.

## P4. Attach a path and answer `read()`

- **Purpose.** Prove the resource-manager skeleton from design.md §6.1 and
  §6.6 (dispatch, `resmgr_attach`, the I/O table with the 8.0 field names,
  `iofunc_read_verify`) compiles and works, since `rulesmithd` is built on it.
- **Commands.** On the guest:
  ```
  /tmp/rs/p4_attach &
  ls -l /dev/rulesmith
  cat /dev/rulesmith/probe
  echo "x=1" > /dev/rulesmith/probe
  cat /dev/rulesmith/probe
  slay p4_attach
  ```
- **Expected.** `ls` lists `probe` as a character device (`c`); the first
  `cat` prints `probe writes=0`; the `echo` succeeds; the second `cat` prints
  `probe writes=1`. After `slay`, `/dev/rulesmith` is gone.
- **On failure.** Compile error on an `iofunc_*` call: open its QNX 8.0 page,
  fix the call in `p4_attach.c`, and write the correct signature into
  design.md §6.7 so M-15's code is fixed the same way. `resmgr_attach` fails
  with `EPERM`: run as root, or add `PROCMGR_AID_PATHSPACE` with
  `procmgr_ability`. `cat` hangs: the read handler is not returning
  end of file on the second call (check the offset in the OCB).
- **Unblocks** W-7.

## P5. 1 ms timer pulses

- **Purpose.** Measure how steady a 1 ms `timer_create(CLOCK_MONOTONIC)`
  pulse is in the guest at SCHED_FIFO priority 30, since the demo rule runs at
  a 1 ms period (design.md §6.2). The same program is the W-8 measuring tool.
- **Commands.** On the guest:
  ```
  /tmp/rs/p5_timer -n 10000 -p 30
  ```
- **Expected.** One line:
  `p5_timer: period_us=1000 ticks=10000 min_us=<a> mean_us=<b> p99_us=<c> max_us=<d> late_over_2ms=<e>`.
  **Pass** when the mean is between 990 and 1010 µs and `late_over_2ms` is 0.
  `rulesmithd` steps by the clock, not by the pulse count, and catches up
  after a late pulse, so an occasional slow pulse is fine; a drifting mean
  is not.
- **On failure (fallback).** First, if the P3 clock period is above 1 ms,
  1 ms pulses cannot be steady: rerun with `-u 2000` and `-u 10000`. If
  2 ms passes, change the demo rule's `period` to `2ms` (every window is in
  seconds, so only the tick counts change; rerun `cli.ts check` and
  `cli.ts mutate`, and update the numbers in the README and video). If the
  mean drifts at every period, note it; the video then says "1 ms target"
  and shows the measured number from W-8.
- **Unblocks** W-8.

## P6. Pulses through `ionotify`

- **Purpose.** Prove the subscription path from design.md §6.5: the client
  calls `MsgRegisterEvent` (required in 8.0), arms `ionotify` with
  `_NOTIFY_ACTION_POLLARM` and `_NOTIFY_COND_INPUT`, and the server's
  `iofunc_notify_trigger` sends a pulse.
- **Commands.** On the guest:
  ```
  /tmp/rs/p6_notify server &
  /tmp/rs/p6_notify client
  slay p6_notify
  ```
  The server attaches `/dev/rulesmith/probe6` and changes its value every
  100 ms; the client waits for 10 pulses.
- **Expected.** The client prints `pulse 1 value=1` through
  `pulse 10 value=10`, with each value one more than the last (no change
  missed, none doubled), then `p6_notify: 10 of 10 pulses`.
- **On failure (fallback).** `MsgRegisterEvent` fails: check its 8.0 page for
  the server-fd argument and the `_NTO_CHF_PRIVATE` channel flag, fix, and
  update design.md. No pulses: check that the server's notify handler returns
  `_RESMGR_NPARTS(1)` and that the trigger runs with the attr locked. If it
  still fails, `rswatch` polls `read()` every 10 ms instead; the demo says
  "subscribers poll the status" and drops the pulse claim.
- **Unblocks** W-9.

## P7. slogger2

- **Purpose.** Prove `slog2_register` and `slog2f` work and that a 511-byte
  line arrives whole, since the violation line can be that long
  (`RS_LOG_MAX` is 512 including the end byte).
- **Commands.** On the guest:
  ```
  /tmp/rs/p7_slog
  slog2info | grep rsprobe
  ```
- **Expected.** Two lines in buffer set `rsprobe`: `p7_slog short line` and a
  511-character line ending `...END`.
- **On failure.** Link error on `slog2_*` at build time: add `-lslog2` (this
  is the same fix W-5 needs in the main Makefile). Nothing in `slog2info`:
  check `pidin | grep slogger2`; start it with `slogger2 &` if the image did
  not. Long line cut short: lower `RS_LOG_MAX` in `target/core/rs_runtime.h`
  to the length that survives and rerun `make test-c` on the Mac.
- **Unblocks** W-10 and W-5.

## P8. Host side on Windows, and one live AI call

- **Purpose.** Prove the Mac gate runs on Windows (Python path, RTAMT, line
  endings), and that the live AI mode works with the key, before the
  20-sentence translation check spends time and money.
- **Commands.** In the build shell:
  ```
  make -C /c/work/rulesmith test PYTHON_BOOT="py -3.12" PY=.venv/Scripts/python.exe
  read -s ANTHROPIC_API_KEY
  export ANTHROPIC_API_KEY
  RULESMITH_AI=live node --no-warnings /c/work/rulesmith/host/rulesmith/src/cli.ts translate "If the line pressure stays above 15 psi for 2 seconds, the pump shall sound the occlusion alarm within 1 second."
  ```
  Close the shell afterward, so the key is gone.
- **Expected.** `make test` gives the Mac counts (see the gate table in
  [build-plan.md](build-plan.md)); `test-c` may be skipped if there is no host
  C compiler. The live call prints a rule draft with signals, parameters and
  a formula, and it passes the automatic checks.
- **On failure (fallback).** Tests that compare saved replies fail: the clone
  converted line endings; reclone with `-c core.autocrlf=false`. RTAMT will
  not install: confirm `py -3.12` is the interpreter in `.venv`. The live call
  errors on the model or a beta header: copy the exact error into
  `evidence/day1-probes.txt` and fix `host/rulesmith/src/ai/`. If live calls
  cannot work at all, W-11 is skipped, the translation result stays at the
  saved replies, and the pitch leads with the timelines and the checks.
- **Unblocks** W-3 and W-11.

## Not a probe: corpus recount

[research.md](research.md) §4 counts 38 strict and 71 broad timing rules in
the two corpora. Once M-13 has downloaded them into `corpora/`, recount by
reading each keyword hit, and update research.md §4 if the counts differ.
This can run on the Mac or Windows and blocks nothing.
