/*
 * rs_qnx_platform.h - the QNX side of rs_platform_t: violation lines go to
 * slogger2, verdict changes fire the rule's ionotify list.
 */
#ifndef RS_QNX_PLATFORM_H
#define RS_QNX_PLATFORM_H

/* sys/iofunc.h must come before sys/resmgr.h and sys/dispatch.h. */
#include <sys/iofunc.h>

#include "rs_runtime.h"

/* One served path. attr must stay the first member: the resource manager
   hands &attr back as ocb->attr, and the handlers cast it to this type. */
typedef struct rs_qnx_dev {
    iofunc_attr_t attr;
    iofunc_notify_t notify[3];   /* input, output, out-of-band lists */
} rs_qnx_dev_t;

/* Register buffer set "rulesmithd" with one buffer "violations".
   Returns 0, or -1 (lines then go to stderr instead). */
int rs_qnx_log_open(void);

/* platform.log: write one line (at most RS_LOG_MAX bytes) to slogger2. */
void rs_qnx_log(void *ctx, const char *line);

/* Fill *p so the runtime logs to slogger2 and notifies dev's subscribers. */
void rs_qnx_platform_make(rs_platform_t *p, rs_qnx_dev_t *dev);

#endif /* RS_QNX_PLATFORM_H */
