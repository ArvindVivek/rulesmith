/*
 * rs_dcmd.h - the binary interface of /dev/rulesmith/<rule>, shared by
 * rulesmithd and its clients (pumpsim, rswatch, device processes).
 *
 * RS_DCMD_SET_INPUTS latches a batch of input values; RS_DCMD_GET_STATUS
 * returns a snapshot of the monitor. Signal indexes follow the order of
 * `signals=` in the text status line. See docs/design.md sections 6.3 and 6.4.
 */
#ifndef RS_DCMD_H
#define RS_DCMD_H

#include <stdint.h>

#include <devctl.h>

#include "rs_monitor.h"
#include "rs_runtime.h"

#ifdef __cplusplus
extern "C" {
#endif

/* One input value. 16 bytes; clients zero the 4 bytes of padding. */
typedef struct rs_input {
    uint32_t sig;   /* index into the rule's signals */
    double value;   /* must not be NaN */
} rs_input_t;

/* Data: 1 to RS_MAX_SIGNALS rs_input_t entries; n_bytes is a multiple of
   sizeof(rs_input_t). The whole batch is checked before any value latches. */
#define RS_DCMD_SET_INPUTS __DIOT(_DCMD_MISC, 0x01, rs_input_t[RS_MAX_SIGNALS])

typedef struct rs_status {
    uint32_t abi_version;          /* RS_ABI_VERSION */
    uint32_t verdict;              /* rs_verdict_t */
    uint64_t tick;
    uint64_t violations;
    uint64_t changes;
    int64_t  last_violation_tau;   /* -1 if none */
    int64_t  delay_ticks;
    uint32_t period_us;
    uint32_t overruns;
} rs_status_t;

#define RS_DCMD_GET_STATUS __DIOF(_DCMD_MISC, 0x02, rs_status_t)

_Static_assert(sizeof(rs_input_t) == 16, "rs_input_t must be 16 bytes");

#ifdef __cplusplus
}
#endif

#endif /* RS_DCMD_H */
