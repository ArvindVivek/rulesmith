/*
 * p9_spin: keep one CPU busy at a chosen priority, forever.
 *
 *   p9_spin <cpu> <priority>      for example  p9_spin 0 1
 *
 * Used by scripts/qnx/idle-test.sh to answer one question: is the 1 ms timer
 * in the guest less steady when the guest is idle because its virtual CPUs
 * halt? With one of these per CPU at priority 1 (below everything else) the
 * virtual CPUs never halt, and nothing above priority 1 is slowed down.
 * Stop it with: slay p9_spin
 */
#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/neutrino.h>

int main(int argc, char **argv)
{
    struct sched_param sp;
    volatile uint64_t n = 0;
    long cpu;
    long prio;
    int err;

    if (argc != 3) {
        fprintf(stderr, "usage: p9_spin <cpu> <priority>\n");
        return 2;
    }
    cpu = strtol(argv[1], NULL, 10);
    prio = strtol(argv[2], NULL, 10);
    if (cpu < 0 || cpu > 31 || prio < 1 || prio > 63) {
        fprintf(stderr, "p9_spin: cpu 0 to 31, priority 1 to 63\n");
        return 2;
    }
    if (ThreadCtl(_NTO_TCTL_RUNMASK, (void *)(uintptr_t)(1u << cpu)) == -1) {
        fprintf(stderr, "p9_spin: ThreadCtl(_NTO_TCTL_RUNMASK): %s\n", strerror(errno));
        return 1;
    }
    memset(&sp, 0, sizeof(sp));
    sp.sched_priority = (int)prio;
    err = pthread_setschedparam(pthread_self(), SCHED_RR, &sp);
    if (err != EOK) {
        fprintf(stderr, "p9_spin: pthread_setschedparam: %s\n", strerror(err));
        return 1;
    }
    for (;;) {
        n++;
    }
}
