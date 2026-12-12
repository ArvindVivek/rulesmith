# target/qnx

The QNX 8.0 layer. It wraps `target/core/rs_runtime.c` and the generated
monitors. It is built with `make qnx` where the QNX SDP 8.0 is installed
(WSL2 on the Windows machine); the host gate never compiles this folder. Every QNX call it makes is listed in
`docs/design.md` section 6.7.

## Files

| File | What it is |
|---|---|
| `rs_dcmd.h` | The devctl commands and structs (`RS_DCMD_SET_INPUTS`, `RS_DCMD_GET_STATUS`), design.md 6.3 and 6.4. |
| `rs_qnx_platform.c/.h` | The runtime's platform hooks: `log` goes to slogger2, `notify` wakes `ionotify` watchers. |
| `rs_resmgr.c` | `rulesmithd`, the resource manager. |
| `rswatch.c` | `rswatch`, prints each verdict change. |
| `pumpsim_main.c` | `pumpsim`, drives a rule with the infusion-pump simulator. |

## Binaries

**`rulesmithd [-p <prio>] [-u <uid>[:<gid>]]`** serves every compiled rule at
`/dev/rulesmith/<name>`, one thread, each rule on its own timer pulse.
`-p` is the SCHED_FIFO priority (1 to 255, default 30). `-u` is for a start
as root: it keeps only the `PATHSPACE` ability (and `PRIORITY` when `-p` is
above 63), then becomes that user before anything is created; the device files
are then owned by that user, mode 0660 (design.md §6.1,
`evidence/unprivileged.txt`). It prints one line
naming the paths it serves. Read a path to get its status line; write
`name=value` lines (up to 1024 bytes, all or nothing) to set inputs. Violations
go to slogger2 as buffer set `rulesmithd`, buffer `violations`.

**`rswatch [--poll] <path>`** prints `verdict=<V>` once, then
`<OLD> -> <NEW> tick=<tick>` on each change. It waits on `ionotify` pulses;
`--poll` reads every 10 ms instead.

**`rulesmithd-demo`** (`make qnx-demo`) is the same program linked with one
more monitor: the rule drafted from a real requirement by the model
(`downstream_occlusion_alarm`, a saved reply), next to the three rule files.

**`pumpsim --rule <name> --fault occlusion|alarm-missing|alarm-late|none --at <dur> --for <dur> [--pressure <signal>] [--alarm <signal>] [--scale <k>] [--offset <c>] [--limit <psi>] [--hold <dur>]`**
opens `/dev/rulesmith/<name>` and sends pressure and alarm every 1 ms in one
`RS_DCMD_SET_INPUTS`. The two signals are called `pressure` and `alarm`
unless the options name them; the pressure sent is `c + k * pressure`. The
pump alarms once its pressure has stayed above its limit for the hold, plus
200 ms (`occlusion`) or 1.5 s (`alarm-late`). The limit and hold default to
15 and 2 s, the values in `occlusion_alarm`; a rule with no hold, such as the
drafted `downstream_occlusion_alarm` (10 psi, 1 s), needs `--limit 10 --hold 0s`
for an on-time pump. It prints a line when the fault starts and ends, runs
until `at + for + 5 s`, and exits 0.

Never commit QNX SDP headers, libraries, images or license keys here.
