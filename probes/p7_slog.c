/*
 * p7_slog.c - day-1 probe P7 (docs/day1-probes.md): do slog2_register and
 * slog2f work, and does a 505-byte line (RS_LOG_MAX minus the end byte)
 * arrive whole? Check with: slog2info | grep rsprobe
 */
#include <stdio.h>
#include <string.h>

#include <sys/slog2.h>

#define LONG_LEN 505   /* RS_LOG_MAX (506) less the terminating NUL; 506 or more is cut to 505 */

int main(void)
{
    slog2_buffer_set_config_t cfg;
    slog2_buffer_t buf;
    char line[LONG_LEN + 1];
    const char *head = "p7_slog long line ";
    const char *tail = "...END";
    size_t head_len = strlen(head);
    size_t tail_len = strlen(tail);

    memset(&cfg, 0, sizeof(cfg));
    cfg.num_buffers = 1;
    cfg.buffer_set_name = "rsprobe";
    cfg.verbosity_level = SLOG2_WARNING;
    cfg.buffer_config[0].buffer_name = "probe";
    cfg.buffer_config[0].num_pages = 2;
    if (slog2_register(&cfg, &buf, 0) == -1) {
        perror("p7_slog: slog2_register (is slogger2 running?)");
        return 1;
    }

    /* "p7_slog long line " + 'x' padding + "...END", exactly 505 characters. */
    memcpy(line, head, head_len);
    memset(line + head_len, 'x', LONG_LEN - head_len - tail_len);
    memcpy(line + LONG_LEN - tail_len, tail, tail_len);
    line[LONG_LEN] = '\0';

    if (slog2f(buf, 0, SLOG2_WARNING, "%s", "p7_slog short line") == -1 ||
        slog2f(buf, 0, SLOG2_WARNING, "%s", line) == -1) {
        perror("p7_slog: slog2f");
        return 1;
    }
    printf("p7_slog: wrote 2 lines (%zu and %zu bytes) to buffer set rsprobe\n", strlen("p7_slog short line"),
           strlen(line));
    return 0;
}
