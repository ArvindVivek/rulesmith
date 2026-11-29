/*
 * rs_rules.h - the table of monitors linked into one program.
 *
 * `rulesmith emit` writes one rs_<rule>.c per rule, each exporting
 * `const rs_monitor_desc_t rs_rule_<rule>`, and one rs_rules.c that defines
 * the two symbols below. rulesmithd serves every entry at
 * /dev/rulesmith/<name>; the Mac harnesses look entries up by name.
 */
#ifndef RS_RULES_H
#define RS_RULES_H

#include <stddef.h>

#include "rs_monitor.h"

#ifdef __cplusplus
extern "C" {
#endif

extern const rs_monitor_desc_t *const rs_rules[];
extern const size_t rs_rule_count;

#ifdef __cplusplus
}
#endif

#endif /* RS_RULES_H */
