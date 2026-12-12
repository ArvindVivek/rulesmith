#!/bin/bash
# Timer measurement on the guest (W-8): 60,000 ticks of a 1 ms timer at
# SCHED_FIFO priority 30, idle and under load, and rulesmithd's own count of
# late steps over the same number of ticks. Run deploy.sh first.
#
#   scripts/qnx/measure.sh [label]
#
# label "development" (the default) writes evidence/timer-jitter.txt and
# media/timer-gaps.csv. Any other label, for example "quiet", writes
# evidence/timer-jitter-<label>.txt and media/timer-gaps-<label>.csv, so a run
# on a quiet machine sits next to the development one. For the final numbers,
# stop every other guest and heavy job on the PC first:
#
#   qnx-guest.sh status          # only "rulesmith: running" should be listed
#   source ~/qnx800/qnxsdp-env.sh && scripts/qnx/deploy.sh && scripts/qnx/measure.sh quiet
#
# The host is sampled once a second while it runs (hostwatch.sh: steal and irq
# ticks of the WSL2 CPUs, busy share, load average, CPU of this guest's QEMU
# process and its two busiest threads, CPU of every other QEMU). The samples go to
# evidence/timer-jitter[-<label>]-host.csv, and every second that held a gap
# over 2 ms or a late step is printed next to the host sample for that second
# (scripts/qnx/attribute.sh; time alignment is a few tenths of a second).
#
# "Load" is one busy shell loop per virtual CPU at the default priority (10),
# below the timer's 30. An overrun is our own bound: rulesmithd steps by the
# clock, and a step that runs a whole tick late is caught up and counted.
set -uo pipefail
. "$(dirname "$0")/common.sh"
cd "$REPO"
LABEL="${1:-development}"
TICKS=60000
if [ "$LABEL" = development ]; then OUT=evidence/timer-jitter.txt; CSV=media/timer-gaps.csv; HOST=evidence/timer-jitter-host.csv
else OUT="evidence/timer-jitter-$LABEL.txt"; CSV="media/timer-gaps-$LABEL.csv"; HOST="evidence/timer-jitter-$LABEL-host.csv"; fi
D="$QNX_DIR"
TMP="$(mktemp -d)"
HW=
trap 'rm -rf "$TMP"; [ -n "$HW" ] && kill "$HW" 2>/dev/null' EXIT
mkdir -p media
NCPU=$(g pidin info | grep -c '^Processor')

# The ssh session that starts the loops stays open until they are killed, so it
# runs in the background here.
hogs_start() {
  g "cd $D; rm -f hog.pids; i=0; while [ \$i -lt $NCPU ]; do (while :; do :; done) & echo \$! >> hog.pids; i=\$((i+1)); done; wait" > /dev/null 2>&1 < /dev/null &
  sleep 2
  [ "$(g "wc -l < $D/hog.pids" | tr -d ' ')" = "$NCPU" ] || { echo "measure.sh: the load loops did not start" >&2; exit 1; }
}
hogs_stop() { g "cd $D; kill \$(cat hog.pids 2>/dev/null) 2>/dev/null; rm -f hog.pids; true"; }

# Percentiles and counts from one file of gaps in nanoseconds.
stats() {
  sort -n "$1" | awk -v n="$TICKS" '
    { v[NR] = $1; sum += $1; if ($1 > 1500000) over15++; if ($1 > 2000000) over2++;
      d = $1 - 1000000; if (d < 0) d = -d; if (d <= 50000) in50++; if (d <= 100000) in100++ }
    function pct(p,  i) { i = int((NR * p + 99.999) / 100); if (i < 1) i = 1; if (i > NR) i = NR; return v[i] / 1000 }
    END { printf "    gaps=%d min_us=%.0f p50_us=%.0f mean_us=%.1f p99_us=%.0f p99.9_us=%.0f max_us=%.0f\n", NR, v[1]/1000, pct(50), sum/NR/1000, pct(99), pct(99.9), v[NR]/1000;
          printf "    within 50 us of 1 ms: %.2f%%; within 100 us: %.2f%%; over 1.5 ms: %d; over 2 ms: %d\n", in50*100/NR, in100*100/NR, over15, over2 }'
}

# One p5_timer run of TICKS pulses; its gaps go to $2 (a local file). Prints the
# summary line, then attribution of every second that held a gap over 2 ms.
p5() {   # p5 <guest file> <local file> <phase name>
  echo "#phase $3 start $(date +%s.%N)" >> "$HOST"
  g "cd $D; ./p5_timer -n $TICKS -p 30 -o $1" > "$TMP/p5.out"
  END_EPOCH=$(date +%s.%N)
  echo "#phase $3 end $END_EPOCH" >> "$HOST"
  echo "    $(cat "$TMP/p5.out")"
  gget "$D/$1" "$2"
}
p5_stats() {   # p5_stats <local gaps file>: statistics, then attribution
  stats "$1"
  # events per second of the run: gaps over 2 ms, by the running sum of the gaps
  awk '{ t += $1; s = int((t - 1) / 1e9) + 1; if ($1 > 2000000) c[s]++; if (s > m) m = s }
       END { for (i = 1; i <= m; i++) print c[i] + 0 }' "$1" > "$TMP/ev.txt"
  echo "  gaps over 2 ms by second of the run, with the host at that moment:"
  "$REPO/scripts/qnx/attribute.sh" "$HOST" "$END_EPOCH" "$TMP/ev.txt"
}

# rulesmithd overruns over TICKS ticks of the 1 ms rule, read from the status
# line once a second, by a small shell loop at priority 20 (below rulesmithd's 30,
# above the busy loops, so reading the status is not held up by the load).
overruns() {   # overruns <phase name>
  echo "#phase $1 start $(date +%s.%N)" >> "$HOST"
  g "cd $D; ./rulesmithd -p 30 -u 1000:1000 > rulesmithd.out 2>&1 & until [ -e /dev/rulesmith/occlusion_alarm ]; do :; done; sleep 2; cat /dev/rulesmith/occlusion_alarm; on -p 20 sh -c 'i=0; while [ \$i -lt $((TICKS / 1000)) ]; do sleep 1; cat /dev/rulesmith/occlusion_alarm; i=\$((i+1)); done'; slay -f rulesmithd > /dev/null 2>&1" > "$TMP/ov.txt"
  END_EPOCH=$(date +%s.%N)
  echo "#phase $1 end $END_EPOCH" >> "$HOST"
  awk '{ for (i = 1; i <= NF; i++) { split($i, kv, "="); if (kv[1] == "tick") t[NR] = kv[2]; if (kv[1] == "overruns") o[NR] = kv[2] }; n = NR }
       END { printf "    ticks=%d overruns=%d (%.3f%% of steps ran a tick late; status before: tick=%d overruns=%d, after: tick=%d overruns=%d)\n", t[n]-t[1], o[n]-o[1], (o[n]-o[1])*100/(t[n]-t[1]), t[1], o[1], t[n], o[n] }' "$TMP/ov.txt"
  # late steps per second: the status line is read once a second, the first read
  # is the baseline
  awk '{ for (i = 1; i <= NF; i++) { split($i, kv, "="); if (kv[1] == "overruns") o[NR] = kv[2] }; n = NR }
       END { for (k = 2; k <= n; k++) print o[k] - o[k-1] }' "$TMP/ov.txt" > "$TMP/ev.txt"
  echo "  late steps by second of the run, with the host at that moment:"
  "$REPO/scripts/qnx/attribute.sh" "$HOST" "$END_EPOCH" "$TMP/ev.txt"
}

qnx_clean; hogs_stop
QPID="$HOME/qnx-vm/rulesmith/output/qemu.pid"
rm -f "$HOST"
"$REPO/scripts/qnx/hostwatch.sh" "$HOST" "$QPID" &
HW=$!
sleep 3
{
  echo "Rulesmith: 1 ms timer behavior on the QNX guest ($LABEL numbers)"
  echo "Run $(date -u +%Y-%m-%dT%H:%M:%SZ) at commit $(git rev-parse --short HEAD)$(git status --porcelain --untracked-files=no -- . ':!evidence' | grep -q . && echo ' (with uncommitted changes)') by scripts/qnx/measure.sh $LABEL"
  qnx_setup_line
  if command -v qnx-guest.sh >/dev/null; then
    echo "Other QEMU guests running on the same PC during this run: $(qnx-guest.sh status | grep -c running | awk '{print $1 - 1}') ($(qnx-guest.sh status | grep running | grep -v '^rulesmith:' | cut -d: -f1 | tr '\n' ' '))"
  fi
  echo "This is a virtual machine on a desktop PC, not device hardware. Read every number as \"QNX 8.0 in a QEMU/KVM"
  echo "guest\"; the host can take the virtual CPU away at any time, which no guest priority can prevent."
  echo
  echo "1. p5_timer: gaps between $TICKS pulses of a 1 ms CLOCK_MONOTONIC timer, SCHED_FIFO priority 30"
  echo "  idle guest:   ./p5_timer -n $TICKS -p 30"
  p5 gaps-idle.txt "$TMP/idle.txt" p5-idle; p5_stats "$TMP/idle.txt"
  hogs_start
  echo "  loaded guest ($NCPU busy loops at priority 10):   ./p5_timer -n $TICKS -p 30"
  p5 gaps-load.txt "$TMP/load.txt" p5-loaded
  p5_stats "$TMP/load.txt"
  hogs_stop
  echo
  echo "2. rulesmithd -p 30 -u 1000:1000 (not root): steps of the 1 ms rule (occlusion_alarm) that ran a whole tick late, from the status line"
  echo "   Our bound: a step is late only if it misses the next 1 ms tick; rulesmithd catches up and counts it."
  echo "  idle guest:"
  overruns rulesmithd-idle
  hogs_start
  echo "  loaded guest ($NCPU busy loops at priority 10):"
  overruns rulesmithd-loaded
  hogs_stop
  echo
  echo "Host samples, one per second, with the phase marks: $HOST"
  echo "Gap histogram (20 us bins) for charts: $CSV"
} > "$OUT"
g "cd $D; rm -f gaps-idle.txt gaps-load.txt"

# Histogram in 20 us bins; everything from 2 ms up goes in the last bin.
awk -v label="$LABEL" '
  FNR == 1 { f++ }
  { b = int($1 / 20000) * 20; if (b > 2000) b = 2000; c[f, b]++ }
  END { print "gap_us_bin_start,idle_count,loaded_count";
        for (b = 0; b <= 2000; b += 20) if (c[1, b] + c[2, b] > 0) printf "%d,%d,%d\n", b, c[1, b] + 0, c[2, b] + 0 }' "$TMP/idle.txt" "$TMP/load.txt" > "$CSV"
cat "$OUT"
