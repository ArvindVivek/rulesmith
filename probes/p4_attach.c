/*
 * p4_attach.c - day-1 probe P4 (docs/day1-probes.md): the resource-manager
 * skeleton of rulesmithd (design.md 6.1, 6.6) on its own.
 *
 * Attaches /dev/rulesmith/probe. read() returns "probe writes=<n>" then end
 * of file; every write() is accepted and counted. Run it in the background
 * and stop it with slay.
 */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

/* sys/iofunc.h must come before sys/dispatch.h. */
#include <sys/iofunc.h>
#include <sys/dispatch.h>

#define PROBE_PATH "/dev/rulesmith/probe"

static resmgr_connect_funcs_t s_connect;
static resmgr_io_funcs_t s_io;
static iofunc_attr_t s_attr;
static unsigned s_writes;
static char s_line[64];
static size_t s_len;

static int probe_read(resmgr_context_t *ctp, io_read_t *msg, RESMGR_OCB_T *ocb)
{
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
        int len = snprintf(s_line, sizeof(s_line), "probe writes=%u\n", s_writes);
        s_len = len > 0 ? (size_t)len : 0u;
    }
    /* The offset in the OCB is what makes the second read return end of file. */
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

static int probe_write(resmgr_context_t *ctp, io_write_t *msg, RESMGR_OCB_T *ocb)
{
    int status = iofunc_write_verify(ctp, msg, ocb, NULL);

    if (status != EOK) {
        return status;
    }
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) {
        return ENOSYS;
    }
    s_writes++;
    /* Accept every byte; the data itself is not needed. */
    _IO_SET_WRITE_NBYTES(ctp, _IO_WRITE_GET_NBYTES(msg));
    return _RESMGR_NPARTS(0);
}

int main(void)
{
    dispatch_t *dpp;
    dispatch_context_t *ctp;
    resmgr_attr_t rattr;

    dpp = dispatch_create();
    if (dpp == NULL) {
        perror("p4_attach: dispatch_create");
        return 1;
    }
    memset(&rattr, 0, sizeof(rattr));
    rattr.nparts_max = 1;
    rattr.msg_max_size = 2048;

    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &s_connect, _RESMGR_IO_NFUNCS, &s_io);
    /* 8.0 field names: read and write, not io_read and io_write. */
    s_io.read = probe_read;
    s_io.write = probe_write;
    iofunc_attr_init(&s_attr, S_IFCHR | 0660, NULL, NULL);

    if (resmgr_attach(dpp, &rattr, PROBE_PATH, _FTYPE_ANY, 0, &s_connect, &s_io, &s_attr) == -1) {
        fprintf(stderr, "p4_attach: resmgr_attach %s: %s\n", PROBE_PATH, strerror(errno));
        return 1;
    }
    ctp = dispatch_context_alloc(dpp);
    if (ctp == NULL) {
        perror("p4_attach: dispatch_context_alloc");
        return 1;
    }
    printf("p4_attach: serving %s\n", PROBE_PATH);
    fflush(stdout);

    for (;;) {
        dispatch_context_t *got = dispatch_block(ctp);

        if (got == NULL) {
            if (errno == EINTR) {
                continue;
            }
            perror("p4_attach: dispatch_block");
            return 1;
        }
        ctp = got;
        (void)dispatch_handler(ctp);
    }
    return 0;
}
