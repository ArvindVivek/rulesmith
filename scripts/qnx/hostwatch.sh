#!/bin/bash
# Host-side sampler for the timer measurement. Once a second it appends one CSV
# line about what the Windows/WSL2 host was doing, so a late step on the guest
# can be looked up against it afterwards (scripts/qnx/measure.sh does this).
#
#   scripts/qnx/hostwatch.sh <out.csv> <qemu pid file>      # runs until killed
#
# Columns (deltas over the last second; "cpu" columns are percent of one host
# CPU, so 100 means one CPU fully busy; /proc ticks are 100 per second):
#   epoch       seconds since 1970, from the host clock
#   steal       steal ticks over all WSL2 CPUs (time Hyper-V gave to something else)
#   irq         irq plus softirq ticks over all WSL2 CPUs
#   busy_pct    non-idle share of all WSL2 CPUs
#   load1       /proc/loadavg one-minute figure
#   guest_cpu   CPU of the rulesmith QEMU process (all its threads)
#   thread1,2   CPU of the two busiest threads of that process. This QEMU does not
#               name its threads; the two busiest are the vCPU threads while the
#               guest runs, and about 100 means that vCPU did not leave its host CPU
#   others_cpu  CPU of every other qemu-system process on the PC
# Lines starting with "#" are phase marks written by measure.sh.
out="$1"; pidfile="$2"
pid="$(cat "$pidfile" 2>/dev/null)"
[ -n "$pid" ] || { echo "hostwatch.sh: no pid in $pidfile" >&2; exit 1; }
echo "epoch,steal,irq,busy_pct,load1,guest_cpu,thread1,thread2,others_cpu" >> "$out"

# utime+stime of one /proc/<pid>/stat or task stat; the command name may hold spaces
ticks() { sed 's/^.*) //' "$1" 2>/dev/null | awk '{ print $12 + $13 }'; }

declare -A T      # previous ticks per thread
prev_ok=0
while kill -0 "$pid" 2>/dev/null; do
  now=$(date +%s.%N)
  read -r _ u n s idle iow irq sirq steal _ < /proc/stat
  total=$((u + n + s + idle + iow + irq + sirq + steal))
  busy=$((total - idle - iow))
  g=$(ticks /proc/$pid/stat)
  d1=0; d2=0
  for t in /proc/$pid/task/*/stat; do
    tid=${t#/proc/$pid/task/}; tid=${tid%%/*}
    c=$(ticks "$t"); [ -n "$c" ] || continue
    if [ "$prev_ok" = 1 ]; then
      d=$((c - ${T[$tid]:-$c}))
      if [ "$d" -gt "$d1" ]; then d2=$d1; d1=$d; elif [ "$d" -gt "$d2" ]; then d2=$d; fi
    fi
    T[$tid]=$c
  done
  o=0
  for p in $(pgrep -f '^qemu-system-x86_64'); do
    [ "$p" = "$pid" ] && continue
    o=$((o + $(ticks /proc/$p/stat)))
  done
  load=$(cut -d' ' -f1 /proc/loadavg)
  if [ "$prev_ok" = 1 ]; then
    awk -v now="$now" -v pnow="$P_now" -v st=$((steal - P_steal)) -v irq=$((irq + sirq - P_irq)) \
        -v b=$((busy - P_busy)) -v t=$((total - P_total)) -v ld="$load" \
        -v g=$((g - P_g)) -v v0=$d1 -v v1=$d2 -v o=$((o - P_o)) \
        'BEGIN { dt = now - pnow; printf "%.2f,%d,%d,%.1f,%s,%.0f,%.0f,%.0f,%.0f\n", now, st, irq, (t > 0 ? b * 100 / t : 0), ld, g / dt, v0 / dt, v1 / dt, o / dt }' >> "$out"
  fi
  P_now=$now; P_steal=$steal; P_irq=$((irq + sirq)); P_busy=$busy; P_total=$total
  P_g=$g; P_o=$o; prev_ok=1
  sleep 1
done
