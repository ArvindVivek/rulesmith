/*
 * p6_notify.c - day-1 probe P6 (docs/day1-probes.md): the ionotify path of
 * design.md 6.5, both ends in one program.
 *
 *   p6_notify server   attach /dev/rulesmith/probe6; its value goes up by one
 *                      every 100 ms and each change triggers the notify list
 *   p6_notify client   arm ionotify, wait for 10 pulses, print each value
 *
 * The client prints values counted from the one it saw when it started, so a
 * clean run reads "pulse 1 value=1" to "pulse 10 value=10" and then
 * "p6_notify: 10 of 10 pulses". A missed or doubled change breaks the run.
 */
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

/* sys/iofunc.h must come before sys/dispatch.h. */
#include <sys/iofunc.h>
#include <sys/dispatch.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>

#define PROBE_PATH "/dev/rulesmith/probe6"
#define PULSES 10
#define CODE_NOTIFY _PULSE_CODE_MINAVAIL
#define CODE_TIMEOUT (_PULSE_CODE_MINAVAIL + 1)

/* ---- server -------------------------------------------------------------- */

typedef struct probe_dev {
    iofunc_attr_t attr;          /* first: ocb->attr points here */
    iofunc_notify_t notify[3];
    unsigned long value;
} probe_dev_t;

static probe_dev_t s_dev;
static resmgr_connect_funcs_t s_connect;
static resmgr_io_funcs_t s_io;
static char s_line[64];
static size_t s_len;

static int on_change(message_context_t *ctp, int code, unsigned flags, void *handle)
{
    probe_dev_t *dev = handle;

    (void)ctp;
    (void)code;
    (void)flags;
    dev->value++;
    /* The trigger runs with the attr locked, as the notify list requires. */
    if (iofunc_attr_lock(&dev->attr) == EOK) {
        if (IOFUNC_NOTIFY_INPUT_CHECK(dev->notify, 1, 0)) {
            iofunc_notify_trigger(dev->notify, 1, IOFUNC_NOTIFY_INPUT);
        }
        iofunc_attr_unlock(&dev->attr);
    }
    return 0;
}

static int probe_read(resmgr_context_t *ctp, io_read_t *msg, RESMGR_OCB_T *ocb)
{
    probe_dev_t *dev = (probe_dev_t *)(void *)ocb->attr;
    size_t left;
    size_t want;
    size_t n;
    int status = iofunc_read_verify(ctp, msg, ocb, NULL);

    if (status != EOK) {
        return status;
    }
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) {
        return ENOSYS;
    }
    if (ocb->offset == 0) {
        int len = snprintf(s_line, sizeof(s_line), "value=%lu\n", dev->value);
        s_len = len > 0 ? (size_t)len : 0u;
    }
    left = (ocb->offset >= 0 && (size_t)ocb->offset < s_len) ? s_len - (size_t)ocb->offset : 0u;
    want = (size_t)_IO_READ_GET_NBYTES(msg);
    n = want < left ? want : left;
    if (n == 0) {
        _IO_SET_READ_NBYTES(ctp, 0);
        return _RESMGR_NPARTS(0);
    }
    SETIOV(ctp->iov, s_line + ocb->offset, n);
    _IO_SET_READ_NBYTES(ctp, n);
    ocb->offset += (off_t)n;
    return _RESMGR_NPARTS(1);
}

static int probe_notify(resmgr_context_t *ctp, io_notify_t *msg, RESMGR_OCB_T *ocb)
{
    probe_dev_t *dev = (probe_dev_t *)(void *)ocb->attr;
    int armed = 0;
    /* trig 0: never fire at arm time, only on the next change. */
    int status = iofunc_notify(ctp, msg, dev->notify, 0, NULL, &armed);

    (void)armed;
    if (status != -1) {
        return status;
    }
    SETIOV(ctp->iov, &msg->o, sizeof(msg->o));
    return _RESMGR_NPARTS(1);
}

static int probe_close_ocb(resmgr_context_t *ctp, void *reserved, RESMGR_OCB_T *ocb)
{
    probe_dev_t *dev = (probe_dev_t *)(void *)ocb->attr;

    iofunc_notify_remove(ctp, dev->notify);
    return iofunc_close_ocb_default(ctp, reserved, ocb);
}

static int run_server(void)
{
    dispatch_t *dpp;
    dispatch_context_t *ctp;
    resmgr_attr_t rattr;
    struct sigevent ev;
    struct itimerspec its;
    timer_t timer;
    int coid;
    int code;

    dpp = dispatch_create();
    if (dpp == NULL) {
        perror("p6_notify: dispatch_create");
        return 1;
    }
    memset(&rattr, 0, sizeof(rattr));
    rattr.nparts_max = 1;
    rattr.msg_max_size = 2048;
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &s_connect, _RESMGR_IO_NFUNCS, &s_io);
    s_io.read = probe_read;
    s_io.notify = probe_notify;
    s_io.close_ocb = probe_close_ocb;
    iofunc_attr_init(&s_dev.attr, S_IFCHR | 0660, NULL, NULL);
    IOFUNC_NOTIFY_INIT(s_dev.notify);

    if (resmgr_attach(dpp, &rattr, PROBE_PATH, _FTYPE_ANY, 0, &s_connect, &s_io, &s_dev.attr) == -1) {
        fprintf(stderr, "p6_notify: resmgr_attach %s: %s\n", PROBE_PATH, strerror(errno));
        return 1;
    }
    code = pulse_attach(dpp, MSG_FLAG_ALLOC_PULSE, 0, on_change, &s_dev);
    if (code == -1) {
        perror("p6_notify: pulse_attach");
        return 1;
    }
    coid = message_connect(dpp, MSG_FLAG_SIDE_CHANNEL);
    if (coid == -1) {
        perror("p6_notify: message_connect");
        return 1;
    }
    SIGEV_PULSE_INIT(&ev, coid, SIGEV_PULSE_PRIO_INHERIT, code, 0);
    if (timer_create(CLOCK_MONOTONIC, &ev, &timer) == -1) {
        perror("p6_notify: timer_create");
        return 1;
    }
    ctp = dispatch_context_alloc(dpp);
    if (ctp == NULL) {
        perror("p6_notify: dispatch_context_alloc");
        return 1;
    }
    memset(&its, 0, sizeof(its));
    its.it_value.tv_nsec = 100L * 1000L * 1000L;
    its.it_interval = its.it_value;
    if (timer_settime(timer, 0, &its, NULL) == -1) {
        perror("p6_notify: timer_settime");
        return 1;
    }
    printf("p6_notify: serving %s\n", PROBE_PATH);
    fflush(stdout);

    for (;;) {
        dispatch_context_t *got = dispatch_block(ctp);

        if (got == NULL) {
            if (errno == EINTR) {
                continue;
            }
            perror("p6_notify: dispatch_block");
            return 1;
        }
        ctp = got;
        (void)dispatch_handler(ctp);
    }
    return 0;
}

/* ---- client -------------------------------------------------------------- */

/* Read the current value with a fresh open (a new snapshot at offset 0). */
static int read_value(unsigned long *out)
{
    char buf[64];
    ssize_t n;
    int fd = open(PROBE_PATH, O_RDONLY);

    if (fd == -1) {
        return -1;
    }
    n = read(fd, buf, sizeof(buf) - 1);
    close(fd);
    if (n <= 0) {
        return -1;
    }
    buf[n] = '\0';
    if (strncmp(buf, "value=", 6) != 0) {
        return -1;
    }
    *out = strtoul(buf + 6, NULL, 10);
    return 0;
}

static int arm(int fd, const struct sigevent *ev)
{
    if (ionotify(fd, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, ev) == -1 && errno != EBUSY) {
        perror("p6_notify: ionotify");
        return -1;
    }
    return 0;
}

static int run_client(void)
{
    struct sigevent ev;
    struct sigevent tev;
    struct itimerspec its;
    struct _pulse pulse;
    timer_t timeout;
    unsigned long base;
    unsigned long last;
    unsigned long v;
    int good = 0;
    int i;
    int chid;
    int coid;
    int fd;

    chid = ChannelCreate(_NTO_CHF_PRIVATE);
    if (chid == -1) {
        perror("p6_notify: ChannelCreate");
        return 1;
    }
    coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    if (coid == -1) {
        perror("p6_notify: ConnectAttach");
        return 1;
    }
    fd = open(PROBE_PATH, O_RDONLY);
    if (fd == -1) {
        fprintf(stderr, "p6_notify: open %s: %s (start the server first)\n", PROBE_PATH, strerror(errno));
        return 1;
    }
    SIGEV_PULSE_INIT(&ev, coid, SIGEV_PULSE_PRIO_INHERIT, CODE_NOTIFY, 0);
    /* Required in 8.0 before the server may deliver it; pass the server fd. */
    if (MsgRegisterEvent(&ev, fd) == -1) {
        perror("p6_notify: MsgRegisterEvent");
        return 1;
    }

    /* A one-shot 5 s timer on the same channel ends a run that gets no pulses. */
    SIGEV_PULSE_INIT(&tev, coid, SIGEV_PULSE_PRIO_INHERIT, CODE_TIMEOUT, 0);
    if (timer_create(CLOCK_MONOTONIC, &tev, &timeout) == -1) {
        perror("p6_notify: timer_create");
        return 1;
    }
    memset(&its, 0, sizeof(its));
    its.it_value.tv_sec = 5;
    if (timer_settime(timeout, 0, &its, NULL) == -1) {
        perror("p6_notify: timer_settime");
        return 1;
    }

    if (arm(fd, &ev) != 0 || read_value(&base) != 0) {
        fprintf(stderr, "p6_notify: cannot read %s\n", PROBE_PATH);
        return 1;
    }
    last = base;
    for (i = 1; i <= PULSES; i++) {
        if (MsgReceivePulse(chid, &pulse, sizeof(pulse), NULL) == -1) {
            if (errno == EINTR) {
                i--;
                continue;
            }
            perror("p6_notify: MsgReceivePulse");
            return 1;
        }
        if (pulse.code == CODE_TIMEOUT) {
            fprintf(stderr, "p6_notify: timed out after %d pulses\n", i - 1);
            break;
        }
        /* Re-arm before reading so the next change is never missed. */
        if (arm(fd, &ev) != 0 || read_value(&v) != 0) {
            return 1;
        }
        printf("pulse %d value=%lu\n", i, v - base);
        fflush(stdout);
        if (v == last + 1) {
            good++;
        }
        last = v;
    }
    printf("p6_notify: %d of %d pulses\n", good, PULSES);
    close(fd);
    return good == PULSES ? 0 : 1;
}

int main(int argc, char **argv)
{
    if (argc == 2 && strcmp(argv[1], "server") == 0) {
        return run_server();
    }
    if (argc == 2 && strcmp(argv[1], "client") == 0) {
        return run_client();
    }
    fprintf(stderr, "usage: p6_notify server | p6_notify client\n");
    return 2;
}
