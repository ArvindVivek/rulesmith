#!/bin/bash
# Why is the 1 ms timer less steady on an idle guest than on a busy one?
# A test, not a guess: alternate two cases several times and compare.
#
#   idle      nothing else runs, so the virtual CPUs halt between timer ticks
#   spinning  one p9_spin per virtual CPU at priority 1, so they never halt
#             (priority 1 is below everything else, so it slows nothing down)
#
#   scripts/qnx/idle-test.sh [label] [rounds] [ticks]     default: default 5 20000
#
# Writes evidence/timer-idle-test.txt (or timer-idle-test-<label>.txt). Each
# run is ./p5_timer -n <ticks> -p 30: gaps between pulses of a 1 ms timer.
# The other way to ask the question, QEMU's -overcommit cpu-pm=on (a halting
# virtual CPU stays in the guest), does not work here: under WSL2's nested KVM
# QEMU stops with "KVM: entry failed, hardware error 0x0"
# (evidence/timer-idle-test-cpu-pm.txt).
set -uo pipefail
. "$(dirname "$0")/common.sh"
cd "$REPO"
LABEL="${1:-default}"; ROUNDS="${2:-5}"; TICKS="${3:-20000}"
if [ "$LABEL" = default ]; then OUT=evidence/timer-idle-test.txt; else OUT="evidence/timer-idle-test-$LABEL.txt"; fi
D="$QNX_DIR"
NCPU=$(g pidin info | grep -c '^Processor')
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

spin_start() {
  g "cd $D; i=0; while [ \$i -lt $NCPU ]; do ./p9_spin \$i 1 & i=\$((i+1)); done; wait" > /dev/null 2>&1 < /dev/null &
  sleep 2
  [ "$(g "pidin -p p9_spin -F '%I %J' | grep -c -E 'RUNNING|READY'")" -ge "$NCPU" ] || { echo "idle-test.sh: the spinners did not start" >&2; exit 1; }
}
spin_stop() { g "slay -f p9_spin >/dev/null 2>&1; true"; sleep 1; }
one() { g "cd $D; ./p5_timer -n $TICKS -p 30" | tee -a "$TMP/$1.txt" | sed "s/^p5_timer: period_us=1000 /    round $2 $1: /"; }

qnx_clean; spin_stop
{
  echo "Rulesmith: does a halted virtual CPU explain the less steady 1 ms timer on an idle guest? ($LABEL run)"
  echo "Run $(date -u +%Y-%m-%dT%H:%M:%SZ) at commit $(git rev-parse --short HEAD)$(git status --porcelain --untracked-files=no -- . ':!evidence' | grep -q . && echo ' (with uncommitted changes)') by scripts/qnx/idle-test.sh $LABEL $ROUNDS $TICKS"
  qnx_setup_line
  echo "QEMU options that matter here: $(tr '\0' ' ' < "/proc/$(cat ~/qnx-vm/rulesmith/output/qemu.pid)/cmdline" | grep -o -E -- '-smp [0-9]+|-enable-kvm|-cpu [a-z]+|-overcommit [a-z=-]+' | tr '\n' ' ')"
  echo "Host KVM halt_poll_ns: $(cat /sys/module/kvm/parameters/halt_poll_ns 2>/dev/null)"
  if command -v qnx-guest.sh >/dev/null; then
    echo "Other QEMU guests running on the same PC: $(qnx-guest.sh status | grep running | grep -v '^rulesmith:' | cut -d: -f1 | tr '\n' ' ')"
  fi
  echo
  echo "$ROUNDS rounds, each: ./p5_timer -n $TICKS -p 30 on the idle guest, then the same with $NCPU p9_spin at priority 1"
  for r in $(seq 1 "$ROUNDS"); do
    one idle "$r"
    spin_start; one spinning "$r"; spin_stop
  done
  echo
  for c in idle spinning; do
    awk -v c="$c" -v n="$TICKS" '
      { for (i = 1; i <= NF; i++) { split($i, kv, "="); v[kv[1]] = kv[2] }
        runs++; mean += v["mean_us"]; p99 += v["p99_us"]; late += v["late_over_2ms"]; if (v["max_us"] > mx) mx = v["max_us"]; if (v["p99_us"] > p99max) p99max = v["p99_us"]
        if (v["late_over_2ms"] > 0) runs_late++ }
      END { printf "TOTAL %-8s %d runs, %d gaps: mean of means %.1f us, mean p99 %.0f us, worst p99 %d us, worst gap %d us, gaps over 2 ms %d (in %d of %d runs)\n", c, runs, runs * n, mean / runs, p99 / runs, p99max, mx, late, runs_late, runs }' "$TMP/$c.txt"
  done
} > "$OUT"
cat "$OUT"
