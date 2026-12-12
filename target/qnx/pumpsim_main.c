/*
 * pumpsim_main.c - the QNX pumpsim program: drives a rule's inputs from the
 * portable infusion-pump model in target/core/pumpsim.
 *
 * Usage: pumpsim --rule <name> --fault occlusion|alarm-missing|alarm-late|none
 *                --at <dur> --for <dur>          (durations like 2s, 500ms)
 *                [--limit <psi>] [--hold <dur>]  (the pump's alarm limit and hold: 15 and 2s
 *                                                 by default, the values in occlusion_alarm)
 *
 * Opens /dev/rulesmith/<name>, finds the indexes of "pressure" and "alarm" in
 * the status line's signals= list, then every 1 ms (its own timer pulse) steps
 * the model and sends both values in one RS_DCMD_SET_INPUTS devctl. It runs
 * until at + for + 5 s and exits 0.
 */
#include <errno.h>
#include <math.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include <devctl.h>
#include <sys/neutrino.h>

#include "pumpsim/pumpsim.h"
#include "rs_dcmd.h"

#define PERIOD_US 1000u          /* the demo rule's tick; the model steps at the same rate */
#define TAIL_US 5000000u         /* keep running 5 s after the fault ends */
#define MAX_HOLD_US 60000000u    /* no rule needs a longer hold, and the cap keeps hold + reaction from wrapping */
#define STATUS_MAX 2048
#define PATH_MAX_BYTES 128

static int read_status(int fd, char *buf, size_t len)
{
    size_t used = 0;

    while (used + 1 < len) {
        ssize_t n = read(fd, buf + used, len - 1 - used);
        if (n < 0) {
            if (errno == EINTR) {
                continue;
            }
            return -1;
        }
        if (n == 0) {
            break;
        }
        used += (size_t)n;
    }
    buf[used] = '\0';
    return 0;
}

/* Index of name in the comma list after " signals=", or -1. */
static int signal_index(const char *line, const char *name)
{
    const char *p = strstr(line, " signals=");
    size_t nlen = strlen(name);
    int idx = 0;

    if (p == NULL) {
        return -1;
    }
    p += strlen(" signals=");
    for (;;) {
        size_t len = strcspn(p, ", \n");
        if (len == nlen && strncmp(p, name, nlen) == 0) {
            return idx;
        }
        if (p[len] != ',') {
            return -1;
        }
        p += len + 1;
        idx++;
    }
}

static void usage(void)
{
    fprintf(stderr, "usage: pumpsim --rule <name> --fault occlusion|alarm-missing|alarm-late|none "
                    "--at <dur> --for <dur> [--pressure <signal>] [--alarm <signal>] [--scale <k>] [--offset <c>] "
                    "[--limit <psi>] [--hold <dur>]\n"
                    "  the pump alarms once its pressure has stayed above the limit (default 15, between 8.5 and 20)\n"
                    "  for the hold (default 2s, at most 60s) plus its reaction time\n"
                    "  the value sent for the first signal is c + k * pressure (default 0 + 1 * pressure)\n");
}

static double seconds(uint64_t us)
{
    return (double)us / 1e6;
}

int main(int argc, char **argv)
{
    const char *rule = NULL;
    const char *fault_text = NULL;
    const char *at_text = NULL;
    const char *for_text = NULL;
    const char *pressure_name = "pressure";
    const char *alarm_name = "alarm";
    const char *scale_text = NULL;
    const char *offset_text = NULL;
    const char *limit_text = NULL;
    const char *hold_text = NULL;
    double scale = 1.0;
    double offset = 0.0;
    char *num_end;
    char path[PATH_MAX_BYTES];
    char status[STATUS_MAX];
    static ps_state_t state;
    ps_config_t cfg;
    rs_input_t in[2];
    struct sigevent ev;
    struct itimerspec its;
    struct _pulse pulse;
    timer_t timer;
    uint64_t total_us;
    uint64_t ticks;
    uint64_t t;
    uint64_t start_tick;
    uint64_t end_tick;
    int sig_pressure;
    int sig_alarm;
    int chid;
    int coid;
    int fd;
    int err;
    int i;
    int n;

    for (i = 1; i + 1 < argc; i += 2) {
        if (strcmp(argv[i], "--rule") == 0) {
            rule = argv[i + 1];
        } else if (strcmp(argv[i], "--fault") == 0) {
            fault_text = argv[i + 1];
        } else if (strcmp(argv[i], "--at") == 0) {
            at_text = argv[i + 1];
        } else if (strcmp(argv[i], "--for") == 0) {
            for_text = argv[i + 1];
        } else if (strcmp(argv[i], "--pressure") == 0) {
            pressure_name = argv[i + 1];
        } else if (strcmp(argv[i], "--scale") == 0) {
            scale_text = argv[i + 1];
        } else if (strcmp(argv[i], "--offset") == 0) {
            offset_text = argv[i + 1];
        } else if (strcmp(argv[i], "--alarm") == 0) {
            alarm_name = argv[i + 1];
        } else if (strcmp(argv[i], "--limit") == 0) {
            limit_text = argv[i + 1];
        } else if (strcmp(argv[i], "--hold") == 0) {
            hold_text = argv[i + 1];
        } else {
            usage();
            return 2;
        }
    }
    if (i != argc || rule == NULL || fault_text == NULL || at_text == NULL || for_text == NULL) {
        usage();
        return 2;
    }

    memset(&cfg, 0, sizeof(cfg));
    cfg.period_us = PERIOD_US;
    cfg.limit = PS_DEFAULT_LIMIT;
    cfg.hold_us = PS_DEFAULT_HOLD_US;
    if (limit_text != NULL) {
        cfg.limit = strtod(limit_text, &num_end);
        /* The pump idles at most at 8.5 and a blocked line peaks at 20: a limit outside them never or always trips. */
        if (num_end == limit_text || *num_end != '\0' || !isfinite(cfg.limit) || cfg.limit <= 8.5 || cfg.limit >= 20.0) {
            usage();
            return 2;
        }
    }
    if (hold_text != NULL) {
        if (ps_parse_duration_us(hold_text, &cfg.hold_us) != 0 || cfg.hold_us > MAX_HOLD_US) {
            usage();
            return 2;
        }
    }
    if (scale_text != NULL) {
        scale = strtod(scale_text, &num_end);
        if (num_end == scale_text || *num_end != '\0' || !isfinite(scale)) {
            usage();
            return 2;
        }
    }
    if (offset_text != NULL) {
        offset = strtod(offset_text, &num_end);
        if (num_end == offset_text || *num_end != '\0' || !isfinite(offset)) {
            usage();
            return 2;
        }
    }
    if (ps_parse_fault(fault_text, &cfg.fault) != 0) {
        fprintf(stderr, "pumpsim: unknown fault \"%s\"\n", fault_text);
        usage();
        return 2;
    }
    if (ps_parse_duration_us(at_text, &cfg.fault_at_us) != 0 || ps_parse_duration_us(for_text, &cfg.fault_for_us) != 0) {
        fprintf(stderr, "pumpsim: durations look like 2s, 500ms or 250us\n");
        return 2;
    }

    n = snprintf(path, sizeof(path), "/dev/rulesmith/%s", rule);
    if (n < 0 || (size_t)n >= sizeof(path)) {
        fprintf(stderr, "pumpsim: rule name is too long\n");
        return 2;
    }
    fd = open(path, O_RDWR);
    if (fd == -1) {
        fprintf(stderr, "pumpsim: open %s: %s (is rulesmithd running?)\n", path, strerror(errno));
        return 1;
    }
    if (read_status(fd, status, sizeof(status)) != 0) {
        fprintf(stderr, "pumpsim: read %s: %s\n", path, strerror(errno));
        return 1;
    }
    sig_pressure = signal_index(status, pressure_name);
    sig_alarm = signal_index(status, alarm_name);
    if (sig_pressure < 0 || sig_alarm < 0) {
        fprintf(stderr, "pumpsim: %s has no %s and %s signals: %s", path, pressure_name, alarm_name, status);
        return 1;
    }

    /* Our own 1 ms pacing pulse on a private channel. */
    chid = ChannelCreate(_NTO_CHF_PRIVATE);
    if (chid == -1) {
        fprintf(stderr, "pumpsim: ChannelCreate: %s\n", strerror(errno));
        return 1;
    }
    coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    if (coid == -1) {
        fprintf(stderr, "pumpsim: ConnectAttach: %s\n", strerror(errno));
        return 1;
    }
    SIGEV_PULSE_INIT(&ev, coid, SIGEV_PULSE_PRIO_INHERIT, _PULSE_CODE_MINAVAIL, 0);
    if (timer_create(CLOCK_MONOTONIC, &ev, &timer) == -1) {
        fprintf(stderr, "pumpsim: timer_create: %s\n", strerror(errno));
        return 1;
    }

    ps_init(&state, &cfg);
    total_us = cfg.fault_at_us + cfg.fault_for_us + TAIL_US;
    ticks = total_us / PERIOD_US;
    printf("pumpsim: rule %s, fault %s at %.3f s for %.3f s, running %.3f s\n", rule, fault_text,
           seconds(cfg.fault_at_us), seconds(cfg.fault_for_us), seconds(total_us));
    fflush(stdout);

    memset(&its, 0, sizeof(its));
    its.it_value.tv_nsec = (long)PERIOD_US * 1000L;
    its.it_interval = its.it_value;
    if (timer_settime(timer, 0, &its, NULL) == -1) {
        fprintf(stderr, "pumpsim: timer_settime: %s\n", strerror(errno));
        return 1;
    }

    memset(in, 0, sizeof(in));   /* zero the padding too */
    in[0].sig = (uint32_t)sig_pressure;
    in[1].sig = (uint32_t)sig_alarm;
    start_tick = cfg.fault_at_us / PERIOD_US;
    end_tick = (cfg.fault_at_us + cfg.fault_for_us) / PERIOD_US;
    t = 0;
    while (t < ticks) {
        double pressure;
        double alarm;

        if (MsgReceivePulse(chid, &pulse, sizeof(pulse), NULL) == -1) {
            if (errno == EINTR) {
                continue;
            }
            fprintf(stderr, "pumpsim: MsgReceivePulse: %s\n", strerror(errno));
            return 1;
        }
        if (cfg.fault != PS_FAULT_NONE && t == start_tick) {
            printf("pumpsim: fault %s starts at %.3f s\n", fault_text, seconds(t * PERIOD_US));
            fflush(stdout);
        }
        if (cfg.fault != PS_FAULT_NONE && t == end_tick) {
            printf("pumpsim: fault %s ends at %.3f s\n", fault_text, seconds(t * PERIOD_US));
            fflush(stdout);
        }
        ps_step(&state, &pressure, &alarm);
        in[0].value = offset + scale * pressure;
        in[1].value = alarm;
        /* devctl returns an errno value, not -1. */
        err = devctl(fd, RS_DCMD_SET_INPUTS, in, sizeof(in), NULL);
        if (err != EOK) {
            fprintf(stderr, "pumpsim: devctl SET_INPUTS: %s\n", strerror(err));
            return 1;
        }
        t++;
    }
    printf("pumpsim: done after %llu ticks\n", (unsigned long long)ticks);
    close(fd);
    return 0;
}
