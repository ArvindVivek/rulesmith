/*
 * rs_resmgr.c - rulesmithd, the QNX 8.0 resource manager (design.md 6.1-6.6).
 *
 * Serves every monitor in rs_rules[] at /dev/rulesmith/<name>:
 *   write()   "name=value" lines latch inputs (all checked before any latches)
 *   devctl()  RS_DCMD_SET_INPUTS and RS_DCMD_GET_STATUS (rs_dcmd.h)
 *   read()    one status line, then end of file
 *   ionotify  a pulse to each armed subscriber on every verdict change
 * One dispatch thread at SCHED_FIFO does everything. Each rule has its own
 * timer pulse; ticks are counted from the clock, not from pulses, so a late
 * pulse is caught up (at most RS_MAX_CATCHUP steps per pulse) and the extra
 * steps are counted as overruns. All memory is set up before the first tick.
 *
 * Usage: rulesmithd [-p <priority>] [-u <uid>[:<gid>]]   (priority default 30;
 *        -u leaves root for that user, keeping only the abilities named in drop_root)
 */
#include <errno.h>
#include <grp.h>
#include <math.h>
#include <pthread.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

/* sys/iofunc.h must come before sys/dispatch.h so RESMGR_OCB_T is right. */
#include <sys/iofunc.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <sys/procmgr.h>

#include "rs_dcmd.h"
#include "rs_qnx_platform.h"
#include "rs_rules.h"
#include "rs_runtime.h"

#define RS_MAX_RULES 8               /* rules one rulesmithd can serve */
#define RS_STATE_BYTES (256u * 1024u) /* per-rule monitor state; the demo rule needs far less */
#define RS_MAX_CATCHUP 100u          /* steps per pulse; bounds the time one pulse can take */
#define RS_WRITE_MAX 1024u           /* longest text write accepted (design.md 6.3) */
#define RS_STATUS_MAX 2048u          /* status line: fixed fields plus 32 signal names */
#define RS_PATH_MAX 128u
#define RS_DEFAULT_PRIO 30

typedef struct rs_rule {
    rs_qnx_dev_t dev;            /* first: ocb->attr points here */
    rs_runtime_t rt;
    const rs_monitor_desc_t *desc;
    char path[RS_PATH_MAX];
    uint64_t start_ns;           /* CLOCK_MONOTONIC when the timer was armed */
    uint64_t period_ns;
    uint32_t overruns;           /* extra catch-up steps, saturating */
    uint64_t last_overrun_log;   /* rt.tick at the last overrun line, rate limit */
    int logged_overrun;
    timer_t timer;
    char snap[RS_STATUS_MAX];    /* status snapshot, refreshed by a read at offset 0 */
    size_t snap_len;
} rs_rule_t;

/* Everything static: nothing allocates once the first tick runs. */
static rs_rule_t s_rules[RS_MAX_RULES];
static max_align_t s_state[RS_MAX_RULES][RS_STATE_BYTES / sizeof(max_align_t)];
static resmgr_connect_funcs_t s_connect_funcs;
static resmgr_io_funcs_t s_io_funcs;

/* Write parsing scratch: one byte more than the limit for the final NUL. A
   line is at least "a=1", so RS_WRITE_MAX / 2 entries always suffice. */
static char s_write_buf[RS_WRITE_MAX + 1u];
static rs_input_t s_pending[RS_WRITE_MAX / 2u];

static rs_rule_t *rule_of(RESMGR_OCB_T *ocb)
{
    return (rs_rule_t *)(void *)ocb->attr;
}

static const char *verdict_text(rs_verdict_t v)
{
    switch (v) {
    case RS_PENDING:
        return "PENDING";
    case RS_SAT:
        return "SAT";
    case RS_VIOL:
        return "VIOL";
    }
    return "UNKNOWN";
}

/* Instant the latest verdict is about (tick - 1 - D), or -1 before it exists. */
static int64_t latest_instant(const rs_rule_t *r)
{
    int64_t tau = (int64_t)r->rt.tick - 1 - r->desc->delay_ticks;
    return tau < 0 ? -1 : tau;
}

static size_t format_status(const rs_rule_t *r, char *buf, size_t len)
{
    const rs_monitor_desc_t *d = r->desc;
    size_t used;
    uint32_t i;
    int n = snprintf(buf, len,
                     "rule=%s verdict=%s tick=%llu instant=%lld violations=%llu changes=%llu "
                     "last_violation=%lld overruns=%u signals=",
                     d->name, verdict_text(r->rt.verdict), (unsigned long long)r->rt.tick,
                     (long long)latest_instant(r), (unsigned long long)r->rt.violations,
                     (unsigned long long)r->rt.changes, (long long)r->rt.last_violation_tau,
                     (unsigned)r->overruns);
    if (n < 0) {
        buf[0] = '\0';
        return 0;
    }
    used = (size_t)n < len ? (size_t)n : len - 1u;
    for (i = 0; i < d->nsig && used + 1u < len; i++) {
        n = snprintf(buf + used, len - used, "%s%s", i == 0 ? "" : ",", d->sig_names[i]);
        if (n < 0 || (size_t)n >= len - used) {
            used = len - 1u;
            break;
        }
        used += (size_t)n;
    }
    /* Always end in a newline, even if the names were cut short. */
    if (used + 1u >= len) {
        used = len - 2u;
    }
    buf[used++] = '\n';
    buf[used] = '\0';
    return used;
}

/* ---- tick ---------------------------------------------------------------- */

static int on_tick(message_context_t *ctp, int code, unsigned flags, void *handle)
{
    rs_rule_t *r = handle;
    uint64_t now = clock_gettime_mon_ns();
    uint64_t elapsed = now - r->start_ns;
    uint64_t due = elapsed / r->period_ns;
    uint32_t steps = 0;

    (void)ctp;
    (void)code;
    (void)flags;
    /* Timer pulses arrive on the system clock tick, whose phase against
       start_ns is arbitrary and (measured on the 8.0 guest) drifts slowly.
       When that phase sits just before a period boundary, jitter of a few
       microseconds would make the count below go 0, 2, 0, 2 and every "2"
       would be booked as an overrun although nothing ran a tick late. So a
       pulse that comes within half a period before its tick is due steps it
       now; a pulse with nothing due and less than half a period gone (a
       queued pulse after a catch-up) still does nothing. */
    if (due == r->rt.tick && elapsed % r->period_ns >= r->period_ns / 2u) {
        due++;
    }
    while (r->rt.tick < due && steps < RS_MAX_CATCHUP) {
        rs_runtime_tick(&r->rt);
        steps++;
    }
    if (steps > 1u) {
        uint32_t extra = steps - 1u;
        uint64_t per_sec = 1000000u / r->desc->period_us;
        r->overruns = (r->overruns > UINT32_MAX - extra) ? UINT32_MAX : r->overruns + extra;
        /* At most one overrun line per second of ticks, so a loaded system
           cannot flood the log. */
        if (!r->logged_overrun || r->rt.tick - r->last_overrun_log >= per_sec) {
            char line[RS_LOG_MAX];
            snprintf(line, sizeof(line), "rule %s overrun: caught up %u ticks at tick %llu (overruns %u)",
                     r->desc->name, (unsigned)steps, (unsigned long long)r->rt.tick, (unsigned)r->overruns);
            rs_qnx_log(&r->dev, line);
            r->last_overrun_log = r->rt.tick;
            r->logged_overrun = 1;
        }
    }
    return 0;
}

/* ---- I/O handlers -------------------------------------------------------- */

static int rs_io_read(resmgr_context_t *ctp, io_read_t *msg, RESMGR_OCB_T *ocb)
{
    rs_rule_t *r = rule_of(ocb);
    size_t want;
    size_t left;
    size_t n;
    int status = iofunc_read_verify(ctp, msg, ocb, NULL);

    if (status != EOK) {
        return status;
    }
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) {
        return ENOSYS;
    }
    /* A read at offset 0 (a fresh open) takes a new snapshot; later reads on
       the same open continue the same line, then return end of file. */
    if (ocb->offset == 0) {
        r->snap_len = format_status(r, r->snap, sizeof(r->snap));
    }
    left = (ocb->offset >= 0 && (size_t)ocb->offset < r->snap_len) ? r->snap_len - (size_t)ocb->offset : 0u;
    want = (size_t)_IO_READ_GET_NBYTES(msg);
    n = want < left ? want : left;
    if (n == 0) {
        _IO_SET_READ_NBYTES(ctp, 0);
        return _RESMGR_NPARTS(0);
    }
    SETIOV(ctp->iov, r->snap + ocb->offset, n);
    _IO_SET_READ_NBYTES(ctp, n);
    ocb->offset += (off_t)n;
    return _RESMGR_NPARTS(1);
}

/* Parse "name=value" lines in buf (NUL terminated, modified in place) into
   s_pending. Returns the number of entries, or -1 on any bad line. */
static int parse_lines(const rs_rule_t *r, char *buf)
{
    int count = 0;
    char *line = buf;

    while (*line != '\0') {
        char *end = strchr(line, '\n');
        char *eq;
        char *num_end;
        double value;
        int sig;

        if (end != NULL) {
            *end = '\0';
        }
        if (end != NULL && end > line && end[-1] == '\r') {
            end[-1] = '\0';
        }
        if (*line != '\0') {
            eq = strchr(line, '=');
            if (eq == NULL || eq == line) {
                return -1;
            }
            *eq = '\0';
            sig = rs_runtime_find_signal(&r->rt, line);
            if (sig < 0) {
                return -1;
            }
            errno = 0;
            value = strtod(eq + 1, &num_end);
            if (num_end == eq + 1 || errno == ERANGE || isnan(value)) {
                return -1;
            }
            while (*num_end == ' ' || *num_end == '\t') {
                num_end++;
            }
            if (*num_end != '\0') {
                return -1;
            }
            s_pending[count].sig = (uint32_t)sig;
            s_pending[count].value = value;
            count++;
        }
        if (end == NULL) {
            break;
        }
        line = end + 1;
    }
    return count;
}

static int rs_io_write(resmgr_context_t *ctp, io_write_t *msg, RESMGR_OCB_T *ocb)
{
    rs_rule_t *r = rule_of(ocb);
    size_t nbytes;
    int count;
    int i;
    int status = iofunc_write_verify(ctp, msg, ocb, NULL);

    if (status != EOK) {
        return status;
    }
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) {
        return ENOSYS;
    }
    nbytes = (size_t)_IO_WRITE_GET_NBYTES(msg);
    if (nbytes > RS_WRITE_MAX) {
        return EINVAL;
    }
    /* The data follows the header and may not all be in the receive buffer,
       so it is copied out whole. Nothing carries over between writes. */
    if (nbytes > 0 && resmgr_msgread(ctp, s_write_buf, nbytes, sizeof(msg->i)) != (ssize_t)nbytes) {
        return EIO;
    }
    s_write_buf[nbytes] = '\0';
    if (memchr(s_write_buf, '\0', nbytes) != NULL) {
        return EINVAL;
    }
    count = parse_lines(r, s_write_buf);
    if (count < 0) {
        return EINVAL;
    }
    for (i = 0; i < count; i++) {
        (void)rs_runtime_set_input(&r->rt, s_pending[i].sig, s_pending[i].value);
    }
    _IO_SET_WRITE_NBYTES(ctp, nbytes);
    return _RESMGR_NPARTS(0);
}

static void fill_status(const rs_rule_t *r, rs_status_t *st)
{
    memset(st, 0, sizeof(*st));
    st->abi_version = RS_ABI_VERSION;
    st->verdict = (uint32_t)r->rt.verdict;
    st->tick = r->rt.tick;
    st->violations = r->rt.violations;
    st->changes = r->rt.changes;
    st->last_violation_tau = r->rt.last_violation_tau;
    st->delay_ticks = r->desc->delay_ticks;
    st->period_us = r->desc->period_us;
    st->overruns = r->overruns;
}

static int rs_io_devctl(resmgr_context_t *ctp, io_devctl_t *msg, RESMGR_OCB_T *ocb)
{
    rs_rule_t *r = rule_of(ocb);
    rs_input_t batch[RS_MAX_SIGNALS];
    rs_status_t st;
    size_t nbytes;
    size_t count;
    size_t i;
    size_t reply_bytes = 0;
    /* In 8.0, iofunc_devctl_default handles the standard commands;
       iofunc_devctl_verify is deprecated. */
    int status = iofunc_devctl_default(ctp, msg, ocb);

    if (status != _RESMGR_DEFAULT) {
        return status;
    }
    switch (msg->i.dcmd) {
    case RS_DCMD_SET_INPUTS:
        nbytes = (size_t)msg->i.nbytes;
        if (nbytes == 0 || nbytes % sizeof(rs_input_t) != 0 || nbytes > sizeof(batch)) {
            return EINVAL;
        }
        if (resmgr_msgread(ctp, batch, nbytes, sizeof(msg->i)) != (ssize_t)nbytes) {
            return EIO;
        }
        count = nbytes / sizeof(rs_input_t);
        for (i = 0; i < count; i++) {
            if (batch[i].sig >= r->desc->nsig || isnan(batch[i].value)) {
                return EINVAL;
            }
        }
        for (i = 0; i < count; i++) {
            (void)rs_runtime_set_input(&r->rt, batch[i].sig, batch[i].value);
        }
        break;
    case RS_DCMD_GET_STATUS:
        fill_status(r, &st);
        reply_bytes = sizeof(st);
        /* The receive buffer (msg_max_size) has room for the reply data
           right after the reply header. */
        memcpy(_DEVCTL_DATA(msg->o), &st, sizeof(st));
        break;
    default:
        return ENOTTY;
    }
    memset(&msg->o, 0, sizeof(msg->o));
    msg->o.ret_val = 0;
    msg->o.nbytes = (uint32_t)reply_bytes;
    SETIOV(ctp->iov, &msg->o, sizeof(msg->o) + reply_bytes);
    return _RESMGR_NPARTS(1);
}

static int rs_io_notify(resmgr_context_t *ctp, io_notify_t *msg, RESMGR_OCB_T *ocb)
{
    rs_rule_t *r = rule_of(ocb);
    int armed = 0;
    /* trig 0: the condition is "a change after arming", so arming never
       fires at once. -1 means success: reply with the one-part msg->o. */
    int status = iofunc_notify(ctp, msg, r->dev.notify, 0, NULL, &armed);

    (void)armed;
    if (status != -1) {
        return status;
    }
    SETIOV(ctp->iov, &msg->o, sizeof(msg->o));
    return _RESMGR_NPARTS(1);
}

static int rs_io_close_ocb(resmgr_context_t *ctp, void *reserved, RESMGR_OCB_T *ocb)
{
    rs_rule_t *r = rule_of(ocb);

    /* Drop this client's armed events first, so an exited watcher leaves
       nothing behind on the list. */
    iofunc_notify_remove(ctp, r->dev.notify);
    return iofunc_close_ocb_default(ctp, reserved, ocb);
}

/* ---- start-up ------------------------------------------------------------ */

static void usage(void)
{
    fprintf(stderr,
            "usage: rulesmithd [-p <priority>] [-u <uid>[:<gid>]]\n"
            "  -p  SCHED_FIFO priority, default %d\n"
            "  -u  leave root and run as this user, keeping only the pathspace ability\n",
            RS_DEFAULT_PRIO);
}

static void die(const char *what)
{
    fprintf(stderr, "rulesmithd: %s: %s\n", what, strerror(errno));
    exit(1);
}

/* Leave root for uid:gid, keeping only what a non-root resource manager
   needs. PROCMGR_AID_PATHSPACE lets resmgr_attach add /dev/rulesmith/<rule>.
   PROCMGR_AID_PRIORITY is kept only when the priority asked for is above
   the range any process may use (1 to 63 unless procnto was started with
   -P; measured on the guest: 63 works without it and 64 does not). Nothing else is
   kept: the dispatch channel is a public channel, which non-root processes
   may create by default, and timers, pulses to our own channel and slogger2
   need no ability. Both kept abilities are locked, so they cannot be
   widened later, and are not inherited by children. */
#define RS_FREE_PRIO_MAX 63u

static int drop_root(uid_t uid, gid_t gid, unsigned long prio)
{
    int rc;

    if (geteuid() != 0) {
        fprintf(stderr, "rulesmithd: -u needs to be started as root\n");
        return -1;
    }
    if (prio > RS_FREE_PRIO_MAX) {
        rc = procmgr_ability(0,
                             PROCMGR_ADN_NONROOT | PROCMGR_AOP_ALLOW | PROCMGR_AOP_LOCK | PROCMGR_AOP_INHERIT_NO |
                                 PROCMGR_AID_PATHSPACE,
                             PROCMGR_ADN_NONROOT | PROCMGR_AOP_ALLOW | PROCMGR_AOP_LOCK | PROCMGR_AOP_INHERIT_NO |
                                 PROCMGR_AID_PRIORITY,
                             PROCMGR_AID_EOL);
    } else {
        rc = procmgr_ability(0,
                             PROCMGR_ADN_NONROOT | PROCMGR_AOP_ALLOW | PROCMGR_AOP_LOCK | PROCMGR_AOP_INHERIT_NO |
                                 PROCMGR_AID_PATHSPACE,
                             PROCMGR_AID_EOL);
    }
    if (rc != EOK) {
        fprintf(stderr, "rulesmithd: procmgr_ability: %s\n", strerror(rc));
        return -1;
    }
    if (setgroups(0, NULL) == -1 || setgid(gid) == -1 || setuid(uid) == -1) {
        fprintf(stderr, "rulesmithd: cannot become %lu:%lu: %s\n", (unsigned long)uid, (unsigned long)gid,
                strerror(errno));
        return -1;
    }
    if (geteuid() == 0 || getuid() == 0 || setuid(0) == 0) {
        fprintf(stderr, "rulesmithd: still root after -u\n");
        return -1;
    }
    return 0;
}

int main(int argc, char **argv)
{
    dispatch_t *dpp;
    dispatch_context_t *ctp;
    resmgr_attr_t rattr;
    struct sched_param sp;
    struct sigevent ev;
    struct itimerspec its;
    rs_platform_t platform;
    unsigned long prio = RS_DEFAULT_PRIO;
    int coid;
    int opt;
    int err;
    size_t i;
    char *end;
    uid_t run_uid = 0;
    gid_t run_gid = 0;
    int drop = 0;

    while ((opt = getopt(argc, argv, "p:u:")) != -1) {
        switch (opt) {
        case 'u': {
            unsigned long u, gid_ul;

            errno = 0;
            u = strtoul(optarg, &end, 10);
            gid_ul = u;
            if (errno == 0 && end != optarg && *end == ':') {
                char *g = end + 1;

                gid_ul = strtoul(g, &end, 10);
                if (end == g) {
                    usage();
                    return 2;
                }
            }
            if (errno != 0 || end == optarg || *end != '\0' || u == 0 || gid_ul == 0 || u > 65534 || gid_ul > 65534) {
                usage();
                return 2;
            }
            run_uid = (uid_t)u;
            run_gid = (gid_t)gid_ul;
            drop = 1;
            break;
        }
        case 'p':
            errno = 0;
            prio = strtoul(optarg, &end, 10);
            if (errno != 0 || end == optarg || *end != '\0' || prio < 1 || prio > 255) {
                usage();
                return 2;
            }
            break;
        default:
            usage();
            return 2;
        }
    }
    if (optind != argc) {
        usage();
        return 2;
    }
    if (rs_rule_count == 0 || rs_rule_count > RS_MAX_RULES) {
        fprintf(stderr, "rulesmithd: %zu rules linked; this build serves 1 to %d\n", (size_t)rs_rule_count,
                RS_MAX_RULES);
        return 1;
    }

    /* -u: give up root before anything is created, so the channel, the
       paths, the timers and the priority are all obtained as that user. */
    if (drop && drop_root(run_uid, run_gid, prio) != 0) {
        return 1;
    }

    if (rs_qnx_log_open() != 0) {
        fprintf(stderr, "rulesmithd: slog2_register failed (%s); violation lines go to stderr\n", strerror(errno));
    }

    dpp = dispatch_create();
    if (dpp == NULL) {
        die("dispatch_create");
    }
    memset(&rattr, 0, sizeof(rattr));
    rattr.nparts_max = 1;
    /* Room for a devctl header plus 512 bytes of inputs, or a write header
       plus a short write; longer data is fetched with resmgr_msgread. */
    rattr.msg_max_size = 2048;

    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &s_connect_funcs, _RESMGR_IO_NFUNCS, &s_io_funcs);
    /* 8.0 field names: read, write, devctl, notify, close_ocb. */
    s_io_funcs.read = rs_io_read;
    s_io_funcs.write = rs_io_write;
    s_io_funcs.devctl = rs_io_devctl;
    s_io_funcs.notify = rs_io_notify;
    s_io_funcs.close_ocb = rs_io_close_ocb;

    for (i = 0; i < rs_rule_count; i++) {
        rs_rule_t *r = &s_rules[i];
        const rs_monitor_desc_t *d = rs_rules[i];
        int n;

        r->desc = d;
        if (d->state_size > sizeof(s_state[i])) {
            fprintf(stderr, "rulesmithd: rule %s needs %zu bytes of state; the limit is %zu (RS_STATE_BYTES)\n",
                    d->name, d->state_size, sizeof(s_state[i]));
            return 1;
        }
        if (d->period_us == 0) {
            fprintf(stderr, "rulesmithd: rule %s has a zero period\n", d->name);
            return 1;
        }
        rs_qnx_platform_make(&platform, &r->dev);
        if (rs_runtime_init(&r->rt, d, s_state[i], sizeof(s_state[i]), &platform) != RS_OK) {
            fprintf(stderr, "rulesmithd: rule %s was rejected by rs_runtime_init (ABI or signal count)\n", d->name);
            return 1;
        }
        n = snprintf(r->path, sizeof(r->path), "/dev/rulesmith/%s", d->name);
        if (n < 0 || (size_t)n >= sizeof(r->path)) {
            fprintf(stderr, "rulesmithd: rule name %s is too long\n", d->name);
            return 1;
        }
        r->period_ns = (uint64_t)d->period_us * 1000u;

        iofunc_attr_init(&r->dev.attr, S_IFCHR | 0660, NULL, NULL);
        IOFUNC_NOTIFY_INIT(r->dev.notify);
        /* Needs PROCMGR_AID_PATHSPACE: root has it, and -u keeps it. */
        if (resmgr_attach(dpp, &rattr, r->path, _FTYPE_ANY, 0, &s_connect_funcs, &s_io_funcs, &r->dev.attr) ==
            -1) {
            fprintf(stderr, "rulesmithd: resmgr_attach %s: %s\n", r->path, strerror(errno));
            return 1;
        }
    }

    /* One connection to our own dispatch channel carries every tick pulse. */
    coid = message_connect(dpp, MSG_FLAG_SIDE_CHANNEL);
    if (coid == -1) {
        die("message_connect");
    }
    for (i = 0; i < rs_rule_count; i++) {
        rs_rule_t *r = &s_rules[i];
        int code = pulse_attach(dpp, MSG_FLAG_ALLOC_PULSE, 0, on_tick, r);

        if (code == -1) {
            die("pulse_attach");
        }
        SIGEV_PULSE_INIT(&ev, coid, (int)prio, code, 0);
        if (timer_create(CLOCK_MONOTONIC, &ev, &r->timer) == -1) {
            die("timer_create");
        }
    }

    /* The one context, allocated after every attach so it is big enough. */
    ctp = dispatch_context_alloc(dpp);
    if (ctp == NULL) {
        die("dispatch_context_alloc");
    }

    memset(&sp, 0, sizeof(sp));
    sp.sched_priority = (int)prio;
    err = pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);
    if (err != EOK) {
        /* Priorities above the unprivileged range need PROCMGR_AID_PRIORITY. */
        fprintf(stderr, "rulesmithd: pthread_setschedparam(SCHED_FIFO, %lu): %s\n", prio, strerror(err));
        return 1;
    }

    /* Arm the timers last. TIMER_PRECISE has no effect in 8.0 and the
       default TIMER_TOLERANCE is fine for periods of 1 ms or more. */
    for (i = 0; i < rs_rule_count; i++) {
        rs_rule_t *r = &s_rules[i];

        memset(&its, 0, sizeof(its));
        its.it_value.tv_sec = (time_t)(r->desc->period_us / 1000000u);
        its.it_value.tv_nsec = (long)(r->desc->period_us % 1000000u) * 1000L;
        its.it_interval = its.it_value;
        r->start_ns = clock_gettime_mon_ns();
        if (timer_settime(r->timer, 0, &its, NULL) == -1) {
            die("timer_settime");
        }
    }

    printf("rulesmithd: serving");
    for (i = 0; i < rs_rule_count; i++) {
        printf(" %s", s_rules[i].path);
    }
    printf(" at SCHED_FIFO priority %lu as uid %lu gid %lu\n", prio, (unsigned long)geteuid(),
           (unsigned long)getegid());
    fflush(stdout);

    for (;;) {
        dispatch_context_t *got = dispatch_block(ctp);

        if (got == NULL) {
            if (errno == EINTR) {
                continue;
            }
            die("dispatch_block");
        }
        ctp = got;
        (void)dispatch_handler(ctp);
    }
    return 0;
}
