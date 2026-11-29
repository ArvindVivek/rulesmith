/*
 * rswatch.c - print a rule's verdict changes as they happen (design.md 6.5).
 *
 * Usage: rswatch [--poll] <path>     e.g. rswatch /dev/rulesmith/occlusion_alarm
 *
 * Prints "verdict=<V>" once, then "<OLD> -> <NEW> tick=<tick>" on each change.
 * By default it waits for an ionotify pulse from rulesmithd; --poll reads the
 * status every 10 ms instead (the P6 fallback in docs/day1-probes.md).
 */
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include <sys/iomsg.h>
#include <sys/neutrino.h>

#define LINE_MAX_BYTES 2048
#define VERDICT_MAX 16

/* Read one fresh status line: each open gets a new snapshot from offset 0. */
static int read_status(const char *path, char *buf, size_t len)
{
    size_t used = 0;
    int fd = open(path, O_RDONLY);

    if (fd == -1) {
        return -1;
    }
    while (used + 1 < len) {
        ssize_t n = read(fd, buf + used, len - 1 - used);
        if (n < 0) {
            if (errno == EINTR) {
                continue;
            }
            close(fd);
            return -1;
        }
        if (n == 0) {
            break;
        }
        used += (size_t)n;
    }
    buf[used] = '\0';
    close(fd);
    return 0;
}

/* Copy the value of " key=" (or "key=" at the start) into out. */
static int field(const char *line, const char *key, char *out, size_t len)
{
    size_t klen = strlen(key);
    const char *p = line;
    size_t n = 0;

    while ((p = strstr(p, key)) != NULL) {
        if ((p == line || p[-1] == ' ') && p[klen] == '=') {
            break;
        }
        p += klen;
    }
    if (p == NULL) {
        return -1;
    }
    p += klen + 1;
    while (p[n] != '\0' && p[n] != ' ' && p[n] != '\n' && n + 1 < len) {
        n++;
    }
    memcpy(out, p, n);
    out[n] = '\0';
    return 0;
}

static int read_verdict(const char *path, char *verdict, char *tick)
{
    char line[LINE_MAX_BYTES];

    if (read_status(path, line, sizeof(line)) != 0) {
        return -1;
    }
    if (field(line, "verdict", verdict, VERDICT_MAX) != 0 || field(line, "tick", tick, 32) != 0) {
        return -1;
    }
    return 0;
}

/* Print a change if the verdict moved; returns -1 if the rule is gone. */
static int check(const char *path, char *last)
{
    char verdict[VERDICT_MAX];
    char tick[32];

    if (read_verdict(path, verdict, tick) != 0) {
        return -1;
    }
    if (strcmp(verdict, last) != 0) {
        printf("%s -> %s tick=%s\n", last, verdict, tick);
        memcpy(last, verdict, VERDICT_MAX);
    }
    return 0;
}

static void usage(void)
{
    fprintf(stderr, "usage: rswatch [--poll] <path>\n");
}

int main(int argc, char **argv)
{
    const char *path = NULL;
    char last[VERDICT_MAX];
    char tick[32];
    int poll_mode = 0;
    int i;

    for (i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--poll") == 0) {
            poll_mode = 1;
        } else if (path == NULL && argv[i][0] != '-') {
            path = argv[i];
        } else {
            usage();
            return 2;
        }
    }
    if (path == NULL) {
        usage();
        return 2;
    }
    setvbuf(stdout, NULL, _IOLBF, 0);

    if (read_verdict(path, last, tick) != 0) {
        fprintf(stderr, "rswatch: cannot read the status of %s: %s\n", path, strerror(errno));
        return 1;
    }
    printf("verdict=%s\n", last);

    if (poll_mode) {
        struct timespec ts = {0, 10 * 1000 * 1000};
        for (;;) {
            nanosleep(&ts, NULL);
            if (check(path, last) != 0) {
                fprintf(stderr, "rswatch: %s went away\n", path);
                return 1;
            }
        }
    }

    {
        struct sigevent ev;
        struct _pulse pulse;
        int chid = ChannelCreate(_NTO_CHF_PRIVATE);
        int coid;
        int fd;

        if (chid == -1) {
            fprintf(stderr, "rswatch: ChannelCreate: %s\n", strerror(errno));
            return 1;
        }
        coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
        if (coid == -1) {
            fprintf(stderr, "rswatch: ConnectAttach: %s\n", strerror(errno));
            return 1;
        }
        fd = open(path, O_RDONLY);
        if (fd == -1) {
            fprintf(stderr, "rswatch: open %s: %s\n", path, strerror(errno));
            return 1;
        }
        SIGEV_PULSE_INIT(&ev, coid, SIGEV_PULSE_PRIO_INHERIT, _PULSE_CODE_MINAVAIL, 0);
        /* Required in 8.0 before a server may deliver the event; the second
           argument is the server fd the event will come through. */
        if (MsgRegisterEvent(&ev, fd) == -1) {
            fprintf(stderr, "rswatch: MsgRegisterEvent: %s (try --poll)\n", strerror(errno));
            return 1;
        }
        for (;;) {
            /* Arm first, then re-read: a change between the last pulse and
               this arm is still seen by the read. The arm is one-shot. */
            if (ionotify(fd, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &ev) == -1 && errno != EBUSY) {
                fprintf(stderr, "rswatch: ionotify: %s (try --poll)\n", strerror(errno));
                return 1;
            }
            if (check(path, last) != 0) {
                fprintf(stderr, "rswatch: %s went away\n", path);
                return 1;
            }
            if (MsgReceivePulse(chid, &pulse, sizeof(pulse), NULL) == -1 && errno != EINTR) {
                fprintf(stderr, "rswatch: MsgReceivePulse: %s\n", strerror(errno));
                return 1;
            }
        }
    }
    return 0;
}
