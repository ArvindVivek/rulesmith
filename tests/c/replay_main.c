/*
 * replay_main.c - feeds recorded traces through generated monitors.
 *
 * Linked with the rs_<rule>.c files and rs_rules.c that `rulesmith emit`
 * writes. Reads cases from stdin:
 *
 *     case <rule> <n>
 *     <n lines, each with the rule's nsig input values in signal order>
 *
 * and prints one line per case: one letter per tick, P (pending), S (holds)
 * or V (broken). tests/ts/codegen.test.ts compares that line with the
 * TypeScript streaming monitor. The harness allocates; the monitors do not.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "rs_monitor.h"
#include "rs_rules.h"

static const rs_monitor_desc_t *find(const char *name) {
    for (size_t i = 0; i < rs_rule_count; i++)
        if (strcmp(rs_rules[i]->name, name) == 0) return rs_rules[i];
    return NULL;
}

int main(void) {
    char name[64];
    long n;
    while (scanf(" case %63s %ld", name, &n) == 2) {
        const rs_monitor_desc_t *m = find(name);
        if (m == NULL || n < 0) {
            fprintf(stderr, "replay: unknown rule %s\n", name);
            return 1;
        }
        if (m->abi_version != RS_ABI_VERSION) {
            fprintf(stderr, "replay: %s has ABI version %u\n", name, (unsigned)m->abi_version);
            return 1;
        }
        void *state = malloc(m->state_size);
        double *x = malloc(sizeof(double) * (m->nsig ? m->nsig : 1));
        char *line = malloc((size_t)n + 2);
        if (state == NULL || x == NULL || line == NULL) return 1;
        m->init(state);
        for (long t = 0; t < n; t++) {
            for (uint32_t k = 0; k < m->nsig; k++) {
                if (scanf("%lf", &x[k]) != 1) {
                    fprintf(stderr, "replay: %s: short input at tick %ld\n", name, t);
                    return 1;
                }
            }
            rs_verdict_t v = m->step(state, x);
            line[t] = v == RS_PENDING ? 'P' : v == RS_SAT ? 'S' : v == RS_VIOL ? 'V' : '?';
        }
        line[n] = '\n';
        line[n + 1] = '\0';
        fputs(line, stdout);
        free(line);
        free(x);
        free(state);
    }
    return ferror(stdout) ? 1 : 0;
}
