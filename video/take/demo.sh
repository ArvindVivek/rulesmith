#!/bin/bash
# The Rulesmith demo take ("The margin", qnx-hackathon docs/15-demo-take-films.md section 4.2): one continuous
# screen recording of a real terminal session, from the requirement sentence to a violation caught on the QNX 8.0
# guest. Writes video/footage/take.mp4 and take.events.json. See video/take/README.md.
#
# Run in WSL (Ubuntu), with the guest up and the repo's programs deployed:
#   GUEST_CPUS=4 ~/bin/qnx-guest.sh start rulesmith 2304
#   (. ~/qnx800/qnxsdp-env.sh; ~/qnx/rulesmith/scripts/qnx/deploy.sh)
#   bash ".../rulesmith/video/take/demo.sh"     # RUN_DIR defaults to ~/qnx/rulesmith (the built clone)
#   ~/bin/qnx-guest.sh stop rulesmith
# Step 2 makes one live model call (ANTHROPIC_API_KEY must be in the environment; it is never printed).
# TAKE_AI=saved replays the saved reply instead (no model call; the film then labels it "saved model reply").
# TAKE_REHEARSE=1 stops after step 2 when TAKE_STOP_AFTER=2 is set, and writes to TAKE_OUT (set it to a temp folder).
#
# The dwells (take_pause) set how long each paragraph's footage is (doc 15 section 4.3).
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

# ---------- look (doc 15 section 4.2 and video/src/kit/theme.ts) ----------
TAKE_FONT="IBM Plex Mono"
TAKE_FONT_SIZE=31           # 113 x 31 cells of 25 x 50 px on the 2880 x 1620 display (one row is the status line)
TAKE_SCALE_HEIGHT=0.9       # the installed Plex Mono makes a 55 px row at 1.0; 0.9 gives the 50 px row the layout uses
TAKE_BG="#161f33"
TAKE_FG="#eef1f6"
TAKE_CURSOR="#5fc9c2"
TAKE_PALETTE=('#1c2740' '#f08a80' '#6fcf8e' '#e08a45' '#7fa8d8' '#c9a0dc' '#5fc9c2' '#c8d0de'
              '#6b7891' '#f5a49c' '#8fdca6' '#eca46a' '#9dbde3' '#d8b8e6' '#86d8d2' '#eef1f6')
TAKE_PS1='\[\e[36m\]$\[\e[0m\] '
TAKE_TYPE_MIN_MS=45         # about 16 characters a second, with jitter (doc 15: 14 to 18)
TAKE_TYPE_MAX_MS=80
TAKE_MAX_MB=58
TAKE_TMUX_CONF="$HERE/tmux.conf"
TAKE_RC="$HERE/rc.sh"
: "${RUN_DIR:=$HOME/qnx/rulesmith}"
export TAKE_WORK="${TAKE_WORK:-$HOME/rs-take}"
. "$HERE/lib.sh"
. "$RUN_DIR/scripts/qnx/common.sh"

AI=${TAKE_AI:-live}
STOP_AFTER=${TAKE_STOP_AFTER:-99}
g true 2>/dev/null || take_die "the QNX guest does not answer on port $QNX_SSH_PORT: GUEST_CPUS=4 ~/bin/qnx-guest.sh start rulesmith $QNX_SSH_PORT"
g "ls $QNX_DIR/pumpsim $QNX_DIR/rswatch" >/dev/null 2>&1 || take_die "pumpsim and rswatch are not on the guest: scripts/qnx/deploy.sh"
[ -f "$HOME/qnx800/qnxsdp-env.sh" ] || take_die "no QNX SDP at ~/qnx800 (step 6 cross-compiles with qcc)"
[ "$AI" != live ] || [ -n "${ANTHROPIC_API_KEY:-}" ] || take_die "step 2 is a live model call: ANTHROPIC_API_KEY must be in the environment"

# ---------- the clean working folder ----------
rm -rf "$TAKE_WORK"
mkdir -p "$TAKE_WORK"
# Open PCA Pump Requirements R7.2.0(5), word for word (evidence/demo-drafted-rule.txt).
echo 'A downstream occlusion alarm shall be triggered if the pump senses a downstream (patient side) occlusion exceeding Pdo = 10 psi.' >"$TAKE_WORK/requirement.txt"
ln -s "$RUN_DIR/target" "$TAKE_WORK/target"
ln -s "$RUN_DIR/evidence" "$TAKE_WORK/evidence"
# On the guest: nothing of ours running, an empty rulesmithd log, no monitor from an earlier take.
qnx_clean
g 'kill -9 $(cat /tmp/take-shells) 2>/dev/null; rm -f /tmp/take-shells; true'
g "rm -f $QNX_DIR/rulesmithd-demo; slog2info -c -b rulesmithd >/dev/null 2>&1; true"

# Waits until the last non-empty line of a pane is a bare prompt (the command has finished).
last_line_is_prompt() { tm capture-pane -p -t "$1" | sed '/^[[:space:]]*$/d' | tail -1 | grep -Eq "^$2 *$"; }
wait_idle() { # pane prompt-regex [timeout]
  local end=$((SECONDS + ${3:-30}))
  until last_line_is_prompt "$1" "$2"; do
    [ $SECONDS -gt $end ] && take_die "pane $1 did not return to its prompt"
    sleep 0.1
  done
}
count_in() { tm capture-pane -p -J -t "$1" -S -3000 | grep -Ec -- "$2"; }
wait_count() { # pane regex count [timeout]: waits until the pane holds at least <count> lines matching
  local end=$((SECONDS + ${4:-30}))
  until [ "$(count_in "$1" "$2")" -ge "$3" ]; do
    [ $SECONDS -gt $end ] && take_die "timed out waiting for line $3 of /$2/ in pane $1"
    sleep 0.05
  done
}
# The visible rows (0-based) of pane $1 from the last line matching $2 to the row before the next line matching $3.
rows_between() {
  tm capture-pane -p -t "$1" | awk -v a="$2" -v b="$3" '$0 ~ a { s = NR; e = 0 } s && !e && NR > s && $0 ~ b { e = NR - 1 } END { if (!s || !e) exit 1; print s - 1, e - s + 1 }'
}
# The six check rows: "offset:P|F" per row, offsets in rows from the first row (wrapped rows are skipped).
check_rows() {
  tm capture-pane -p -t "$1" | awk '/^  (ok|FAIL) / { if (!s) s = NR; v = v (v ? "," : "") (NR - s) ":" ($0 ~ /expected pass|^  (ok|FAIL) +pass/ ? "P" : "F") } END { print v }'
}
first_row() { tm capture-pane -p -t "$1" | awk -v re="$2" '$0 ~ re { print NR - 1; exit }'; }

take_start
A=$TAKE_PANE0
take_title "$A" "design"
B=$(take_split h 44 "device")
tm resize-pane -t "$B" -x 50
take_focus "$B"
C=$(take_split v 44 "verdict")
tm resize-pane -t "$C" -y 12
# Off camera: guest shells in B and C (sh -i over ssh, in /data/rs), the build host in A.
take_send "$B" "clear; device_shell"
take_send "$C" "clear; device_shell"
take_wait_for "$B" 'qnx# *$' 20
take_wait_for "$C" 'qnx# *$' 20
take_send "$B" "clear"
take_send "$C" "clear"
take_clear "$A"
sleep 2
take_log "panes: A $(tm display -p -t "$A" '#{pane_width}x#{pane_height}'), B $(tm display -p -t "$B" '#{pane_width}x#{pane_height}'), C $(tm display -p -t "$C" '#{pane_width}x#{pane_height}')"
read -r -a BOXA < <(take_cellbox "$A" 0 0 "$(tm display -p -t "$A" '#{pane_width}')" "$(tm display -p -t "$A" '#{pane_height}')")
read -r -a BOXB < <(take_cellbox "$B" 0 0 "$(tm display -p -t "$B" '#{pane_width}')" "$(tm display -p -t "$B" '#{pane_height}')")
read -r -a BOXC < <(take_cellbox "$C" 0 0 "$(tm display -p -t "$C" '#{pane_width}')" "$(tm display -p -t "$C" '#{pane_height}')")
take_focus "$A"
sleep 0.5

take_record_start
take_mark pane-a --box "${BOXA[@]}"
take_mark pane-b --box "${BOXB[@]}"
take_mark pane-c --box "${BOXC[@]}"
take_mark pane-bc --box "${BOXB[0]}" "${BOXB[1]}" "${BOXB[2]}" $(( BOXC[1] + BOXC[3] - BOXB[1] ))
take_pause 1.0

# ---- 1. A: the requirement ----
take_mark sentence-type
take_type "$A" "fold -s -w 56 requirement.txt"
take_wait_for "$A" 'Pdo = 10 psi' 10
take_mark sentence --block "$A" '^A downstream occlusion' 'Pdo = 10 psi'
take_pause 3.0

# ---- 2. A: the model drafts the rule (hero) ----
if [ "$AI" = live ]; then
  CMD2='RULESMITH_AI=live rulesmith translate "$(cat requirement.txt)" --prompt translate.v2.md --out rule.json | tail -n +2'
else
  CMD2='rulesmith translate "$(cat requirement.txt)" --prompt translate.v2.md --fixtures evidence/translation-check-v2-replies --out rule.json | tail -n +2'
fi
take_mark ai-type
take_type "$A" "$CMD2"
take_mark ai-start --block "$A" '^[$] .*translate' 'tail -n [+]2'
[ "$AI" = live ] && take_mark ai-live   # step 2 is a live model call (the film labels it so; without this mark, "saved model reply")
take_wait_for "$A" '^wrote +rule.json' 120
wait_idle "$A" '\$' 10
take_mark ai-done --line "$A" '^checks'
screen=$(tm capture-pane -p -J -t "$A" -S -200)
grep -Eq '^limit +[a-z_]+ = 10 \(stated\)' <<<"$screen" || take_die "the draft has no stated 10 psi limit: record the take again"
grep -Eq '^limit .*\(assumed\)' <<<"$screen" || take_die "the draft assumes no time limit: record the take again"
grep -Eq '6 of 6 example timelines' <<<"$screen" || take_die "the draft's timelines are not 6 of 6: record the take again"
take_mark assumed --line "$A" '^limit .*[(]assumed[)]' --value "$A" '^limit .*[(]assumed[)]' '= [0-9.]+ *[a-z]*'
read -r fr fn < <(rows_between "$A" '^formula' '^assumption 1') || take_die "no formula block on screen"
take_mark formula --box $(take_cellbox "$A" 0 "$fr" "$(tm display -p -t "$A" '#{pane_width}')" "$fn")
take_mark checks --line "$A" '^checks'
# The names the draft chose and its stated limit, read from the rule file (the first real signal is the pressure, the first bool the alarm).
read -r RULE PRES ALARM LIMIT < <(node -e 'const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); const s = r.signals; console.log(r.name, s.find((x) => x.type === "real").name, s.find((x) => x.type === "bool").name, parseFloat(r.params.find((x) => x.source === "stated").value))' "$TAKE_WORK/rule.json") || take_die "cannot read rule.json"
[ "$LIMIT" = 10 ] || take_die "the draft's stated limit is $LIMIT, not 10"
take_log "rule $RULE, pressure $PRES, alarm $ALARM, limit $LIMIT"
take_pause 8.0
[ "$STOP_AFTER" -le 2 ] && { take_record_stop; exit 0; }

# ---- 3. A: six timelines and the mutation check ----
take_mark check-type
take_type "$A" "rulesmith check rule.json"
wait_idle "$A" '\$' 20
[ "$(count_in "$A" '^  ok ')" -ge 6 ] || take_die "not all six timelines are ok: record the take again"
r0=$(first_row "$A" '^  (ok|FAIL) ')
rows=$(check_rows "$A")
rp=$(tm capture-pane -p -t "$A" | awk 'NF { r = NR - 1 } END { print r }')   # the prompt row
take_mark six --box $(take_cellbox "$A" 0 "$r0" "$(tm display -p -t "$A" '#{pane_width}')" $(( rp - r0 ))) --set "$rows"
if tm capture-pane -p -t "$A" | grep -Eq '^  ok +[a-z_]*late'; then
  take_mark late-row --match "$A" '^  ok +[a-z_]*late' 'ok +[a-z_]*late[a-z_]*'
else
  take_mark late-row --match "$A" '^  ok .*expected fail' 'ok +[a-z_]+'
fi
take_pause 6.0
take_mark mutate-type
take_type "$A" "rulesmith mutate rule.json"
wait_idle "$A" '\$' 60
take_mark mutate --line "$A" 'small changes' --value "$A" 'small changes' '^[0-9]+ of [0-9]+'
take_pause 4.5

# ---- 4. A: the generator writes C; qcc builds it for QNX ----
take_mark emit-type
take_type "$A" "rulesmith emit rule.json --out gen"
wait_idle "$A" '\$' 20
take_mark emit --block "$A" "^wrote gen/rs_$RULE" '^wrote gen/rs_rules.c'
take_pause 1.5
take_type "$A" "sed -n 3p gen/rs_$RULE.c"
wait_idle "$A" '\$' 10
take_mark state --match "$A" '^/[*] period' 'state [0-9]+ bytes' --value "$A" '^/[*] period' '[0-9]+ bytes'
take_pause 3.0
take_type "$A" "grep -c -E 'malloc|calloc|free\(' gen/rs_$RULE.c"
wait_idle "$A" '\$' 10
take_mark zero --line "$A" '^0$'
take_pause 3.0
take_mark qcc-type
take_type "$A" "qcc -Vgcc_ntox86_64 -std=gnu11 -Wall -Wextra -Werror -O2 -ffp-contract=off -Itarget/core target/qnx/rs_resmgr.c target/qnx/rs_qnx_platform.c target/core/rs_runtime.c gen/*.c -lm -lslog2 -o rulesmithd-demo"
take_mark qcc --match "$A" '^[$] qcc -Vgcc' 'qcc -Vgcc_ntox86_64 -std=gnu11 -Wall -Wextra'
wait_idle "$A" '\$' 180
tm capture-pane -p -J -t "$A" | sed '/^[[:space:]]*$/d' | tail -2 | head -1 | grep -Eq '^[$] qcc .*rulesmithd-demo *$' || take_die "qcc printed something (a warning is an error): record the take again"
[ -x "$TAKE_WORK/rulesmithd-demo" ] || take_die "qcc wrote no rulesmithd-demo"
take_type "$A" "gput rulesmithd-demo"
wait_idle "$A" '\$' 30
take_mark copied
take_pause 2.5

# ---- 5. B: the monitor as a resource manager (hero) ----
take_mark daemon-type
take_type "$B" "./rulesmithd-demo -p 30 -u 1000:1000 & sleep 1"
take_mark daemon
take_wait_for "$B" 'rulesmithd: serving' 10
wait_idle "$B" 'qnx#' 10
take_mark serving --line "$B" 'rulesmithd: serving'
take_pause 2.0
take_type "$B" "ls -l /dev/rulesmith"
take_wait_for "$B" "qnxuser.*$RULE|qnxuser" 10
sleep 0.4
take_mark files --line "$B" '^c.* qnxuser '
take_pause 3.0
take_type "$B" "cat /dev/rulesmith/$RULE"
take_wait_for "$B" "^rule=$RULE verdict=" 10
take_mark status --match "$B" "^rule=$RULE verdict=" 'verdict=SAT'
take_pause 3.5
take_mark live-type
take_type "$C" "while :; do cut -d' ' -f2-3 /dev/rulesmith/$RULE; sleep 0.5; done"
take_wait_for "$C" '^verdict=SAT tick=' 10
take_mark live --line "$C" '^verdict=SAT tick='
take_pause 6.0

# ---- 6. B: the simulated pump; the alarm never sounds (hero) ----
take_mark watch-type
take_type "$B" "./rswatch /dev/rulesmith/$RULE & sleep 1"
take_wait_for "$B" '^verdict=SAT$' 10
wait_idle "$B" 'qnx#' 10
take_mark watch --line "$B" '^verdict=SAT$'
take_pause 1.5
take_mark pump-type
take_type "$B" "./pumpsim --rule $RULE --pressure $PRES --alarm $ALARM --fault alarm-missing --at 2s --for 4s"
take_mark pump
take_wait_for "$B" 'fault alarm-missing starts at' 15
take_mark fault-start --line "$B" 'fault alarm-missing starts at'
take_wait_for "$B" 'SAT -> VIOL tick=' 10
take_mark viol --line "$B" 'SAT -> VIOL tick=' --value "$B" 'SAT -> VIOL tick=' 'tick=[0-9]+'
take_wait_for "$C" '^verdict=VIOL' 5
take_mark viol-c --line "$C" '^verdict=VIOL'
take_wait_for "$B" 'fault alarm-missing ends at' 10
take_mark fault-end --line "$B" 'fault alarm-missing ends at'
take_wait_for "$B" 'VIOL -> SAT tick=' 5
take_mark sat-again --line "$B" 'VIOL -> SAT tick='
take_wait_for "$B" 'done after [0-9]+ ticks' 10
take_mark pump-done --line "$B" 'done after [0-9]+ ticks'
wait_idle "$B" 'qnx#' 10
take_pause 2.0

# ---- 7. B: the system log, a pump whose alarm sounds in time, the priority ----
take_mark slog-type
take_type "$B" "slog2info -b rulesmithd | grep broken | cut -c81- | cut -d' ' -f1-15"
take_wait_for "$B" "rule $RULE broken at tick" 10
wait_idle "$B" 'qnx#' 10
read -r sr sn < <(rows_between "$B" '^rule [a-z_]+ broken at tick' '^qnx#') || take_die "no log line on screen"
take_mark slog --box $(take_cellbox "$B" 0 "$sr" "$(tm display -p -t "$B" '#{pane_width}')" "$sn")
take_pause 4.0
NV=$(count_in "$B" 'SAT -> VIOL')
take_mark healthy-type
take_type "$B" "./pumpsim --rule $RULE --pressure $PRES --alarm $ALARM --fault occlusion --at 2s --for 4s --limit $LIMIT --hold 0s"
take_mark healthy-start
take_wait_for "$B" 'fault occlusion starts at' 15
take_mark healthy-fault --line "$B" 'fault occlusion starts at'
wait_count "$B" 'done after [0-9]+ ticks' 2 20
take_mark healthy-done --line "$B" 'done after [0-9]+ ticks'
wait_idle "$B" 'qnx#' 10
[ "$(count_in "$B" 'SAT -> VIOL')" -eq "$NV" ] || take_die "the healthy run reported a violation: record the take again"
take_pause 2.5
take_type "$B" "clear"
take_pause 0.5
take_mark prio-type
# One row of the process list: name, priority, user and group (the full pidin table is wider than the pane).
take_type "$B" 'pidin -p rulesmithd-demo -F "%N %p %U %V"'
wait_idle "$B" 'qnx#' 10
take_mark prio --match "$B" '^rulesmithd-demo +30f ' '30f'
take_mark users --line "$B" '^rulesmithd-demo +30f +1000 +1000 *$'
take_pause 6.0

take_record_stop
# Off camera: end the guest shells of B and C (and the loop in C), the watcher and the monitor.
g 'kill -9 $(cat /tmp/take-shells) 2>/dev/null; rm -f /tmp/take-shells; true'
qnx_clean
