/*
 * Tests for target/core/pumpsim/pumpsim.c, run against the generated monitor for
 * rules/occlusion_alarm.json (build/gen/rs_occlusion_alarm.c):
 *   always ((historically[0s, occl_hold] (pressure > p_occl)) implies eventually[0s, alarm_deadline] alarm)
 * with p_occl = 15, occl_hold = 2 s, alarm_deadline = 1 s, period 1 ms.
 */
#include "pumpsim/pumpsim.h"
#include "rs_monitor.h"

#include <stdint.h>
#include <stdio.h>
#include <string.h>

extern const rs_monitor_desc_t rs_rule_occlusion_alarm;

static int failures;
static int checks;

#define CHECK(cond)                                                                                                    \
    do {                                                                                                               \
        checks++;                                                                                                      \
        if (!(cond)) {                                                                                                 \
            failures++;                                                                                                \
            fprintf(stderr, "%s:%d: check failed: %s\n", __FILE__, __LINE__, #cond);                                  \
        }                                                                                                              \
    } while (0)

#define PERIOD_US 1000u
#define MAX_TICKS 40000u
#define LIMIT 15.0
#define NO_TICK UINT64_MAX

/* Monitor state, aligned for int64 fields. The size is checked at run time. */
static int64_t monitor_state[4096];

static double pressure_a[MAX_TICKS];
static double alarm_a[MAX_TICKS];
static double pressure_b[MAX_TICKS];
static double alarm_b[MAX_TICKS];

static ps_config_t make_cfg(ps_fault_t fault, uint64_t at_us, uint64_t for_us)
{
    ps_config_t cfg;

    memset(&cfg, 0, sizeof(cfg));
    cfg.period_us = PERIOD_US;
    cfg.fault = fault;
    cfg.fault_at_us = at_us;
    cfg.fault_for_us = for_us;
    cfg.limit = PS_DEFAULT_LIMIT;
    cfg.hold_us = PS_DEFAULT_HOLD_US;
    return cfg;
}

static void simulate(const ps_config_t *cfg, uint64_t ticks, double *pressure, double *alarm)
{
    static ps_state_t ps;
    uint64_t t;

    ps_init(&ps, cfg);
    for (t = 0; t < ticks; t++) {
        ps_step(&ps, &pressure[t], &alarm[t]);
    }
}

/* Feed the trace to the monitor. Returns the step tick of the first violation, or NO_TICK. */
static uint64_t first_viol_tick(const double *pressure, const double *alarm, uint64_t ticks)
{
    const rs_monitor_desc_t *m = &rs_rule_occlusion_alarm;
    uint64_t t;

    if (m->state_size > sizeof(monitor_state)) {
        fprintf(stderr, "monitor state (%zu bytes) does not fit the test buffer\n", m->state_size);
        return NO_TICK;
    }
    memset(monitor_state, 0, sizeof(monitor_state));
    m->init(monitor_state);
    for (t = 0; t < ticks; t++) {
        double in[2];
        rs_verdict_t v;

        in[0] = pressure[t];
        in[1] = alarm[t];
        v = m->step(monitor_state, in);
        if (t < (uint64_t)m->delay_ticks) {
            CHECK(v == RS_PENDING);
        }
        if (v == RS_VIOL) {
            return t;
        }
    }
    return NO_TICK;
}

static uint64_t first_above_limit(const double *pressure, uint64_t ticks)
{
    uint64_t t;

    for (t = 0; t < ticks; t++) {
        if (pressure[t] > LIMIT) {
            return t;
        }
    }
    return NO_TICK;
}

static void check_values_sane(const double *alarm, uint64_t ticks)
{
    uint64_t t;
    int all_binary = 1;

    for (t = 0; t < ticks; t++) {
        if (alarm[t] != 0.0 && alarm[t] != 1.0) {
            all_binary = 0;
        }
    }
    CHECK(all_binary);
}

static void test_monitor_shape(void)
{
    const rs_monitor_desc_t *m = &rs_rule_occlusion_alarm;

    CHECK(m->abi_version == RS_ABI_VERSION);
    CHECK(m->period_us == PERIOD_US);
    CHECK(m->nsig == 2u);
    CHECK(m->delay_ticks == 1000);
    CHECK(m->state_size <= sizeof(monitor_state));
    CHECK(strcmp(m->sig_names[0], "pressure") == 0);
    CHECK(strcmp(m->sig_names[1], "alarm") == 0);
}

static void test_healthy(void)
{
    ps_config_t cfg = make_cfg(PS_FAULT_NONE, 0, 0);
    uint64_t ticks = 30000;
    uint64_t t;
    double max = 0.0;
    double min = 1e9;

    simulate(&cfg, ticks, pressure_a, alarm_a);
    for (t = 0; t < ticks; t++) {
        if (pressure_a[t] > max) {
            max = pressure_a[t];
        }
        if (pressure_a[t] < min) {
            min = pressure_a[t];
        }
    }
    CHECK(pressure_a[0] < 10.0);       /* starts low */
    CHECK(max < LIMIT - 5.0);          /* stays well under the limit */
    CHECK(max - min > 0.1);            /* but is not a flat line */
    check_values_sane(alarm_a, ticks);
    CHECK(first_above_limit(pressure_a, ticks) == NO_TICK);
    CHECK(first_viol_tick(pressure_a, alarm_a, ticks) == NO_TICK);
}

static void test_occlusion_on_time(void)
{
    ps_config_t cfg = make_cfg(PS_FAULT_OCCLUSION, 5000000u, 8000000u);
    uint64_t ticks = 20000;
    uint64_t first_high;
    uint64_t t;
    uint64_t alarm_on = NO_TICK;
    uint64_t last_high = 0;
    int stays_high = 1;
    int alarm_follows_pressure = 1;

    simulate(&cfg, ticks, pressure_a, alarm_a);
    check_values_sane(alarm_a, ticks);
    first_high = first_above_limit(pressure_a, ticks);
    CHECK(first_high != NO_TICK);
    CHECK(first_high >= 5000 && first_high < 5200);   /* crosses soon after the fault starts */
    for (t = first_high; t < 13000; t++) {
        if (!(pressure_a[t] > LIMIT)) {
            stays_high = 0;
        }
        last_high = t;
    }
    CHECK(stays_high);                                /* holds above 15 until the window ends */
    CHECK(last_high == 12999);
    CHECK(pressure_a[ticks - 1] < LIMIT);             /* falls back after the window */
    for (t = 0; t < ticks; t++) {
        if (alarm_a[t] == 1.0 && alarm_on == NO_TICK) {
            alarm_on = t;
        }
        if (alarm_a[t] == 1.0 && !(pressure_a[t] > LIMIT)) {
            alarm_follows_pressure = 0;
        }
    }
    CHECK(alarm_on == first_high + 2200);             /* 2 s hold plus 200 ms reaction */
    CHECK(alarm_follows_pressure);
    CHECK(alarm_a[13500] == 0.0);                     /* off again once the pressure is low */
    CHECK(first_viol_tick(pressure_a, alarm_a, ticks) == NO_TICK);
}

static void test_alarm_missing(void)
{
    ps_config_t cfg = make_cfg(PS_FAULT_ALARM_MISSING, 5000000u, 8000000u);
    uint64_t ticks = 20000;
    uint64_t first_high;
    uint64_t viol;
    uint64_t t;
    int never_rings = 1;

    simulate(&cfg, ticks, pressure_a, alarm_a);
    for (t = 0; t < ticks; t++) {
        if (alarm_a[t] != 0.0) {
            never_rings = 0;
        }
    }
    CHECK(never_rings);
    first_high = first_above_limit(pressure_a, ticks);
    CHECK(first_high != NO_TICK);
    viol = first_viol_tick(pressure_a, alarm_a, ticks);
    CHECK(viol == first_high + 3000);   /* instant first_high + 2000, reported 1000 ticks later */
    printf("alarm-missing: first_high=%llu first VIOL at step tick %llu (instant %llu)\n", (unsigned long long)first_high,
           (unsigned long long)viol, (unsigned long long)(viol - 1000u));
}

static void test_alarm_late(void)
{
    ps_config_t cfg = make_cfg(PS_FAULT_ALARM_LATE, 5000000u, 8000000u);
    uint64_t ticks = 20000;
    uint64_t first_high;
    uint64_t viol;
    uint64_t alarm_on = NO_TICK;
    uint64_t t;

    simulate(&cfg, ticks, pressure_a, alarm_a);
    check_values_sane(alarm_a, ticks);
    first_high = first_above_limit(pressure_a, ticks);
    CHECK(first_high != NO_TICK);
    for (t = 0; t < ticks; t++) {
        if (alarm_a[t] == 1.0) {
            alarm_on = t;
            break;
        }
    }
    CHECK(alarm_on == first_high + 3500);   /* 2 s hold plus 1.5 s: past the 1 s deadline */
    viol = first_viol_tick(pressure_a, alarm_a, ticks);
    CHECK(viol == first_high + 3000);       /* the same instant as the missing alarm */
    printf("alarm-late: first_high=%llu first VIOL at step tick %llu (instant %llu)\n", (unsigned long long)first_high,
           (unsigned long long)viol, (unsigned long long)(viol - 1000u));
}

/* A pump set up for a rule with a 10 psi limit, no hold and a 1 s deadline (the rule drafted for
   downstream_occlusion_alarm): the alarm rings 200 ms after the crossing and stays on while the pressure
   is above 10, so it is never more than 200 ms behind any high reading. Late, it rings 1.5 s after. */
static void test_limit_and_hold(void)
{
    ps_config_t cfg = make_cfg(PS_FAULT_OCCLUSION, 2000000u, 4000000u);
    uint64_t ticks = 11000;
    uint64_t first_high = NO_TICK;
    uint64_t alarm_on = NO_TICK;
    uint64_t next_alarm = NO_TICK;
    uint64_t worst_wait = 0;
    uint64_t t;
    int alarm_only_when_high = 1;
    int every_high_answered = 1;

    cfg.limit = 10.0;
    cfg.hold_us = 0;
    simulate(&cfg, ticks, pressure_a, alarm_a);
    check_values_sane(alarm_a, ticks);
    for (t = 0; t < ticks; t++) {
        if (pressure_a[t] > 10.0 && first_high == NO_TICK) {
            first_high = t;
        }
        if (alarm_a[t] == 1.0 && alarm_on == NO_TICK) {
            alarm_on = t;
        }
        if (alarm_a[t] == 1.0 && !(pressure_a[t] > 10.0)) {
            alarm_only_when_high = 0;
        }
    }
    CHECK(first_high >= 2000 && first_high < 2050);   /* 10 is crossed about 17 ms into the ramp */
    CHECK(alarm_on == first_high + 200);              /* no hold, 200 ms reaction */
    CHECK(alarm_only_when_high);
    CHECK(pressure_a[ticks - 1] < 10.0 && alarm_a[ticks - 1] == 0.0);
    /* Walk back from the end: for every high reading, the ticks until the alarm is next on. */
    for (t = ticks; t-- > 0;) {
        if (alarm_a[t] == 1.0) {
            next_alarm = t;
        }
        if (pressure_a[t] > 10.0) {
            if (next_alarm == NO_TICK) {
                every_high_answered = 0;
            } else if (next_alarm - t > worst_wait) {
                worst_wait = next_alarm - t;
            }
        }
    }
    CHECK(every_high_answered);
    CHECK(worst_wait == 200);                         /* well inside a 1 s deadline */

    cfg.fault = PS_FAULT_ALARM_LATE;
    simulate(&cfg, ticks, pressure_a, alarm_a);
    alarm_on = NO_TICK;
    for (t = 0; t < ticks; t++) {
        if (alarm_a[t] == 1.0) {
            alarm_on = t;
            break;
        }
    }
    CHECK(alarm_on == first_high + 1500);             /* past a 1 s deadline */

    cfg.fault = PS_FAULT_OCCLUSION;
    cfg.limit = 0.0;                                  /* 0 means the default 15 */
    simulate(&cfg, ticks, pressure_b, alarm_b);
    alarm_on = NO_TICK;
    for (t = 0; t < ticks; t++) {
        if (alarm_b[t] == 1.0) {
            alarm_on = t;
            break;
        }
    }
    CHECK(first_above_limit(pressure_b, ticks) != NO_TICK);
    CHECK(alarm_on == first_above_limit(pressure_b, ticks) + 200);
}

static void test_parse_fault(void)
{
    ps_fault_t f = PS_FAULT_NONE;

    CHECK(ps_parse_fault("occlusion", &f) == 0 && f == PS_FAULT_OCCLUSION);
    CHECK(ps_parse_fault("alarm-missing", &f) == 0 && f == PS_FAULT_ALARM_MISSING);
    CHECK(ps_parse_fault("alarm-late", &f) == 0 && f == PS_FAULT_ALARM_LATE);
    CHECK(ps_parse_fault("none", &f) == 0 && f == PS_FAULT_NONE);
    f = PS_FAULT_OCCLUSION;
    CHECK(ps_parse_fault("", &f) == -1);
    CHECK(ps_parse_fault("Occlusion", &f) == -1);
    CHECK(ps_parse_fault("occlusion ", &f) == -1);
    CHECK(ps_parse_fault("alarm_late", &f) == -1);
    CHECK(ps_parse_fault(NULL, &f) == -1);
    CHECK(f == PS_FAULT_OCCLUSION);   /* a bad parse leaves the output alone */
}

static void test_parse_duration(void)
{
    uint64_t us = 12345;

    CHECK(ps_parse_duration_us("2s", &us) == 0 && us == 2000000u);
    CHECK(ps_parse_duration_us("500ms", &us) == 0 && us == 500000u);
    CHECK(ps_parse_duration_us("250us", &us) == 0 && us == 250u);
    CHECK(ps_parse_duration_us("0s", &us) == 0 && us == 0u);
    CHECK(ps_parse_duration_us("13s", &us) == 0 && us == 13000000u);
    CHECK(ps_parse_duration_us("18446744073709551615us", &us) == 0 && us == UINT64_MAX);
    us = 777;
    CHECK(ps_parse_duration_us("", &us) == -1);
    CHECK(ps_parse_duration_us("5", &us) == -1);
    CHECK(ps_parse_duration_us("3min", &us) == -1);
    CHECK(ps_parse_duration_us("-1s", &us) == -1);
    CHECK(ps_parse_duration_us("s", &us) == -1);
    CHECK(ps_parse_duration_us("2 s", &us) == -1);
    CHECK(ps_parse_duration_us("2s ", &us) == -1);
    CHECK(ps_parse_duration_us("1.5s", &us) == -1);
    CHECK(ps_parse_duration_us("2S", &us) == -1);
    CHECK(ps_parse_duration_us("99999999999999999999s", &us) == -1);   /* number too big */
    CHECK(ps_parse_duration_us("18446744073709551615s", &us) == -1);   /* times 1e6 overflows */
    CHECK(ps_parse_duration_us("18446744073709552us", &us) == 0);
    CHECK(ps_parse_duration_us(NULL, &us) == -1);
    CHECK(us == 18446744073709552u);   /* failed parses left the last good value alone */
}

static void test_deterministic(void)
{
    ps_config_t cfg = make_cfg(PS_FAULT_OCCLUSION, 5000000u, 8000000u);
    uint64_t ticks = 20000;

    simulate(&cfg, ticks, pressure_a, alarm_a);
    simulate(&cfg, ticks, pressure_b, alarm_b);
    CHECK(memcmp(pressure_a, pressure_b, ticks * sizeof(double)) == 0);
    CHECK(memcmp(alarm_a, alarm_b, ticks * sizeof(double)) == 0);
}

static void test_period_is_used(void)
{
    /* At a 2 ms tick the same times arrive in half as many ticks. */
    ps_config_t fast = make_cfg(PS_FAULT_OCCLUSION, 5000000u, 8000000u);
    uint64_t a;
    uint64_t b;

    simulate(&fast, 20000, pressure_a, alarm_a);
    a = first_above_limit(pressure_a, 20000);
    fast.period_us = 2000u;
    simulate(&fast, 10000, pressure_b, alarm_b);
    b = first_above_limit(pressure_b, 10000);
    CHECK(a != NO_TICK && b != NO_TICK);
    CHECK(b * 2u >= a - 1u && b * 2u <= a + 1u);
}

int main(void)
{
    test_monitor_shape();
    test_healthy();
    test_occlusion_on_time();
    test_alarm_missing();
    test_alarm_late();
    test_limit_and_hold();
    test_parse_fault();
    test_parse_duration();
    test_deterministic();
    test_period_is_used();
    printf("test_pumpsim: %d/%d checks passed\n", checks - failures, checks);
    return failures == 0 ? 0 : 1;
}
