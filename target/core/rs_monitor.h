/*
 * rs_monitor.h - the interface every generated Rulesmith monitor implements.
 *
 * A monitor is plain C99 with no allocation, no I/O and no OS calls. It owns
 * a fixed-size state block, which the caller provides, and is stepped once
 * per tick with the latest value of every input signal. Each step returns the
 * verdict for the instant delay_ticks ticks ago, because a rule that looks
 * ahead by D ticks can only be decided D ticks later.
 *
 * The same object code runs on the Mac (tests) and on QNX (inside the
 * resource manager in target/qnx). See docs/design.md section 5.
 */
#ifndef RS_MONITOR_H
#define RS_MONITOR_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define RS_ABI_VERSION 1u

typedef enum rs_verdict {
    RS_PENDING = 0, /* not enough samples yet to decide this instant */
    RS_SAT = 1,     /* the rule holds at the reported instant */
    RS_VIOL = 2     /* the rule is broken at the reported instant */
} rs_verdict_t;

typedef struct rs_monitor_desc {
    uint32_t abi_version;          /* RS_ABI_VERSION */
    const char *name;              /* rule name, lower_snake_case */
    const char *text;              /* the formula as written */
    uint32_t period_us;            /* tick length in microseconds */
    uint32_t nsig;                 /* number of input signals */
    const char *const *sig_names;  /* nsig names, in input order */
    int64_t delay_ticks;           /* look-ahead D: verdicts trail input by D ticks */
    size_t state_size;             /* bytes the caller must provide */
    /* Reset the state to the start of a run. */
    void (*init)(void *state);
    /* Consume one tick of inputs (nsig values) and return the verdict for
       instant (tick - delay_ticks), or RS_PENDING while tick < delay_ticks.
       Runs in constant time and touches only *state. */
    rs_verdict_t (*step)(void *state, const double *inputs);
} rs_monitor_desc_t;

#ifdef __cplusplus
}
#endif

#endif /* RS_MONITOR_H */
