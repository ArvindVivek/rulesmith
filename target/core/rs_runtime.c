/*
 * rs_runtime.c - see rs_runtime.h.
 */
#include "rs_runtime.h"

#include <math.h>
#include <stdio.h>
#include <string.h>

const char *rs_verdict_name(rs_verdict_t v)
{
    switch (v) {
    case RS_PENDING:
        return "pending";
    case RS_SAT:
        return "holds";
    case RS_VIOL:
        return "broken";
    }
    return "unknown";
}

int rs_runtime_init(rs_runtime_t *rt, const rs_monitor_desc_t *desc, void *state, size_t state_len,
                    const rs_platform_t *platform)
{
    if (rt == NULL || desc == NULL || desc->abi_version != RS_ABI_VERSION || desc->nsig > RS_MAX_SIGNALS ||
        desc->init == NULL || desc->step == NULL || desc->delay_ticks < 0) {
        return RS_EINVAL;
    }
    if (desc->state_size > 0 && (state == NULL || state_len < desc->state_size)) {
        return RS_EINVAL;
    }
    memset(rt, 0, sizeof(*rt));
    rt->desc = desc;
    rt->state = state;
    if (platform != NULL) {
        rt->platform = *platform;
    }
    rt->verdict = RS_PENDING;
    rt->last_violation_tau = -1;
    desc->init(state);
    return RS_OK;
}

int rs_runtime_find_signal(const rs_runtime_t *rt, const char *name)
{
    uint32_t i;
    if (rt == NULL || name == NULL) {
        return RS_EINVAL;
    }
    for (i = 0; i < rt->desc->nsig; i++) {
        if (strcmp(rt->desc->sig_names[i], name) == 0) {
            return (int)i;
        }
    }
    return RS_EINVAL;
}

int rs_runtime_set_input(rs_runtime_t *rt, uint32_t sig, double value)
{
    rs_change_t *c;
    if (rt == NULL || sig >= rt->desc->nsig || isnan(value)) {
        return RS_EINVAL;
    }
    if (rt->inputs[sig] == value && rt->tick > 0) {
        return RS_OK;
    }
    rt->inputs[sig] = value;
    c = &rt->history[rt->hist_head];
    c->tick = rt->tick;
    c->sig = sig;
    c->value = value;
    rt->hist_head = (rt->hist_head + 1u) % RS_HISTORY;
    if (rt->hist_count < RS_HISTORY) {
        rt->hist_count++;
    }
    return RS_OK;
}

rs_verdict_t rs_runtime_tick(rs_runtime_t *rt)
{
    rs_verdict_t prev = rt->verdict;
    rs_verdict_t now = rt->desc->step(rt->state, rt->inputs);
    int64_t tau = (int64_t)rt->tick - rt->desc->delay_ticks;
    rt->tick++;
    if (now == RS_VIOL) {
        rt->violations++;
        rt->last_violation_tau = tau;
    }
    if (now != prev) {
        rt->verdict = now;
        rt->changes++;
        if (now == RS_VIOL && rt->platform.log != NULL) {
            char line[RS_LOG_MAX];
            rs_format_violation(rt, tau, line, sizeof(line));
            rt->platform.log(rt->platform.ctx, line);
        }
        if (rt->platform.notify != NULL) {
            rt->platform.notify(rt->platform.ctx, prev, now);
        }
    }
    return now;
}

/* Append to buf at *used; returns 0 once the buffer is full. */
static int append(char *buf, size_t len, size_t *used, const char *fmt_str, const char *s, double v, uint64_t t,
                  int kind)
{
    int n;
    if (*used >= len) {
        return 0;
    }
    if (kind == 0) {
        n = snprintf(buf + *used, len - *used, fmt_str, s);
    } else {
        n = snprintf(buf + *used, len - *used, fmt_str, s, v, (unsigned long long)t);
    }
    if (n < 0 || (size_t)n >= len - *used) {
        return 0;
    }
    *used += (size_t)n;
    return 1;
}

size_t rs_format_violation(const rs_runtime_t *rt, int64_t tau, char *buf, size_t len)
{
    const rs_monitor_desc_t *d = rt->desc;
    size_t used;
    int n;
    uint32_t i;
    /* Room kept back so the "..." marker always fits. */
    const size_t reserve = 5;

    if (buf == NULL || len == 0) {
        return 0;
    }
    n = snprintf(buf, len, "rule %s broken at tick %lld (%.3f s); window ticks %lld..%lld; recent inputs:", d->name,
                 (long long)tau, (double)tau * (double)d->period_us / 1e6, (long long)tau,
                 (long long)(tau + d->delay_ticks));
    if (n < 0) {
        buf[0] = '\0';
        return 0;
    }
    if ((size_t)n >= len) {
        return len - 1;
    }
    used = (size_t)n;
    /* Newest change first, as many as fit. */
    for (i = 0; i < rt->hist_count; i++) {
        uint32_t slot = (rt->hist_head + RS_HISTORY - 1u - i) % RS_HISTORY;
        const rs_change_t *c = &rt->history[slot];
        size_t before = used;
        if (len <= reserve || !append(buf, len - reserve, &used, " %s=%g@%llu", d->sig_names[c->sig], c->value,
                                      c->tick, 1)) {
            buf[before] = '\0';
            used = before;
            append(buf, len, &used, "%s", " ...", 0.0, 0, 0);
            break;
        }
    }
    return used;
}
