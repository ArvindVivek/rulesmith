/*
 * p3_hello.c - day-1 probe P3 (docs/day1-probes.md): does a cross-built
 * binary run on the guest? Prints the OS release, the clock period and the
 * CPU count on one line.
 */
#include <stdio.h>
#include <string.h>
#include <sys/utsname.h>
#include <time.h>
#include <unistd.h>

#include <sys/neutrino.h>

int main(void)
{
    struct utsname u;
    struct _clockperiod old;
    long cpus;

    if (uname(&u) == -1) {
        perror("p3_hello: uname");
        return 1;
    }
    /* 8.0 can only query the clock period: the new-value argument must be NULL. */
    memset(&old, 0, sizeof(old));
    if (ClockPeriod(CLOCK_REALTIME, NULL, &old, 0) == -1) {
        perror("p3_hello: ClockPeriod");
        return 1;
    }
    cpus = sysconf(_SC_NPROCESSORS_ONLN);
    printf("p3_hello: %s %s %s, clock period %lu ns, CPUs %ld\n", u.sysname, u.release, u.machine,
           (unsigned long)old.nsec, cpus);
    return 0;
}
