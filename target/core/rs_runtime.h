/*
 * rs_runtime.h - the portable layer between a monitor and its host.
 *
 * It latches the latest value of each input, steps the monitor once per tick,
 * tracks verdict changes and violations, and keeps a short record of recent
 * input changes so a violation report can show what led up to it. The host
 * (the QNX resource manager, or a test) supplies the tick and two callbacks:
 * one to write a log line, one to tell subscribers the verdict changed.
 *
 * Nothing here allocates; every buffer is fixed at compile time.
 */
#ifndef RS_RUNTIME_H
#define RS_RUNTIME_H

#include "rs_monitor.h"

#ifdef __cplusplus
extern "C" {
#endif

#define RS_MAX_SIGNALS 32   /* inputs per rule; matches the generator's limit */
#define RS_HISTORY 64       /* input change points kept for violation reports */
#define RS_LOG_MAX 506      /* measured on QNX 8.0: slog2info shows at most 505 characters of one slog2f line */

#define RS_OK 0
#define RS_EINVAL (-1)      /* bad argument: unknown signal, NaN, short state */

typedef struct rs_change {
    uint64_t tick;
    uint32_t sig;
    double value;
} rs_change_t;

typedef struct rs_platform {
    void *ctx;
    /* One complete line, at most RS_LOG_MAX bytes including the NUL. */
    void (*log)(void *ctx, const char *line);
    /* Called once per verdict change, after the change is recorded. */
    void (*notify)(void *ctx, rs_verdict_t from, rs_verdict_t to);
} rs_platform_t;

typedef struct rs_runtime {
    const rs_monitor_desc_t *desc;
    void *state;
    rs_platform_t platform;
    double inputs[RS_MAX_SIGNALS];
    uint64_t tick;                /* ticks stepped so far */
    rs_verdict_t verdict;         /* verdict from the latest tick */
    uint64_t violations;          /* instants found broken */
    uint64_t changes;             /* verdict changes */
    int64_t last_violation_tau;   /* instant of the latest violation, or -1 */
    rs_change_t history[RS_HISTORY];
    uint32_t hist_head;           /* next slot to write */
    uint32_t hist_count;
} rs_runtime_t;

/* state must point to at least desc->state_size bytes, suitably aligned for
   any type (as from a static array of max_align_t or a union). */
int rs_runtime_init(rs_runtime_t *rt, const rs_monitor_desc_t *desc, void *state, size_t state_len,
                    const rs_platform_t *platform);

/* Latch a new value for one input; it is used from the next tick on. */
int rs_runtime_set_input(rs_runtime_t *rt, uint32_t sig, double value);

/* Look up an input by name; returns its index or RS_EINVAL. */
int rs_runtime_find_signal(const rs_runtime_t *rt, const char *name);

/* Step the monitor once with the latched inputs. */
rs_verdict_t rs_runtime_tick(rs_runtime_t *rt);

/* Write a one-line violation report for instant tau into buf (always NUL
   terminated, never more than len bytes). Returns the length written. */
size_t rs_format_violation(const rs_runtime_t *rt, int64_t tau, char *buf, size_t len);

const char *rs_verdict_name(rs_verdict_t v);

#ifdef __cplusplus
}
#endif

#endif /* RS_RUNTIME_H */
