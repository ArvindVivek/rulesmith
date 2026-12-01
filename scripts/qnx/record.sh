#!/bin/bash
# Record the five demo scenes (scripts/qnx/demo.sh) as asciinema casts plus
# plain-text transcripts in video/clips/ (build plan W-12).
#
#   scripts/qnx/record.sh [scene...]      default: 01 02 03 04 05
#
# Needs asciinema (apt install asciinema), the QNX SDP environment, a running
# guest and scripts/qnx/deploy.sh. Play a cast with: asciinema play <file>.
set -euo pipefail
. "$(dirname "$0")/common.sh"
cd "$REPO"
mkdir -p video/clips
declare -A NAME=([01]=sentence-to-c [02]=qnx-catches-violation [03]=qnx-pump-rule [04]=qnx-checks [05]=second-requirement)
declare -A TITLE=(
  [01]="Rulesmith: a real requirement to a rule draft, six timelines and generated C"
  [02]="Rulesmith: the generated monitor on QNX 8.0 catches a missing alarm"
  [03]="Rulesmith: the 1 ms pump rule on QNX 8.0 - status, writes, watcher, system log"
  [04]="Rulesmith: checks on QNX 8.0 - C tests, timer, host-built vs QNX-built verdicts"
  [05]="Rulesmith: a second real requirement to a monitor on QNX 8.0 that catches a late alarm"
)
[ $# -gt 0 ] || set -- 01 02 03 04 05
for s in "$@"; do
  base="video/clips/$s-${NAME[$s]}"
  asciinema rec -q --overwrite --cols 132 --rows 36 -t "${TITLE[$s]}" -c "DEMO_TYPE=1 scripts/qnx/demo.sh $s" "$base.cast"
  {
    echo "${TITLE[$s]}"
    echo "Transcript of $base.cast, recorded $(date -u +%Y-%m-%dT%H:%M:%SZ) at commit $(git rev-parse --short HEAD) by scripts/qnx/record.sh."
    echo "\"\$\" lines ran on the build host (WSL2 Ubuntu); \"qnx#\" lines ran on the guest over ssh, in $QNX_DIR."
    echo "rulesmith = node --no-warnings host/rulesmith/src/cli.ts"
    qnx_setup_line
    echo
    asciinema cat "$base.cast" | tr -d '\r'
  } > "$base.txt"
  echo "wrote $base.cast and $base.txt ($(grep -c . "$base.txt") lines)"
done
