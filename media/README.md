# Chart data

Plain CSV for the video's charts. Every row names the evidence file it was
copied from; `timer-gaps.csv` is written by `scripts/qnx/measure.sh`.

| File | What |
|---|---|
| `timer-gaps.csv` | Histogram (20 µs bins) of the gaps between 60,000 pulses of a 1 ms timer on the QNX guest, idle and loaded |
| `overruns.csv` | Steps of the 1 ms rule that ran a tick late, idle and loaded, for the quiet run and the three development runs |
| `timer-gaps-hostlog.csv` | Gap histogram of the fourth development run, the one that tested the host log (`evidence/timer-jitter-hostlog.txt`) |
| `equivalence.csv` | Host-built against QNX-built monitors: traces, ticks, differences |
| `translation-check.csv` | Both attempts of the translation check |

The quoted timer numbers are the quiet run (`timer-gaps-quiet.csv`, one guest, idle PC,
QNX 8.0 x86_64 under QEMU 10.2.1 with KVM inside WSL2, nested under Hyper-V).
`timer-gaps.csv` is development run 3, taken with 6 other guests running;
`timer-gaps-run1.csv` and `timer-gaps-run2.csv` are the other two.
