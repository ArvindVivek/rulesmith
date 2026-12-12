/*
 * pumpsim.h - a tiny simulated infusion pump that feeds the occlusion_alarm rule.
 *
 * The pump has two outputs, sampled once per tick: line pressure and an alarm
 * flag. Healthy, the pressure sits low and the alarm is off. A fault window
 * can be switched on to push the pressure up (a blocked line) and to make the
 * alarm behave: on time, never, or too late.
 *
 * Plain C11, no heap, no clock, no random numbers: the same config always gives
 * the same sequence, on the Mac (tests) and on QNX (target/qnx/pumpsim_main.c).
 */
#ifndef PUMPSIM_H
#define PUMPSIM_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum ps_fault {
    PS_FAULT_NONE = 0,          /* healthy run, no fault */
    PS_FAULT_OCCLUSION = 1,     /* line blocks; the alarm rings on time */
    PS_FAULT_ALARM_MISSING = 2, /* line blocks; the alarm never rings */
    PS_FAULT_ALARM_LATE = 3     /* line blocks; the alarm rings after the deadline */
} ps_fault_t;

/* The pump's alarm settings that match rules/occlusion_alarm.json (p_occl and occl_hold). */
#define PS_DEFAULT_LIMIT 15.0
#define PS_DEFAULT_HOLD_US 2000000u

typedef struct ps_config {
    uint32_t period_us;   /* tick length in microseconds (1000 for the demo rule) */
    ps_fault_t fault;     /* which fault to inject */
    uint64_t fault_at_us; /* when the fault window opens, in microseconds from the start */
    uint64_t fault_for_us;/* how long the fault window stays open, in microseconds */
    double limit;         /* the pump's alarm limit; 0 means PS_DEFAULT_LIMIT. Must lie between idle (8.5) and peak (20). */
    uint64_t hold_us;     /* time above the limit before the alarm is owed; PS_DEFAULT_HOLD_US for occlusion_alarm */
} ps_config_t;

typedef struct ps_state {
    uint32_t period_us;
    ps_fault_t fault;
    uint64_t fault_at_us;
    uint64_t fault_end_us;  /* fault_at_us + fault_for_us, capped so it cannot wrap */
    double limit;
    uint64_t hold_us;
    uint64_t tick;          /* ticks stepped so far */
    uint64_t high_since_us; /* time the current run of pressure > limit began */
    int in_high;            /* 1 while the previous sample was above the limit */
} ps_state_t;

/* Start a run. A zero period_us is treated as 1000. */
void ps_init(ps_state_t *s, const ps_config_t *cfg);

/* Produce one tick. alarm is 0.0 (off) or 1.0 (on). */
void ps_step(ps_state_t *s, double *pressure, double *alarm);

/* "occlusion", "alarm-missing", "alarm-late" or "none". Returns 0, or -1 if the text is not one of them. */
int ps_parse_fault(const char *text, ps_fault_t *out);

/* "2s", "500ms" or "250us". Returns 0, or -1 for a missing suffix, junk, or a value too big for 64 bits. */
int ps_parse_duration_us(const char *text, uint64_t *out_us);

#ifdef __cplusplus
}
#endif

#endif /* PUMPSIM_H */
