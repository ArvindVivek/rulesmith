# Shared by the scripts in this folder. Source it; do not run it.
#
# The guest is a QNX 8.0 x86_64 image running under QEMU with KVM inside WSL2
# (docs/windows-runbook.md). These scripts reach it over ssh as root.
#   QNX_SSH_PORT  the forwarded ssh port (default 2304)
#   QNX_SSH_KEY   the private key the image was built with (~/.ssh/id_ed25519)
#   QNX_DIR       a writable folder on the guest (/data/rs; the root file
#                 system is a read-only image)

QNX_SSH_PORT="${QNX_SSH_PORT:-2304}"
QNX_SSH_KEY="${QNX_SSH_KEY:-$HOME/.ssh/id_ed25519}"
QNX_DIR="${QNX_DIR:-/data/rs}"
QNX_SSH_OPTS=(-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o BatchMode=yes -i "$QNX_SSH_KEY")

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

# Run a command on the guest.
g() { ssh "${QNX_SSH_OPTS[@]}" -p "$QNX_SSH_PORT" root@127.0.0.1 "$@"; }

# Copy files to the guest folder, or one file back (gget <guest file> <local file>).
gput() { scp -q "${QNX_SSH_OPTS[@]}" -P "$QNX_SSH_PORT" "$@" "root@127.0.0.1:$QNX_DIR/"; }
gget() { scp -q "${QNX_SSH_OPTS[@]}" -P "$QNX_SSH_PORT" "root@127.0.0.1:$1" "$2"; }

# One line that says what the numbers were measured on.
qnx_setup_line() {
  echo "QNX guest: $(g uname -a)"
  echo "           QEMU $(qemu-system-x86_64 --version 2>/dev/null | sed -n '1s/.*version \([0-9.]*\).*/\1/p') with KVM, inside WSL2 ($(uname -r)) on Windows 11, so KVM is nested under Hyper-V;"
  echo "           $(g pidin info | sed -n '1p' | sed 's/  */ /g'); $(g pidin info | grep -c '^Processor') virtual CPUs"
}

# Stop anything of ours that is still running on the guest.
qnx_clean() { g 'slay -f rulesmithd rulesmithd-demo rswatch pumpsim p4_attach p6_notify p9_spin >/dev/null 2>&1; true'; }
