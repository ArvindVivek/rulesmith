# Sourced by every shell in the Rulesmith take (see lib.sh, TAKE_RC). Short names for what the take types or
# starts off camera. Each one only shortens a real command (doc 15, sections 0 and 4.2).
# g and gput come from the repo's scripts/qnx/common.sh: one command on the guest, a copy into /data/rs.
. "$RUN_DIR/scripts/qnx/common.sh"
# qcc: the QNX SDP 8.0 environment, loaded off camera (its output and paths never reach the screen).
[ -f "$HOME/qnx800/qnxsdp-env.sh" ] && . "$HOME/qnx800/qnxsdp-env.sh" >/dev/null 2>&1
# rulesmith: the repo's command line (README, "Run it").
rulesmith() { node --no-warnings "$RUN_DIR/host/rulesmith/src/cli.ts" "$@"; }
# The take's clean working folder (demo.sh fills it): requirement.txt, links to the repo's target/ sources.
[ -n "${TAKE_WORK:-}" ] && cd "$TAKE_WORK" 2>/dev/null
# device_shell: an interactive guest shell in /data/rs with the prompt "qnx# " (panes B and C). It runs over a
# plain ssh channel (no pseudo-terminal): the local terminal echoes what is typed, sh -i prints the prompt, and
# ENV sends the prompt and errors to stdout (sh's start-up warnings about the missing tty go to /dev/null) and
# notes the shell's pid in /tmp/take-shells, so demo.sh can end it off camera (no tty: no hangup when ssh closes).
device_shell() {
  ssh -T "${QNX_SSH_OPTS[@]}" -p "$QNX_SSH_PORT" root@127.0.0.1 \
    "cd $QNX_DIR && echo 'exec 2>&1; echo \$\$ >> /tmp/take-shells' > /tmp/take-shrc && TERM=xterm PS1='qnx# ' ENV=/tmp/take-shrc exec sh -i 2>/dev/null"
}
