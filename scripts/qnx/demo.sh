#!/bin/bash
# The demo flows, one scene at a time, for the video captures in video/clips/.
# Each scene prints every command before running it, so a recording shows what
# was typed. Commands after "$" run on the build host (WSL2); commands after
# "qnx#" run on the QNX 8.0 guest over ssh, in the guest folder $QNX_DIR.
#
#   scripts/qnx/demo.sh 01     a real requirement -> rule draft -> timelines -> C -> qcc
#   scripts/qnx/demo.sh 02     that monitor on QNX catches a missing alarm
#   scripts/qnx/demo.sh 03     the 1 ms pump rule: status, writes, watcher, log
#   scripts/qnx/demo.sh 04     the checks on QNX: C tests, timer, host-vs-QNX verdicts
#   scripts/qnx/demo.sh 05     a second real requirement, end to end (overheat alarm, sounds late)
#   scripts/qnx/record.sh      records all four with asciinema
#
# DEMO_TYPE=1 prints commands a character at a time (for recordings).
# Needs: source ~/qnx800/qnxsdp-env.sh, a running guest, scripts/qnx/deploy.sh.
set -uo pipefail
. "$(dirname "$0")/common.sh"
cd "$REPO"
D="$QNX_DIR"
SENTENCE='A downstream occlusion alarm shall be triggered if the pump senses a downstream (patient side) occlusion exceeding Pdo = 10 psi.'
RULE=build/demo/downstream_occlusion_alarm.json
DEV=/dev/rulesmith/downstream_occlusion_alarm

rulesmith() { node --no-warnings host/rulesmith/src/cli.ts "$@"; }

typed() {
  if [ "${DEMO_TYPE:-0}" = 1 ]; then
    local s="$1" i
    for ((i = 0; i < ${#s}; i++)); do printf '%s' "${s:i:1}"; sleep 0.012; done
    printf '\n'; sleep 0.4
  else
    printf '%s\n' "$1"
  fi
}
pause() { [ "${DEMO_TYPE:-0}" = 1 ] && sleep "${1:-1.5}"; return 0; }
note() { printf '\n'; typed "## $*"; }
run() { printf '$ '; typed "$1"; eval "$1"; pause; }
grun() { printf 'qnx# '; typed "$1"; g "cd $D; $1" 2>&1; pause; }

case "${1:-}" in
01)
  mkdir -p build/demo
  printf '%s\n' "$SENTENCE" > build/demo/requirement.txt
  note "A real requirement: Open PCA Pump Requirements R7.2.0(5)"
  run 'cat build/demo/requirement.txt'
  note "The model drafts the rule once, at design time. This replays the reply saved on 2026-11-30; no model is called."
  run 'rulesmith translate "$(cat build/demo/requirement.txt)" --prompt translate.v2.md --fixtures evidence/translation-check-v2-replies --out '"$RULE"
  note "Six example timelines, three that should pass and three that should fail. A person approves these."
  run "rulesmith check $RULE"
  note "Would the timelines notice a small change to the formula?"
  run "rulesmith mutate $RULE"
  note "A plain generator, with no AI, writes the C monitor."
  run "rulesmith emit $RULE rules/occlusion_alarm.json rules/occlusion_stop.json rules/watchdog_alarm.json --out build/demo/gen"
  run "sed -n '1,3p;18,26p' build/demo/gen/rs_downstream_occlusion_alarm.c"
  run "grep -c -E 'malloc|calloc|free\\(' build/demo/gen/rs_downstream_occlusion_alarm.c"
  note "Cross-compile for QNX 8.0 with qcc, warnings as errors."
  run 'qcc -Vgcc_ntox86_64 -std=gnu11 -Wall -Wextra -Werror -O2 -ffp-contract=off -Itarget/core target/qnx/rs_resmgr.c target/qnx/rs_qnx_platform.c target/core/rs_runtime.c build/demo/gen/*.c -lm -lslog2 -o build/qnx/rulesmithd-demo'
  run 'file build/qnx/rulesmithd-demo | cut -c1-110'
  ;;
02)
  qnx_clean
  g "slog2info -c -b rulesmithd >/dev/null 2>&1; true"
  note "Copy the monitor to the QNX 8.0 guest and start it at a fixed real-time priority, as an ordinary user."
  run 'scripts/qnx/deploy.sh'
  grun 'uname -a'
  grun './rulesmithd-demo -p 30 -u 1000:1000 > rulesmithd.log 2>&1 &'
  sleep 2
  grun 'cat rulesmithd.log | tr " " "\n" | grep -v "^$" | head -12'
  note "Each rule is a file. Reading it gives the live verdict."
  grun 'ls -l /dev/rulesmith'
  grun "cat $DEV"
  note "A watcher subscribes with ionotify. Then the simulated pump blocks its line and the alarm never sounds."
  grun "./rswatch $DEV & ./pumpsim --rule downstream_occlusion_alarm --pressure downstream_pressure --alarm occlusion_alarm --fault alarm-missing --at 2s --for 4s; slay -f rswatch"
  note "The violation is in the system log, with the tick, the window and the recent inputs."
  grun "slog2info -b rulesmithd | grep 'rule downstream_occlusion_alarm broken' | cut -c61-330"
  grun "cat $DEV"
  qnx_clean
  ;;
03)
  qnx_clean
  g "slog2info -c -b rulesmithd >/dev/null 2>&1; true"
  note "rulesmithd is a QNX resource manager: one thread, SCHED_FIFO priority 30, a 1 ms timer pulse per rule. It leaves root at start."
  grun './rulesmithd -p 30 -u 1000:1000 > rulesmithd.log 2>&1 &'
  sleep 2
  grun 'pidin -p rulesmithd'
  grun 'pidin -p rulesmithd users | cut -c1-110'
  grun 'cat /dev/rulesmith/occlusion_alarm'
  note "Device processes write values to the file. A wrong name is refused and changes nothing."
  grun "echo 'pressure=5' > /dev/rulesmith/occlusion_alarm; echo \"exit status \$?\""
  grun "echo 'nope=1' > /dev/rulesmith/occlusion_alarm; echo \"exit status \$?\""
  note "The rule: pressure above 15 psi for 2 s means the alarm must sound within 1 s. Here it never does."
  grun './rswatch /dev/rulesmith/occlusion_alarm & ./pumpsim --rule occlusion_alarm --fault alarm-missing --at 2s --for 6s; slay -f rswatch'
  grun "slog2info -b rulesmithd | grep 'rule occlusion_alarm broken' | cut -c61-330"
  note "A healthy pump, alarm on time: the verdict stays SAT."
  grun './rswatch /dev/rulesmith/occlusion_alarm & ./pumpsim --rule occlusion_alarm --fault occlusion --at 2s --for 6s; slay -f rswatch'
  grun 'cat /dev/rulesmith/occlusion_alarm'
  qnx_clean
  ;;
04)
  qnx_clean
  note "The C runtime and pump simulator tests, built with qcc, run on QNX."
  grun './test_runtime'
  grun './test_pumpsim | tail -1'
  note "A 1 ms timer at priority 30 in this guest (QEMU/KVM under WSL2, not device hardware)."
  grun './p5_timer -n 10000 -p 30'
  note "The same traces through the host-built and the QNX-built monitors: every verdict must match."
  run 'RULESMITH_EQUIV_TRACES=1000 RULESMITH_EQUIV_FORMULA_TRACES=10 RULESMITH_EQUIV_OUT=build/qnx-equiv-short.txt node --no-warnings tests/ts/qnx_equiv.ts 2>/dev/null | grep -E "identical at every tick|TOTAL|differ$|DONE"'
  note "The full run, 10,000 traces per rule, is in evidence/qnx-equivalence.txt:"
  run 'tail -n 3 evidence/qnx-equivalence.txt'
  ;;
05)
  S2='If the pump gets overheated to more than Tpoh = 55 C, the pump shall issue an pump overheated alarm.'
  R2=build/demo/pump_overheat_alarm.json
  DEV2=/dev/rulesmith/pump_overheat_alarm
  mkdir -p build/demo
  printf '%s\n' "$S2" > build/demo/requirement2.txt
  qnx_clean
  g "slog2info -c -b rulesmithd >/dev/null 2>&1; true"
  note "A second real requirement: Open PCA Pump Requirements R6.4.0(8)"
  run 'cat build/demo/requirement2.txt'
  note "The saved model reply for it is replayed; no model is called."
  run 'rulesmith translate "$(cat build/demo/requirement2.txt)" --prompt translate.v2.md --fixtures evidence/translation-check-v2-replies --out '"$R2"
  run "rulesmith check $R2"
  note "Generate the C, build with qcc, copy to the guest (make qnx-demo and scripts/qnx/deploy.sh)."
  run 'scripts/qnx/deploy.sh'
  grun './rulesmithd-demo -p 30 -u 1000:1000 > rulesmithd.log 2>&1 &'
  sleep 2
  grun "cat $DEV2"
  note "The simulated pump heats up from about 38 C to 62 C. This time the alarm does sound, but late."
  grun "./rswatch $DEV2 & ./pumpsim --rule pump_overheat_alarm --pressure pump_temp --alarm overheat_alarm --scale 2 --offset 22 --fault alarm-late --at 2s --for 6s; slay -f rswatch"
  grun "slog2info -b rulesmithd | grep 'rule pump_overheat_alarm broken' | cut -c61-330"
  grun "cat $DEV2"
  qnx_clean
  ;;
*)
  sed -n '2,13p' "$0"; exit 2
  ;;
esac
