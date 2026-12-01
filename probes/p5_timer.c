/*
 * p5_timer.c - day-1 probe P5 and the W-8 jitter tool (docs/day1-probes.md).
 *
 * Usage: p5_timer [-n <ticks>] [-p <prio>] [-u <period_us>] [-o <file>]
 *        defaults: -n 10000 -p 30 -u 1000
 *        -o writes every gap, in nanoseconds and in arrival order, one per
 *        line, after the measurement ends (chart data for media/).
 *
 * Runs at SCHED_FIFO <prio>, arms a CLOCK_MONOTONIC timer that sends a pulse
 * every <period_us>, and measures the gap between <ticks> consecutive pulses.
 * Prints one line:
 *   p5_timer: period_us=1000 ticks=10000 min_us=.. mean_us=.. p99_us=.. max_us=.. late_over_2ms=..
 * "late" counts gaps over twice the period (2 ms at the default period).
 */
#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include <sys/neutrino.h>

static int cmp_u64(const void *a, const void *b)
{
    uint64_t x = *(const uint64_t *)a;
    uint64_t y = *(const uint64_t *)b;
    return x < y ? -1 : (x > y ? 1 : 0);
}

static int parse_ul(const char *text, unsigned long lo, unsigned long hi, unsigned long *out)
{
    char *end;
    unsigned long v;

    errno = 0;
    v = strtoul(text, &end, 10);
    if (errno != 0 || end == text || *end != '\0' || v < lo || v > hi) {
        return -1;
    }
    *out = v;
    return 0;
}

static unsigned long ns_to_us(uint64_t ns)
{
    return (unsigned long)((ns + 500u) / 1000u);
}

int main(int argc, char **argv)
{
    unsigned long ticks = 10000;
    unsigned long prio = 30;
    unsigned long period_us = 1000;
    struct sched_param sp;
    struct sigevent ev;
    struct itimerspec its;
    struct _pulse pulse;
    timer_t timer;
    uint64_t *gaps;
    uint64_t prev;
    uint64_t sum = 0;
    uint64_t late_ns;
    unsigned long late = 0;
    unsigned long got = 0;
    unsigned long late_label;
    size_t p99_index;
    int chid;
    int coid;
    int opt;
    int err;
    const char *dump = NULL;

    while ((opt = getopt(argc, argv, "n:p:u:o:")) != -1) {
        int bad = 0;
        switch (opt) {
        case 'n':
            bad = parse_ul(optarg, 1, 10000000ul, &ticks);
            break;
        case 'p':
            bad = parse_ul(optarg, 1, 255, &prio);
            break;
        case 'u':
            bad = parse_ul(optarg, 100, 1000000ul, &period_us);
            break;
        case 'o':
            dump = optarg;
            break;
        default:
            bad = -1;
            break;
        }
        if (bad != 0) {
            fprintf(stderr, "usage: p5_timer [-n <ticks>] [-p <prio>] [-u <period_us>] [-o <file>]\n");
            return 2;
        }
    }

    gaps = malloc(ticks * sizeof(*gaps));
    if (gaps == NULL) {
        fprintf(stderr, "p5_timer: no memory for %lu samples\n", ticks);
        return 1;
    }

    memset(&sp, 0, sizeof(sp));
    sp.sched_priority = (int)prio;
    err = pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);
    if (err != 0) {
        fprintf(stderr, "p5_timer: pthread_setschedparam(SCHED_FIFO, %lu): %s\n", prio, strerror(err));
        return 1;
    }

    chid = ChannelCreate(_NTO_CHF_PRIVATE);
    if (chid == -1) {
        perror("p5_timer: ChannelCreate");
        return 1;
    }
    coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    if (coid == -1) {
        perror("p5_timer: ConnectAttach");
        return 1;
    }
    SIGEV_PULSE_INIT(&ev, coid, (int)prio, _PULSE_CODE_MINAVAIL, 0);
    if (timer_create(CLOCK_MONOTONIC, &ev, &timer) == -1) {
        perror("p5_timer: timer_create");
        return 1;
    }
    memset(&its, 0, sizeof(its));
    its.it_value.tv_sec = (time_t)(period_us / 1000000ul);
    its.it_value.tv_nsec = (long)(period_us % 1000000ul) * 1000L;
    its.it_interval = its.it_value;
    if (timer_settime(timer, 0, &its, NULL) == -1) {
        perror("p5_timer: timer_settime");
        return 1;
    }

    /* The first pulse only sets the reference time. */
    prev = 0;
    while (got <= ticks) {
        uint64_t now;

        if (MsgReceivePulse(chid, &pulse, sizeof(pulse), NULL) == -1) {
            if (errno == EINTR) {
                continue;
            }
            perror("p5_timer: MsgReceivePulse");
            return 1;
        }
        now = clock_gettime_mon_ns();
        if (prev != 0) {
            gaps[got - 1] = now - prev;
        }
        prev = now;
        got++;
    }

    if (dump != NULL) {
        FILE *f = fopen(dump, "w");

        if (f == NULL) {
            perror("p5_timer: -o");
            return 1;
        }
        for (got = 0; got < ticks; got++) {
            fprintf(f, "%llu\n", (unsigned long long)gaps[got]);
        }
        if (fclose(f) != 0) {
            perror("p5_timer: -o");
            return 1;
        }
    }

    late_ns = (uint64_t)period_us * 2000u;
    for (got = 0; got < ticks; got++) {
        sum += gaps[got];
        if (gaps[got] > late_ns) {
            late++;
        }
    }
    qsort(gaps, ticks, sizeof(*gaps), cmp_u64);
    /* Nearest-rank 99th percentile. */
    p99_index = (size_t)((ticks * 99ul + 99ul) / 100ul) - 1u;

    late_label = period_us * 2ul;
    printf("p5_timer: period_us=%lu ticks=%lu min_us=%lu mean_us=%.1f p99_us=%lu max_us=%lu late_over_", period_us,
           ticks, ns_to_us(gaps[0]), (double)sum / (double)ticks / 1000.0, ns_to_us(gaps[p99_index]),
           ns_to_us(gaps[ticks - 1]));
    if (late_label % 1000ul == 0) {
        printf("%lums=%lu\n", late_label / 1000ul, late);
    } else {
        printf("%luus=%lu\n", late_label, late);
    }
    free(gaps);
    return 0;
}
