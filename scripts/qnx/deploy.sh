#!/bin/bash
# Cross-build everything for QNX and copy it to the guest (W-5, W-6).
# Needs the QNX SDP 8.0 environment (source ~/qnx800/qnxsdp-env.sh) and a
# running guest (docs/windows-runbook.md step 6).
set -euo pipefail
. "$(dirname "$0")/common.sh"
cd "$REPO"
command -v qcc >/dev/null || { echo "qcc not found: source ~/qnx800/qnxsdp-env.sh first" >&2; exit 1; }
make qnx qnx-test qnx-demo >/dev/null
make -C probes >/dev/null
qnx_clean
g "mkdir -p $QNX_DIR"
gput build/qnx/rulesmithd build/qnx/rulesmithd-demo build/qnx/pumpsim build/qnx/rswatch \
     build/qnx/test_runtime build/qnx/test_pumpsim probes/build/p3_hello probes/build/p4_attach \
     probes/build/p5_timer probes/build/p6_notify probes/build/p7_slog probes/build/p9_spin
g "ls -l $QNX_DIR" | grep -c '^-rwx' | sed 's/$/ programs on the guest/'
