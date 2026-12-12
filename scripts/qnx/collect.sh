#!/bin/bash
# Run the probes, the C tests and the demo flow on the guest and write the
# evidence files (W-4, W-7, W-9, W-10). Run deploy.sh first.
#
#   scripts/qnx/collect.sh
#
# Writes evidence/day1-probes-output.txt, qnx-tests.txt, qnx-demo.txt,
# rswatch.txt, slog2info.txt, status.txt and pidin.txt. Nothing here is a
# timing measurement; that is measure.sh.
set -uo pipefail
. "$(dirname "$0")/common.sh"
cd "$REPO"
E=evidence
D="$QNX_DIR"
stamp() { date -u +%Y-%m-%dT%H:%M:%SZ; }
head_lines() {
  echo "$1"
  echo "Run $(stamp) at commit $(git rev-parse --short HEAD)$(git status --porcelain --untracked-files=no -- . ':!evidence' | grep -q . && echo ' (with uncommitted changes)') by scripts/qnx/collect.sh"
  qnx_setup_line
  echo
}
# Echo a guest command, then run it there.
gr() { echo "# $*"; g "cd $D; $*" 2>&1; }

qnx_clean

# ---- probes P3..P7 ----------------------------------------------------------
{
  head_lines "Rulesmith: output of the day-1 probes P3 to P7 on the guest (docs/day1-probes.md)"
  echo "== P3"; gr "./p3_hello"
  echo "== P4"
  gr "./p4_attach > p4.out 2>&1 & sleep 1; ls -l /dev/rulesmith; cat /dev/rulesmith/probe; echo 'x=1' > /dev/rulesmith/probe; echo \"echo exit status \$?\"; cat /dev/rulesmith/probe; slay p4_attach; sleep 1; ls /dev/rulesmith; cat p4.out"
  echo "== P5"; gr "./p5_timer -n 10000 -p 30"
  echo "== P6"; gr "./p6_notify server > p6.out 2>&1 & sleep 1; ./p6_notify client; slay p6_notify; cat p6.out"
  echo "== P7"
  gr "slog2info -c -b rsprobe >/dev/null 2>&1; ./p7_slog; slog2info -b rsprobe | cut -c1-130; slog2info -b rsprobe | awk '{ n = length(\$0); sub(/^.* 0  /, \"\"); print \"message length \" length(\$0) \", ends \" substr(\$0, length(\$0) - 5) }'"
} > $E/day1-probes-output.txt
echo "wrote $E/day1-probes-output.txt"

# ---- the C tests, built for QNX --------------------------------------------
{
  head_lines "Rulesmith: the C runtime and pump simulator tests, cross-built with qcc and run on the guest"
  echo "Built by: make qnx-test   (qcc -Vgcc_ntox86_64 -std=gnu11 -Wall -Wextra -Werror -O2 -ffp-contract=off)"
  echo "The same sources as make test-c on the host: tests/c/test_runtime.c, tests/c/test_pumpsim.c."
  echo
  gr "./test_runtime; echo \"exit status \$?\""
  gr "./test_pumpsim; echo \"exit status \$?\""
} > $E/qnx-tests.txt
echo "wrote $E/qnx-tests.txt"
tail -n 12 $E/qnx-tests.txt | grep -E 'checks passed|exit status'

# ---- the demo flow ----------------------------------------------------------
g "slog2info -c -b rulesmithd >/dev/null 2>&1; true"
{
  head_lines "Rulesmith: rulesmithd, pumpsim and rswatch on the guest (build plan W-7, W-9, W-10)"
  echo "== W-7: the resource manager serves each rule as a file"
  gr "./rulesmithd -p 30 -u 1000:1000 > rulesmithd.out 2>&1 & until [ -e /dev/rulesmith/occlusion_alarm ]; do :; done; ./rswatch /dev/rulesmith/occlusion_alarm > rswatch.out 2>&1 & ./rswatch /dev/rulesmith/occlusion_alarm > rswatch2.out 2>&1 & sleep 2; cat rulesmithd.out; ls -l /dev/rulesmith; cat /dev/rulesmith/occlusion_alarm"
  gr "pidin -p rulesmithd"
  echo "== it is not root: user ids, and the two abilities that differ from any other non-root process"
  gr "pidin -p rulesmithd users"
  gr "pidin -p rulesmithd abilities | grep -E 'pathspace|priority|public_channel| timer'"
  gr "echo 'pressure=5' > /dev/rulesmith/occlusion_alarm; echo \"exit status \$?\""
  gr "echo 'nope=1' > /dev/rulesmith/occlusion_alarm; echo \"exit status \$?\""
  gr "printf 'pressure=5\nalarm=maybe\n' > /dev/rulesmith/occlusion_alarm; echo \"exit status \$?\""
  echo
  echo "== W-9: the pump blocks its line and the alarm never sounds"
  gr "./pumpsim --rule occlusion_alarm --fault alarm-missing --at 2s --for 10s; echo \"exit status \$?\""
  gr "cat /dev/rulesmith/occlusion_alarm"
  echo
  echo "== a healthy pump: the line blocks and the alarm sounds on time"
  gr "./pumpsim --rule occlusion_alarm --fault occlusion --at 2s --for 10s; echo \"exit status \$?\""
  gr "cat /dev/rulesmith/occlusion_alarm"
  echo
  echo "== the alarm sounds, but late"
  gr "./pumpsim --rule occlusion_alarm --fault alarm-late --at 2s --for 10s; echo \"exit status \$?\""
  gr "cat /dev/rulesmith/occlusion_alarm"
  echo
  echo "== rswatch (started with rulesmithd, waits on ionotify pulses): every verdict change"
  gr "cat rswatch.out"
  echo "== a second rswatch on the same rule saw the same changes"
  gr "cmp rswatch.out rswatch2.out && echo same"
  echo
  echo "== W-10: the violation lines in the system log"
  gr "slog2info -b rulesmithd | grep 'broken at tick'"
} > $E/qnx-demo.txt
g "cat $D/rswatch.out" > $E/rswatch.txt
g "slog2info -b rulesmithd" > $E/slog2info.txt
g "cat /dev/rulesmith/occlusion_alarm /dev/rulesmith/occlusion_stop /dev/rulesmith/watchdog_alarm" > $E/status.txt
g "pidin -p rulesmithd; pidin -p rulesmithd users; pidin -p rulesmithd abilities; pidin -p rulesmithd mem" > $E/pidin.txt
qnx_clean
echo "wrote $E/qnx-demo.txt rswatch.txt slog2info.txt status.txt pidin.txt"
cat $E/rswatch.txt
