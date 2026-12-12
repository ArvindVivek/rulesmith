#!/bin/bash
# Show that rulesmithd does not run as root, and which abilities it keeps.
# Writes evidence/unprivileged.txt. Run deploy.sh first.
#
#   scripts/qnx/unprivileged.sh
set -uo pipefail
. "$(dirname "$0")/common.sh"
cd "$REPO"
D="$QNX_DIR"
OUT=evidence/unprivileged.txt
gr() { echo "# $1"; g "cd $D; $1" 2>&1; }
qnx_clean
{
  echo "Rulesmith: rulesmithd runs as an ordinary user and keeps one ability"
  echo "Run $(date -u +%Y-%m-%dT%H:%M:%SZ) at commit $(git rev-parse --short HEAD)$(git status --porcelain --untracked-files=no -- . ':!evidence' | grep -q . && echo ' (with uncommitted changes)') by scripts/qnx/unprivileged.sh"
  qnx_setup_line
  echo
  echo "== 1. Started by root with -u 1000:1000 (qnxuser), priority 30: it serves the rules as uid 1000"
  gr "./rulesmithd -p 30 -u 1000:1000 > rulesmithd.out 2>&1 & sleep 2; cat rulesmithd.out"
  gr "pidin -p rulesmithd -F '%a %N %I %p %J'"
  gr "pidin -p rulesmithd users"
  echo "   Abilities (pidin columns: R allowed for root, N allowed for non-root, L locked, I inherited)."
  echo "   Lines with N are what this process may do now that it is not root:"
  gr "pidin -p rulesmithd abilities | grep -E '^ *[a-z_/-]+  .N'"
  echo "   and the two this program asks about, for comparison:"
  gr "pidin -p rulesmithd abilities | grep -E ' (pathspace|priority) '"
  gr "ls -l /dev/rulesmith"
  gr "cat /dev/rulesmith/occlusion_alarm"
  gr "echo 'pressure=5' > /dev/rulesmith/occlusion_alarm; echo \"exit status \$?\""
  gr "./pumpsim --rule occlusion_alarm --fault alarm-missing --at 1s --for 4s > /dev/null; cat /dev/rulesmith/occlusion_alarm"
  gr "slog2info -b rulesmithd | grep -c 'rule occlusion_alarm broken'"
  g "slay -f rulesmithd >/dev/null 2>&1; true"; sleep 1
  echo
  echo "== 2. Control: the same user with no ability (started with on -u) cannot attach the paths"
  gr "on -u 1000:1000 ./rulesmithd -p 30; echo \"exit status \$?\""
  echo
  echo "== 3. A shell of an ordinary non-root process, for comparison: pathspace has no N"
  gr "on -u 1000:1000 pidin -p pidin abilities | grep -E ' (pathspace|priority|public_channel) '"
  echo
  echo "== 4. Priority: 63 is the highest any user may ask for; above it the priority ability is kept too"
  for p in 63 64; do
    gr "./rulesmithd -p $p -u 1000:1000 > rulesmithd.out 2>&1 & sleep 2; sed 's|serving .* at|serving the three rules at|' rulesmithd.out; pidin -p rulesmithd -F '%N %p'; pidin -p rulesmithd abilities | grep -E ' (pathspace|priority) '; slay -f rulesmithd"
    sleep 1
  done
  gr "on -u 1000:1000 ./p5_timer -n 100 -p 64; echo \"exit status \$?\""
  echo
  echo "== 5. -u is refused unless started by root"
  gr "on -u 1000:1000 ./rulesmithd -p 30 -u 1001; echo \"exit status \$?\""
} > "$OUT"
qnx_clean
cat "$OUT"
