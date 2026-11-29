/*
 * rs_qnx_platform.c - rs_platform_t callbacks for QNX 8.0 (design.md 6.4, 6.5).
 *
 * Both callbacks run on the one dispatch thread, from the tick pulse handler,
 * so they never allocate and never block for long.
 */
#include "rs_qnx_platform.h"

#include <errno.h>
#include <stdio.h>
#include <string.h>

#include <sys/slog2.h>

static slog2_buffer_t s_log_buf;
static int s_log_ok;

int rs_qnx_log_open(void)
{
    slog2_buffer_set_config_t cfg;

    memset(&cfg, 0, sizeof(cfg));
    cfg.num_buffers = 1;
    cfg.buffer_set_name = "rulesmithd";
    /* Every Rulesmith line is logged at SLOG2_WARNING. */
    cfg.verbosity_level = SLOG2_WARNING;
    cfg.buffer_config[0].buffer_name = "violations";
    cfg.buffer_config[0].num_pages = 4;   /* 16 KB: about 30 full-length lines */
    if (slog2_register(&cfg, &s_log_buf, 0) == -1) {
        return -1;
    }
    s_log_ok = 1;
    return 0;
}

void rs_qnx_log(void *ctx, const char *line)
{
    (void)ctx;
    if (s_log_ok) {
        /* "%s" keeps a '%' in a signal value from being read as a format. */
        slog2f(s_log_buf, 0, SLOG2_WARNING, "%s", line);
    } else {
        fprintf(stderr, "rulesmithd: %s\n", line);
    }
}

static void rs_qnx_notify(void *ctx, rs_verdict_t from, rs_verdict_t to)
{
    rs_qnx_dev_t *dev = ctx;

    (void)from;
    (void)to;
    /* The notify list is shared with the I/O handlers, so the attr is locked
       around the trigger. Count 1 meets the default POLLARM trigger level. */
    if (iofunc_attr_lock(&dev->attr) != EOK) {
        return;
    }
    if (IOFUNC_NOTIFY_INPUT_CHECK(dev->notify, 1, 0)) {
        iofunc_notify_trigger(dev->notify, 1, IOFUNC_NOTIFY_INPUT);
    }
    iofunc_attr_unlock(&dev->attr);
}

void rs_qnx_platform_make(rs_platform_t *p, rs_qnx_dev_t *dev)
{
    p->ctx = dev;
    p->log = rs_qnx_log;
    p->notify = rs_qnx_notify;
}
