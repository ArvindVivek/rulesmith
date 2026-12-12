/*
 * pumpsim.c - the simulated infusion pump. See pumpsim.h.
 *
 * The rule it feeds (rules/occlusion_alarm.json):
 *   always ((historically[0s, 2s] (pressure > 15)) implies eventually[0s, 1s] alarm)
 */
#include "pumpsim.h"

#include <stddef.h>
#include <string.h>

/* A healthy line idles low. It must start low: a clipped "historically" window
   is true at the start of a trace, so a high start would trip the rule at once. */
#define PS_BASE 8.0

/* Small steady wobble so the signal looks alive. 0.5 keeps the idle level at most
   8.5, under any allowed limit (the default is 15), so a healthy pump can never trip the rule. */
#define PS_WOBBLE_AMPLITUDE 0.5

/* One full wobble cycle. 400 ms is slow enough to look like a pump stroke and
   is an exact count of ticks at the demo's 1 ms period. */
#define PS_WOBBLE_PERIOD_US 400000u

/* The level a blocked line climbs to. 20 is well over the default limit, so the crossing
   is clean and the pressure stays above 15 for the whole fault window. */
#define PS_PEAK 20.0

/* Time to climb from idle to the peak, and to fall back. 100 ms means the
   pressure crosses 15 about 58 ms after the fault starts: short and fixed. */
#define PS_RAMP_US 100000u

/* The hold (ps_config_t.hold_us, by default occlusion_alarm's occl_hold of 2 s): pressure
   must stay above the limit this long before an alarm is owed. */

/* On-time alarm reaction after the hold. 200 ms is well inside the 1 s deadline. */
#define PS_REACTION_US 200000u

/* Late alarm delay after the hold. 1.5 s is past the 1 s deadline, so the rule breaks. */
#define PS_LATE_US 1500000u

/* The demo rule's tick, used when the caller passes a zero period. */
#define PS_DEFAULT_PERIOD_US 1000u

/* Wobble in [-PS_WOBBLE_AMPLITUDE, +PS_WOBBLE_AMPLITUDE]: a triangle wave, so no math library is needed. */
static double wobble(uint64_t time_us)
{
    uint64_t phase = time_us % PS_WOBBLE_PERIOD_US;
    uint64_t half = PS_WOBBLE_PERIOD_US / 2u;
    double frac = (double)(phase < half ? phase : PS_WOBBLE_PERIOD_US - phase) / (double)half; /* 0..1..0 */

    return (frac - 0.5) * 2.0 * PS_WOBBLE_AMPLITUDE;
}

/* How far into the fault the pressure is: 0 is idle, 1 is the peak. Ramps up
   from the start of the window and, after it ends, back down from wherever it got to. */
static double fault_level(const ps_state_t *s, uint64_t time_us)
{
    double level_at_end;
    uint64_t since_end;
    uint64_t fault_for_us;

    if (s->fault == PS_FAULT_NONE || time_us < s->fault_at_us) {
        return 0.0;
    }
    fault_for_us = s->fault_end_us - s->fault_at_us;
    if (time_us < s->fault_end_us) {
        uint64_t since = time_us - s->fault_at_us;

        return since >= PS_RAMP_US ? 1.0 : (double)since / (double)PS_RAMP_US;
    }
    level_at_end = fault_for_us >= PS_RAMP_US ? 1.0 : (double)fault_for_us / (double)PS_RAMP_US;
    since_end = time_us - s->fault_end_us;
    if (since_end >= PS_RAMP_US) {
        return 0.0;
    }
    return level_at_end * (1.0 - (double)since_end / (double)PS_RAMP_US);
}

void ps_init(ps_state_t *s, const ps_config_t *cfg)
{
    uint64_t end;

    memset(s, 0, sizeof(*s));
    s->period_us = cfg->period_us != 0u ? cfg->period_us : PS_DEFAULT_PERIOD_US;
    s->fault = cfg->fault;
    s->fault_at_us = cfg->fault_at_us;
    end = cfg->fault_at_us + cfg->fault_for_us;
    if (end < cfg->fault_at_us) {
        end = UINT64_MAX; /* the sum wrapped: keep the window open to the end of time */
    }
    s->fault_end_us = end;
    s->limit = cfg->limit > 0.0 ? cfg->limit : PS_DEFAULT_LIMIT;
    s->hold_us = cfg->hold_us;
}

void ps_step(ps_state_t *s, double *pressure, double *alarm)
{
    uint64_t time_us = s->tick * (uint64_t)s->period_us;
    double level = fault_level(s, time_us);
    double p = PS_BASE + wobble(time_us) * (1.0 - level) + level * (PS_PEAK - PS_BASE);
    int high = p > s->limit;
    int ring = 0;

    /* The wobble fades out as the fault level rises, so the ramp is steady and the
       pressure cannot dip back under the limit once it has crossed. */
    if (high && !s->in_high) {
        s->high_since_us = time_us;
    }
    s->in_high = high;

    if (high) {
        uint64_t held = time_us - s->high_since_us;

        if (s->fault == PS_FAULT_OCCLUSION) {
            ring = held >= s->hold_us + PS_REACTION_US;
        } else if (s->fault == PS_FAULT_ALARM_LATE) {
            ring = held >= s->hold_us + PS_LATE_US;
        }
        /* PS_FAULT_ALARM_MISSING and PS_FAULT_NONE: never rings. */
    }

    *pressure = p;
    *alarm = ring ? 1.0 : 0.0;
    s->tick++;
}

int ps_parse_fault(const char *text, ps_fault_t *out)
{
    if (text == NULL || out == NULL) {
        return -1;
    }
    if (strcmp(text, "none") == 0) {
        *out = PS_FAULT_NONE;
    } else if (strcmp(text, "occlusion") == 0) {
        *out = PS_FAULT_OCCLUSION;
    } else if (strcmp(text, "alarm-missing") == 0) {
        *out = PS_FAULT_ALARM_MISSING;
    } else if (strcmp(text, "alarm-late") == 0) {
        *out = PS_FAULT_ALARM_LATE;
    } else {
        return -1;
    }
    return 0;
}

int ps_parse_duration_us(const char *text, uint64_t *out_us)
{
    uint64_t value = 0;
    uint64_t scale;
    size_t digits = 0;

    if (text == NULL || out_us == NULL) {
        return -1;
    }
    while (text[digits] >= '0' && text[digits] <= '9') {
        unsigned d = (unsigned)(text[digits] - '0');

        if (value > (UINT64_MAX - d) / 10u) {
            return -1; /* the number alone does not fit */
        }
        value = value * 10u + d;
        digits++;
    }
    if (digits == 0) {
        return -1;
    }
    if (strcmp(text + digits, "s") == 0) {
        scale = 1000000u;
    } else if (strcmp(text + digits, "ms") == 0) {
        scale = 1000u;
    } else if (strcmp(text + digits, "us") == 0) {
        scale = 1u;
    } else {
        return -1;
    }
    if (value > UINT64_MAX / scale) {
        return -1;
    }
    *out_us = value * scale;
    return 0;
}
