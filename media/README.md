# Chart data

Plain CSV for the video's charts. Every row names the evidence file it was
copied from; `timer-gaps.csv` is written by `scripts/qnx/measure.sh`.

| File | What |
|---|---|
| `timer-gaps.csv` | Histogram (20 µs bins) of the gaps between 60,000 pulses of a 1 ms timer on the QNX guest, idle and loaded |
| `overruns.csv` | Steps of the 1 ms rule that ran a tick late, idle and loaded, for each of the three development runs |
| `timer-gaps-hostlog.csv` | Gap histogram of the fourth development run, the one that tested the host log (`evidence/timer-jitter-hostlog.txt`) |
| `equivalence.csv` | Host-built against QNX-built monitors: traces, ticks, differences |
| `translation-check.csv` | Both attempts of the translation check |

The timer numbers are development numbers from a QEMU/KVM guest with other
guests running on the same PC. `timer-gaps.csv` is the third run;
`timer-gaps-run1.csv` and `timer-gaps-run2.csv` are the other two.
`scripts/qnx/measure.sh quiet` writes `timer-gaps-quiet.csv` next to these,
and they are to be replaced by it.
