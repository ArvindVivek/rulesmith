/*
 * Tests for target/core/rs_runtime.c using two hand-written stand-in monitors:
 *   high:  always (a > 0.5)                      delay 0
 *   soon:  always (eventually[0, 2 ticks] a > 0.5)  delay 2
 * Generated monitors will replace these once the C emitter lands.
 */
#include "rs_runtime.h"

#include <math.h>
#include <stdio.h>
#include <string.h>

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

/* ---- high: always (a > 0.5) ---- */
static const char *const high_sigs[] = {"a"};
static void high_init(void *state) { (void)state; }
static rs_verdict_t high_step(void *state, const double *in)
{
    (void)state;
    return in[0] > 0.5 ? RS_SAT : RS_VIOL;
}
static const rs_monitor_desc_t high = {RS_ABI_VERSION, "high", "always (a > 0.5)", 1000u, 1u, high_sigs, 0, 0,
                                       high_init, high_step};

/* ---- soon: always (eventually[0, 2] a > 0.5), the streaming form ---- */
typedef struct {
    int64_t s;
    int64_t last_true;
} soon_state_t;
static const char *const soon_sigs[] = {"a"};
static void soon_init(void *state)
{
    soon_state_t *st = (soon_state_t *)state;
    st->s = -1;
    st->last_true = INT64_MIN;
}
static rs_verdict_t soon_step(void *state, const double *in)
{
    soon_state_t *st = (soon_state_t *)state;
    st->s++;
    if (in[0] > 0.5) {
        st->last_true = st->s;
    }
    if (st->s < 2) {
        return RS_PENDING;
    }
    return st->last_true >= st->s - 2 ? RS_SAT : RS_VIOL;
}
static const rs_monitor_desc_t soon = {RS_ABI_VERSION, "soon", "always (eventually[0ms, 2ms] (a > 0.5))", 1000u, 1u,
                                       soon_sigs, 2, sizeof(soon_state_t), soon_init, soon_step};

/* ---- recording platform ---- */
typedef struct {
    int logs;
    int notifies;
    char last_log[RS_LOG_MAX];
    rs_verdict_t last_from, last_to;
} rec_t;
static void rec_log(void *ctx, const char *line)
{
    rec_t *r = (rec_t *)ctx;
    r->logs++;
    strncpy(r->last_log, line, sizeof(r->last_log) - 1);
    r->last_log[sizeof(r->last_log) - 1] = '\0';
}
static void rec_notify(void *ctx, rs_verdict_t from, rs_verdict_t to)
{
    rec_t *r = (rec_t *)ctx;
    r->notifies++;
    r->last_from = from;
    r->last_to = to;
}

static void test_high(void)
{
    rs_runtime_t rt;
    rec_t rec;
    rs_platform_t p;
    memset(&rec, 0, sizeof(rec));
    p.ctx = &rec;
    p.log = rec_log;
    p.notify = rec_notify;
    CHECK(rs_runtime_init(&rt, &high, NULL, 0, &p) == RS_OK);
    CHECK(rs_runtime_find_signal(&rt, "a") == 0);
    CHECK(rs_runtime_find_signal(&rt, "b") == RS_EINVAL);
    CHECK(rs_runtime_set_input(&rt, 0, 1.0) == RS_OK);
    CHECK(rs_runtime_tick(&rt) == RS_SAT);
    CHECK(rec.notifies == 1 && rec.last_from == RS_PENDING && rec.last_to == RS_SAT);
    CHECK(rs_runtime_tick(&rt) == RS_SAT);
    CHECK(rec.notifies == 1); /* no change, no pulse */
    CHECK(rs_runtime_set_input(&rt, 0, 0.0) == RS_OK);
    CHECK(rs_runtime_tick(&rt) == RS_VIOL);
    CHECK(rec.notifies == 2 && rec.logs == 1);
    CHECK(rt.last_violation_tau == 2);
    CHECK(strstr(rec.last_log, "rule high broken at tick 2") != NULL);
    CHECK(strstr(rec.last_log, "a=0@2") != NULL);
    CHECK(rs_runtime_tick(&rt) == RS_VIOL);
    CHECK(rec.logs == 1); /* one log line per violation run, not per tick */
    CHECK(rt.violations == 2);
    CHECK(rs_runtime_set_input(&rt, 0, NAN) == RS_EINVAL);
    CHECK(rs_runtime_set_input(&rt, 1, 1.0) == RS_EINVAL);
}

static void test_soon(void)
{
    rs_runtime_t rt;
    soon_state_t st;
    /* a: 1 0 0 0 1 1 ; eventually within 2 ticks */
    const double a[] = {1, 0, 0, 0, 1, 1};
    const rs_verdict_t want[] = {RS_PENDING, RS_PENDING, RS_SAT, RS_VIOL, RS_SAT, RS_SAT};
    size_t i;
    CHECK(rs_runtime_init(&rt, &soon, &st, 4, NULL) == RS_EINVAL); /* state too small */
    CHECK(rs_runtime_init(&rt, &soon, &st, sizeof(st), NULL) == RS_OK);
    for (i = 0; i < sizeof(a) / sizeof(a[0]); i++) {
        CHECK(rs_runtime_set_input(&rt, 0, a[i]) == RS_OK);
        CHECK(rs_runtime_tick(&rt) == want[i]);
    }
    /* Tick 3 reports instant 1: a is 0 at 1, 2 and 3. */
    CHECK(rt.last_violation_tau == 1);
    CHECK(rt.changes == 3);
}

static void test_format_limits(void)
{
    rs_runtime_t rt;
    char small[40];
    char line[RS_LOG_MAX];
    size_t n;
    int i;
    CHECK(rs_runtime_init(&rt, &high, NULL, 0, NULL) == RS_OK);
    /* Fill the history ring past its size with long values. */
    for (i = 0; i < RS_HISTORY * 2; i++) {
        CHECK(rs_runtime_set_input(&rt, 0, 1234567.891 + i) == RS_OK);
        rs_runtime_tick(&rt);
    }
    CHECK(rt.hist_count == RS_HISTORY);
    n = rs_format_violation(&rt, 7, line, sizeof(line));
    CHECK(n < sizeof(line) && strlen(line) == n);
    CHECK(strstr(line, " ...") != NULL); /* 64 entries do not fit in RS_LOG_MAX bytes */
    n = rs_format_violation(&rt, 7, small, sizeof(small));
    CHECK(n < sizeof(small) && strlen(small) == n);
    CHECK(rs_format_violation(&rt, 7, small, 0) == 0);
}

int main(void)
{
    test_high();
    test_soon();
    test_format_limits();
    if (failures > 0) {
        fprintf(stderr, "C runtime tests: %d of %d checks failed\n", failures, checks);
        return 1;
    }
    printf("C runtime tests: %d/%d checks passed\n", checks, checks);
    return 0;
}
