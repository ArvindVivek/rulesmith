# Rulesmith design

This is the frozen design. Code comments point to its section numbers, so
keep the numbering stable. Research and sources are in `docs/research.md`;
tasks are in `docs/build-plan.md`.

Wording rule: we never claim a proof of correctness. The accurate claim is
"the TypeScript evaluators are checked against RTAMT on 10,000 random traces
per rule; the generated C is checked against the TypeScript streaming monitor
at every tick; the approved examples get mutation testing". There is no
direct comparison of the C with RTAMT, so never say there is.

## 1. Overview and non-goals

```
 English sentence
      │  AI step (host, design time only)            §9
      ▼
 rule file (JSON): signals, params, formula,
 assumptions, six example timelines
      │  person approves the timelines, not the formula
      ▼
 parse + type-check + lower → IR                     §2, §3
      │  look-ahead and memory bound, printed        §4
      │  mutation check on the timelines             §8
      ▼
 deterministic C99 generator (no AI)                 §7
      │  checked against RTAMT and the TS evaluators  §8
      ▼
 monitor object (rs_monitor.h ABI)                   §5
      │  linked into rulesmithd on QNX 8.0           §6
      ▼
 /dev/rulesmith/<rule>: writes in, verdict out,
 pulses on change, slogger2 on violation
```

Goals:

- A person who cannot read temporal logic can still say "yes, that is what
  the sentence means", because they judge concrete timelines.
- The monitor has fixed memory and fixed work per tick, both known before any
  code is generated, and never allocates after start.
- There is no AI at run time. The model drafts a rule file; everything after
  the person's approval is ordinary code.

Non-goals:

- No claim of formal correctness. The generator is tested, not proven.
- No arbitrary STL: only the subset in §2. No unbounded future operators, no
  nesting depth or arithmetic beyond linear sums.
- No sub-millisecond periods (§11), no multi-rate rules (one period per
  rule), no rules over more than 32 signals.
- Not a hazard analysis tool. It does not decide which rules a device needs.
- Not a certified artifact. It is a tool that makes hand-written monitors
  unnecessary and reviewable.

## 2. Grammar

Discrete-time STL. Time is in whole ticks of the rule's period. The rule is
one formula of the form `always ( body )`; the outer `always` is unbounded
and implicit in the IR (the rule holds when `body` holds at every decided
instant). Every temporal operator inside `body` carries a window, except
`historically` and `once`, which may omit it to mean "since the start".

EBNF, lowest precedence first (mirrors `host/rulesmith/src/parse.ts`):

```
rule      = "always" "(" formula ")" ;
formula   = implies ;
implies   = or [ "implies" implies ] ;               (* right associative *)
or        = and { "or" and } ;
and       = untilx { "and" untilx } ;
untilx    = unary [ "until" interval unary ] ;      (* not chainable *)
unary     = "not" unary
          | ( "always" | "eventually" ) interval unary
          | ( "historically" | "once" ) [ interval ] unary
          | primary ;
primary   = "(" formula ")"
          | ( "rise" | "fall" ) "(" formula ")"
          | "true" | "false"
          | atom ;
atom      = linexpr cmp linexpr
          | IDENT ;                                  (* a bool signal *)
linexpr   = [ "-" ] term { ( "+" | "-" ) term } ;
term      = NUMBER | IDENT | NUMBER "*" IDENT ;
cmp       = "<" | "<=" | ">" | ">=" ;               (* no "==" *)
interval  = "[" dur "," dur "]" ;
dur       = NUMBER unit | IDENT ;                    (* IDENT: a duration param *)
unit      = "ms" | "s" | "min" | "h" ;
```

Static rules, checked in `spec.ts` (`lowerSpec`) with plain-English errors:

- Names are lower_snake_case, at most 32 characters, not keywords, unique
  across signals and params.
- A signal is `bool` (used by name) or `real` (used only inside a
  comparison). A bool may not appear in arithmetic; a real may not appear
  alone.
- A param is a duration (`"2s"`) or a number (`"1.1"`), marked `stated` (from
  the sentence) or `assumed` (chosen by the drafter), with a note.
- Every duration must be a whole number of periods. Windows have lo ≤ hi and
  at most 2^30 ticks. The period is at least 1 ms.
- `==` is rejected on purpose: equality of sampled reals is fragile and
  RTAMT reports a tie there. Write a range.
- Comparisons are normalized to `sum(coef · sig) op rhs`.

The rule file (`RULE_SPEC_SCHEMA` in `spec.ts`) has `name`, `period`,
`signals`, `params`, `formula`, `assumptions` and `timelines`. A timeline is
`{id, expect: pass|fail, boundary, note, length, steps[{at, set[{signal,
value}]}]}`; a signal keeps its value until a later step sets it, and starts
at 0.

## 3. IR and meaning

The IR (`host/rulesmith/src/ir.ts`) is the only input to every later stage:

```ts
type Expr =
  | { k: 'const'; v: boolean }
  | { k: 'bool'; sig: string }
  | { k: 'cmp'; terms: {coef: number; sig: string}[]; op: Cmp; rhs: number }
  | { k: 'not'; a: Expr }
  | { k: 'and' | 'or' | 'implies'; a: Expr; b: Expr }
  | { k: 'always' | 'eventually'; lo: number; hi: number; a: Expr }        // [t+lo, t+hi]
  | { k: 'historically' | 'once'; lo: number; hi: number | null; a: Expr } // [t-hi, t-lo]
  | { k: 'until'; lo: number; hi: number; a: Expr; b: Expr }
  | { k: 'rise' | 'fall'; a: Expr };
```

Meaning on a finite trace of N samples, instants 0..N−1. Windows are clipped
to the trace, exactly as RTAMT 0.4.10 does:

| Node | True at τ when |
|---|---|
| `cmp` | Σ coef·x(τ) op rhs, in double precision |
| `eventually[lo,hi] φ` | some s in [τ+lo, τ+hi] ∩ [0, N−1] has φ(s); false if that set is empty |
| `always[lo,hi] φ` | every s in that set has φ(s); true if empty |
| `once[lo,hi] φ` | some s in [τ−hi, τ−lo] ∩ [0, N−1] has φ(s); unbounded: s in [0, τ] |
| `historically[lo,hi] φ` | every s in that set has φ(s); true if empty |
| `a until[lo,hi] b` | some s in [τ+lo, τ+hi] ∩ [0, N−1] has b(s), and a(s') for every s' in [τ, s) |
| `rise(φ)` | φ(τ) and not φ(τ−1); φ(−1) counts as false |
| `fall(φ)` | not φ(τ) and φ(τ−1); φ(−1) counts as true |

The rule **holds on a trace** when `body(τ)` is true at every **decided**
instant τ ∈ [0, N−1−D], where D is the look-ahead of §4. Instants after
N−1−D are not reported, because their future windows are cut off by the end
of the trace. On decided instants clipping only ever affects past windows,
so the streaming monitor and the offline evaluator agree there.

These clipping rules were probed against RTAMT and are pinned by
`tests/py/test_oracle.py`, for example `(a > 0.5) until[0:2] (b > 0.5)` over
a = [1,2,0,1,0,0.5], b = [0,1,1,0,0,1] gives signs [1,1,1,−1,−1,1].

## 4. Look-ahead and memory bound

The monitor reads one sample per tick. A node whose value at τ depends on
samples up to τ + d can only be decided at tick τ + d; d is its delay. The
rule's verdict at tick t is for instant t − D, with D = delay(body), and is
PENDING while t < D. Code: `host/rulesmith/src/analyze.ts`.

| Node | Delay | State bytes | What the state is |
|---|---|---|---|
| const, bool, cmp, not | child's (0 for atoms) | 0 | none |
| and, or, implies | max(da, db) | 0 if da = db, else \|da − db\| + 8 | delay line (1 byte per tick) for the faster child |
| eventually[lo,hi] | d + hi | 8 | position of the last true sample |
| always[lo,hi] | d + hi | 8 | position of the last false sample |
| until[lo,hi] | max(da, db) + hi | align + (hi+1)·8 + (hi−lo+1)·8 + 16 | two position queues |
| once/historically[lo,hi] | d | (lo = 0 ? 0 : lo + 8) + 8 | delay line of lo ticks, one position |
| once/historically (unbounded) | d | 1 | one sticky bit |
| rise, fall | d | 1 | previous value |

The 8 in each ring is its header (head and count, two uint32). Positions are
int64 tick indices.

**Why each bound holds.**

- *Delay line.* It holds the faster child's outputs until the slower child
  catches up. The node pops before it pushes, so it never holds more than
  the gap.
- *eventually/always.* When child value for position s arrives, the node
  answers for τ = s − hi, whose window [τ+lo, s] has been fully seen. The
  last true position p ≤ s is enough: eventually holds iff p ≥ τ+lo. always
  is the dual with the last false position. One int64.
- *until.* qa keeps the positions in [τ, s] where a is false; qb keeps the
  positions in [τ+lo, s] where b is true. Entries are strictly increasing
  positions inside a window of hi+1 (respectively hi−lo+1) ticks, and the
  node drops stale fronts before it pushes, so neither queue can exceed its
  window. The answer is: qb has a front w, and qa is empty or its front is
  ≥ w.
- *bounded once/historically.* The child is delayed by lo ticks; then the
  last matching position p is enough: once holds iff p ≥ τ−hi. The C ring
  reads the old slot before writing the new one, so it needs only lo slots;
  the TS FIFO pushes first and reports a capacity of lo + 1.
- *rise/fall, unbounded past.* One bit each.

The total is checked against `MAX_STATE_BYTES` = 1 MiB. Over that, the rule
is refused with a `BudgetError` naming the costliest node and suggesting a
longer period (10 ms or 100 ms). The TS streaming monitor
(`host/rulesmith/src/online.ts`) records every queue's high-water mark, and
`tests/ts/online.test.ts` checks peak ≤ capacity on 400 random formulas, so
the bounds are measured, not just argued.

Work per tick is O(number of nodes): every node does a fixed number of
operations per tick, plus queue pops. Pops are amortized O(1); the worst
single tick pops at most a window's worth, so the worst case is reported
separately and measured on QNX (`docs/day1-probes.md`).

**Worked example: `rules/occlusion_alarm.json`**, period 1 ms:

```
always ((historically[0s, occl_hold] (pressure > p_occl))
        implies eventually[0s, alarm_deadline] alarm)
p_occl = 15, occl_hold = 2s (2000 ticks), alarm_deadline = 1s (1000 ticks)
```

| Node | Delay | Bytes |
|---|---|---|
| historically[0, 2000] | 0 | 8 |
| eventually[0, 1000] | 1000 | 8 |
| implies (gap 1000) | 1000 | 1008 |
| **rule** | **1000 ticks (1 s)** | **1024** |

## 5. C ABI

Two headers in `target/core`, both plain C with no OS calls.

**`rs_monitor.h`**: what every generated monitor exports.

```c
#define RS_ABI_VERSION 1u
typedef enum rs_verdict { RS_PENDING = 0, RS_SAT = 1, RS_VIOL = 2 } rs_verdict_t;
typedef struct rs_monitor_desc {
    uint32_t abi_version;          /* RS_ABI_VERSION */
    const char *name;              /* rule name, lower_snake_case */
    const char *text;              /* the formula as written */
    uint32_t period_us;
    uint32_t nsig;
    const char *const *sig_names;  /* nsig names, in input order */
    int64_t delay_ticks;           /* D */
    size_t state_size;             /* bytes the caller provides */
    void (*init)(void *state);
    rs_verdict_t (*step)(void *state, const double *inputs);
} rs_monitor_desc_t;
```

`step` consumes one tick of inputs (nsig doubles) and returns the verdict
for instant tick − D, or `RS_PENDING` while tick < D. It runs in bounded
time and touches only `*state`.

**`rs_runtime.h`**: the portable wrapper the QNX layer drives.

- `rs_runtime_init(rt, desc, state, state_len, platform)`: checks the ABI
  version and that `state_len ≥ state_size`, then calls `desc->init`.
- `rs_runtime_set_input(rt, sig, value)`: latches a value, used from the next
  tick on. Rejects NaN and unknown indexes with `RS_EINVAL`. Inputs start at
  0. Every real change goes into a 64-entry history ring
  (`rs_change_t {tick, sig, value}`).
- `rs_runtime_find_signal(rt, name)`: name to index, or `RS_EINVAL`.
- `rs_runtime_tick(rt)`: steps once. On a verdict change it calls
  `platform.notify(ctx, from, to)`. On the first violation of a run of
  violations it formats one report and calls `platform.log(ctx, line)`.
- `rs_format_violation(rt, tau, buf, len)`: writes, within `RS_LOG_MAX` =
  506 bytes (measured on the 8.0 guest with probe P7: `slog2info` shows at
  most 505 characters of one `slog2f` line; a 511-character line came back
  cut):
  `rule <name> broken at tick <tau> (<sec> s); window ticks <a>..<b>; recent inputs: ...`,
  newest change first, ending in ` ...` if truncated.
- `rs_platform_t {ctx, log, notify}` is the only way the runtime reaches the
  OS. On the Mac the tests capture both calls; on QNX they go to slogger2 and
  to the notify list.

Limits: `RS_MAX_SIGNALS` = 32, `RS_HISTORY` = 64.

## 6. QNX layer: `rulesmithd`

Not written yet (`target/qnx/README.md`). This section is its contract. All
calls below are checked against the QNX 8.0 documentation pages in §6.7.

### 6.1 Process shape

- One process, `rulesmithd`, serves every rule linked into it, each at
  `/dev/rulesmith/<name>`. The generator emits `rs_rules.c` with
  `const rs_monitor_desc_t *const rs_rules[]` and `rs_rule_count`.
- One dispatch thread, so there is no locking between the timer and the
  message handlers beyond the attr lock the notify calls require.
- Start-up does all allocation: `dispatch_create`, one `resmgr_attach` per
  rule, `dispatch_context_alloc`, `slog2_register`, one timer per rule, and
  static state blocks (`static max_align_t` arrays sized from
  `state_size`). After the first tick nothing allocates. `mlockall` is not
  called: in 8.0 it is a no-op because all memory is already locked.
- The thread runs `SCHED_FIFO` at a fixed priority (default 30, `-p`) via
  `pthread_setschedparam`. Priorities above the unprivileged range need
  `PROCMGR_AID_PRIORITY`; `resmgr_attach` needs `PROCMGR_AID_PATHSPACE`.
- `rulesmithd` does not keep root. With `-u <uid>[:<gid>]`, started by root, it
  first calls `procmgr_ability(0, PROCMGR_ADN_NONROOT | PROCMGR_AOP_ALLOW |
  PROCMGR_AOP_LOCK | PROCMGR_AOP_INHERIT_NO | PROCMGR_AID_PATHSPACE, ...,
  PROCMGR_AID_EOL)`, then `setgroups(0, NULL)`, `setgid`, `setuid`, and checks
  that it cannot get root back. This happens before anything is created, so
  the channel, the paths, the timers and the priority are all obtained as
  that user. The set of abilities was measured, not guessed
  (`evidence/unprivileged.txt`, `scripts/qnx/unprivileged.sh`):
  - `PROCMGR_AID_PATHSPACE` is kept. Control: the same user started with
    `on -u 1000:1000 ./rulesmithd` gets "resmgr_attach ...: Operation not
    permitted".
  - `PROCMGR_AID_PRIORITY` is kept only when `-p` is above 63. Priority 63
    works without it; 64 is refused without it ("Operation not permitted")
    and works with it. The default, 30, needs no ability.
  - Nothing else is needed: `public_channel` is allowed for a non-root
    process by default, and the timers, pulses to its own channel and
    slogger2 needed no ability. `pidin -p rulesmithd users` shows uid, euid
    and suid all 1000; `pidin -p rulesmithd abilities` shows `pathspace RNL-`
    and `priority R---`.
  - The device files are then owned by that user with mode 0660, so a client
    must be root or that uid/gid. The demo clients run as root.
  A system with a security policy would use `secpol_resmgr_attach()`
  instead; that was not tried here.

### 6.2 Tick source

- Per rule: `timer_create(CLOCK_MONOTONIC, &ev, &id)` with `ev` a
  `SIGEV_PULSE_INIT` pulse to the dispatch channel, and a pulse code from
  `pulse_attach(dpp, MSG_FLAG_ALLOC_PULSE, 0, on_tick, rule)`.
- `timer_settime` with an interval of `period_us`. `TIMER_PRECISE` has no
  effect in 8.0; `TIMER_TOLERANCE` is left at its default because Rulesmith
  periods are ≥ 1 ms and the high-resolution path
  (`PROCMGR_AID_HIGH_RESOLUTION_TIMER`) is not needed.
- **Time comes from the clock, not the pulse count.** `on_tick` reads
  `clock_gettime_mon_ns()`, computes how many periods are due since start,
  and steps until caught up (at most 100 steps per pulse), counting each
  extra step as an overrun. Inputs are sample-and-hold, so a caught-up step
  sees the latest values. Overruns are reported in the status and logged.
- **What the guest showed (2026-11-30).** Timer pulses arrive on the system
  clock tick (a 2.5 ms timer fired after 3 ms), and the tick's phase against
  `CLOCK_MONOTONIC` drifts slowly, so pulses come slightly less often than
  once per period of clock time. Two consequences. First, stepping by the
  clock is needed, not just careful: counting pulses would run the monitor
  slow. Second, when a pulse lands just before a period boundary, jitter of
  a few microseconds made the due count go 0, 2, 0, 2, and each 2 was booked
  as an overrun though nothing ran a tick late (one run showed 8.9%). So a
  pulse that arrives within half a period before its tick is due steps it
  then; a pulse with nothing due and less than half a period gone does
  nothing. An overrun now means what the status line says: a step that ran a
  whole tick late.

### 6.3 Inputs: two write paths

Both latch values through `rs_runtime_set_input`; the latest write before a
tick wins.

1. **Text** (shell and demo): `write()` of one or more complete lines
   `name=value\n`, e.g. `echo "pressure=17.5" > /dev/rulesmith/occlusion_alarm`.
   A write is parsed whole, at most 1024 bytes, into a fixed buffer; nothing
   carries over between writes. Unknown names, bad numbers and NaN fail the
   whole write with `EINVAL` and change nothing. The handler calls
   `iofunc_write_verify` first and sets the written byte count with
   `_IO_SET_WRITE_NBYTES`.
2. **Binary** (device processes): `devctl(fd, RS_DCMD_SET_INPUTS, buf, n, NULL)`
   with `buf` an array of

   ```c
   typedef struct rs_input { uint32_t sig; double value; } rs_input_t; /* 16 bytes, 4 of padding, zeroed */
   #define RS_DCMD_SET_INPUTS __DIOT(_DCMD_MISC, 0x01, rs_input_t[RS_MAX_SIGNALS])
   ```

   `n` must be a multiple of `sizeof(rs_input_t)` and at most 32 entries
   (512 bytes, well under the 16 KB devctl limit). Indexes are the order of
   `sig_names`, which a client reads once from the status text. The whole
   batch is checked before any value is latched.

The header `target/qnx/rs_dcmd.h` (shared with clients) holds these
definitions and the status struct.

### 6.4 Outputs

- **`read()`** returns one status line, then end of file:

  ```
  rule=occlusion_alarm verdict=SAT tick=123456 instant=122456 violations=0 changes=1 last_violation=-1 overruns=0 signals=pressure,alarm
  ```

  Each open gets a fresh snapshot at offset 0 (`iofunc_read_verify`, then the
  offset in the OCB). `cat /dev/rulesmith/occlusion_alarm` is the demo's
  status check.
- **`devctl(fd, RS_DCMD_GET_STATUS, &st, sizeof st, NULL)`**:

  ```c
  typedef struct rs_status {
      uint32_t abi_version;          /* RS_ABI_VERSION */
      uint32_t verdict;              /* rs_verdict_t */
      uint64_t tick;
      uint64_t violations;
      uint64_t changes;
      int64_t  last_violation_tau;   /* -1 if none */
      int64_t  delay_ticks;
      uint32_t period_us;
      uint32_t overruns;
  } rs_status_t;
  #define RS_DCMD_GET_STATUS __DIOF(_DCMD_MISC, 0x02, rs_status_t)
  ```

  The devctl handler first calls `iofunc_devctl_default` for the standard
  commands (`iofunc_devctl_verify` is deprecated in 8.0), then handles these
  two and returns `ENOTTY` for anything else.
- **slogger2**: `slog2_register` with one buffer set `rulesmithd`, one buffer
  `violations`. `platform.log` calls `slog2f(buf, 0, SLOG2_WARNING, "%s", line)`;
  lines are already ≤ 505 characters. Read with `slog2info -b rulesmithd`.

### 6.5 Subscriptions: pulses on verdict change

Server side:

- The rule's attr is extended with `iofunc_notify_t notify[3]`, set up with
  `IOFUNC_NOTIFY_INIT`.
- The `notify` I/O handler calls
  `iofunc_notify(ctp, msg, attr->notify, 0, NULL, &armed)` (trigger 0: the
  condition is "a change happened after arming", so arming never fires at
  once), then returns `_RESMGR_NPARTS(1)` as the page describes.
- `platform.notify` (called from `rs_runtime_tick` on every verdict change)
  locks the attr with `iofunc_attr_lock`, checks
  `IOFUNC_NOTIFY_INPUT_CHECK`, and calls
  `iofunc_notify_trigger(attr->notify, 1, IOFUNC_NOTIFY_INPUT)`.
- `close_ocb` calls `iofunc_notify_remove(ctp, attr->notify)` before the
  default close, so a client that exits leaves nothing armed.

Client side (the demo's `rs_watch` tool):

```c
int chid = ChannelCreate(_NTO_CHF_PRIVATE);
int coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
int fd = open("/dev/rulesmith/occlusion_alarm", O_RDONLY);
struct sigevent ev;
SIGEV_PULSE_INIT(&ev, coid, SIGEV_PULSE_PRIO_INHERIT, _PULSE_CODE_MINAVAIL, 0);
MsgRegisterEvent(&ev, fd);            /* required in 8.0; pass the server fd */
for (;;) {
    ionotify(fd, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &ev);
    struct _pulse p;
    MsgReceivePulse(chid, &p, sizeof p, NULL);
    /* read() or RS_DCMD_GET_STATUS for the new verdict */
}
```

PPS and global channels are discontinued in 8.0, which is why the notify
path is used.

### 6.6 I/O function table

`iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect, _RESMGR_IO_NFUNCS, &io)`,
then override `io.read`, `io.write`, `io.devctl`, `io.notify` and
`io.close_ocb`. The 8.0 field names are `read`, `write`, `notify`, `devctl`
(not `io_read` and so on). Attr: `iofunc_attr_init(&attr, S_IFCHR | 0660, NULL, NULL)`.
Include `sys/iofunc.h` before `sys/resmgr.h`/`sys/dispatch.h`.

### 6.7 API table

LR = `https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/`

| API | Header | Signature (QNX 8.0) | Used for | Doc |
|---|---|---|---|---|
| dispatch_create | sys/dispatch.h | `dispatch_t *dispatch_create(void)` | dispatch channel | LR d/dispatch_create.html |
| dispatch_context_alloc | sys/dispatch.h | `dispatch_context_t *dispatch_context_alloc(dispatch_t *dpp)` | the one context (after the first attach) | LR d/dispatch_context_alloc.html |
| dispatch_block / dispatch_handler | sys/dispatch.h | `dispatch_context_t *dispatch_block(dispatch_context_t *ctp)`; `int dispatch_handler(dispatch_context_t *ctp)` | main loop | LR d/dispatch_block.html, LR d/dispatch_handler.html |
| resmgr_attach | sys/resmgr.h | `int resmgr_attach(dispatch_t *dpp, resmgr_attr_t *attr, const char *path, enum _file_type file_type, unsigned flags, const resmgr_connect_funcs_t *connect_funcs, const resmgr_io_funcs_t *io_funcs, RESMGR_HANDLE_T *handle)` | `/dev/rulesmith/<rule>`; needs `PROCMGR_AID_PATHSPACE` | LR r/resmgr_attach.html |
| resmgr_io_funcs_t | sys/resmgr.h | fields `read`, `write`, `notify`, `devctl`, `close_ocb`, ... | handler table | LR r/resmgr_io_funcs_t.html |
| iofunc_func_init | sys/iofunc.h | `void iofunc_func_init(unsigned nconnect, resmgr_connect_funcs_t *c, unsigned nio, resmgr_io_funcs_t *io)` | default handlers | LR i/iofunc_func_init.html |
| iofunc_attr_init | sys/iofunc.h | macro `iofunc_attr_init(attr, mode, dattr, info)` over `iofunc_attr_init_sized` | device attr | LR i/iofunc_attr_init.html |
| iofunc_read_verify | sys/iofunc.h | `int iofunc_read_verify(resmgr_context_t *ctp, io_read_t *msg, iofunc_ocb_t *ocb, int *nonblock)` | read checks | LR i/iofunc_read_verify.html |
| iofunc_write_verify | sys/iofunc.h | `int iofunc_write_verify(resmgr_context_t *ctp, io_write_t *msg, iofunc_ocb_t *ocb, int *nonblock)` | write checks | LR i/iofunc_write_verify.html |
| iofunc_notify | sys/iofunc.h | `int iofunc_notify(resmgr_context_t *ctp, io_notify_t *msg, iofunc_notify_t *nop, int trig, const int *notifycounts, int *armed)` | arm a subscriber; returns −1 on success, then `_RESMGR_NPARTS(1)` | LR i/iofunc_notify.html |
| iofunc_notify_trigger | sys/iofunc.h | `void iofunc_notify_trigger(iofunc_notify_t *nop, int count, int index)` | fire on verdict change (attr locked) | LR i/iofunc_notify_trigger.html |
| iofunc_notify_remove | sys/iofunc.h | `void iofunc_notify_remove(resmgr_context_t *ctp, iofunc_notify_t *nop)` | drop a closing client | LR i/iofunc_notify_remove.html |
| iofunc_attr_lock / iofunc_attr_unlock | sys/iofunc.h | `int iofunc_attr_lock(iofunc_attr_t *attr)`; `int iofunc_attr_unlock(iofunc_attr_t *attr)` | hold the attr while the tick handler triggers notifies | LR i/iofunc_attr_lock.html, LR i/iofunc_attr_unlock.html |
| iofunc_devctl_default | sys/iofunc.h | `int iofunc_devctl_default(resmgr_context_t *ctp, io_devctl_t *msg, iofunc_ocb_t *ocb)` | standard devctl checks first (`iofunc_devctl_verify` is deprecated); `_RESMGR_DEFAULT` means "ours" | LR i/iofunc_devctl_default.html |
| iofunc_close_ocb_default | sys/iofunc.h | `int iofunc_close_ocb_default(resmgr_context_t *ctp, void *reserved, iofunc_ocb_t *ocb)` | close after dropping the client's notify | LR i/iofunc_close_ocb_default.html |
| resmgr_msgread | sys/resmgr.h | `ssize_t resmgr_msgread(resmgr_context_t *ctp, void *msg, size_t size, size_t offset)` | fetch write and devctl data past the header | LR r/resmgr_msgread.html |
| message_connect | sys/dispatch.h | `int message_connect(dispatch_t *dpp, int flags)` | side-channel coid the timer pulses arrive on (`MSG_FLAG_SIDE_CHANNEL`) | LR m/message_connect.html |
| macros | sys/iofunc.h, sys/resmgr.h, devctl.h, sys/siginfo.h | `IOFUNC_NOTIFY_INIT`, `IOFUNC_NOTIFY_INPUT`, `IOFUNC_NOTIFY_INPUT_CHECK`, `_RESMGR_CONNECT_NFUNCS`, `_RESMGR_IO_NFUNCS`, `_RESMGR_DEFAULT`, `SETIOV`, `_RESMGR_NPARTS`, `_IO_SET_READ_NBYTES`, `_IO_SET_WRITE_NBYTES`, `_IO_XTYPE_MASK`/`_IO_XTYPE_NONE`, `_DEVCTL_DATA`, `__DIOT`/`__DIOF`, `SIGEV_PULSE_PRIO_INHERIT`, `_PULSE_CODE_MINAVAIL` | notify setup, replies, devctl codes, pulse codes | LR i/iofunc_notify.html, LR r/resmgr_io_funcs_t.html, LR d/devctl.html, LR s/sigevent.html |
| resmgr_msgreply | sys/resmgr.h | `int resmgr_msgreply(resmgr_context_t *ctp, void *ptr, size_t len)` | devctl replies if needed | LR r/resmgr_msgreply.html |
| devctl | devctl.h | `int devctl(int fd, int dcmd, void *dev_data_ptr, size_t n_bytes, int *dev_info_ptr)` | client: SET_INPUTS, GET_STATUS; data under 16 KB | LR d/devctl.html |
| pulse_attach | sys/dispatch.h | `int pulse_attach(dispatch_t *dpp, int flags, int code, int (*func)(message_context_t *ctp, int code, unsigned flags, void *handle), void *handle)` | tick pulse handler; `MSG_FLAG_ALLOC_PULSE`; handler returns 0 | LR p/pulse_attach.html |
| SIGEV_PULSE_INIT | sys/siginfo.h | `SIGEV_PULSE_INIT(&event, coid, priority, code, value)` | timer and client events | LR s/sigevent.html |
| timer_create | time.h | `int timer_create(clockid_t clock_id, struct sigevent *evp, timer_t *timerid)` | per-rule tick, `CLOCK_MONOTONIC` | LR t/timer_create.html |
| timer_settime | time.h | `int timer_settime(timer_t timerid, int flags, const struct itimerspec *value, struct itimerspec *ovalue)` | period; `TIMER_TOLERANCE` exists, `TIMER_PRECISE` has no effect in 8.0 | LR t/timer_settime.html |
| clock_gettime_mon_ns | time.h | `uint64_t clock_gettime_mon_ns(void)` | catch-up arithmetic | LR c/clock_gettime_ns.html |
| ClockPeriod | sys/neutrino.h | `int ClockPeriod(clockid_t id, const struct _clockperiod *new, struct _clockperiod *old, int reserved)` | probe only; `new` must be NULL in 8.0 | LR c/clockperiod.html |
| pthread_setschedparam | pthread.h | `int pthread_setschedparam(pthread_t thread, int policy, const struct sched_param *param)` | `SCHED_FIFO` priority | LR p/pthread_setschedparam.html |
| procmgr_ability | sys/procmgr.h | `int procmgr_ability(pid_t pid, unsigned ability, ...)` | called once, as root, before anything is created: `PROCMGR_ADN_NONROOT \| PROCMGR_AOP_ALLOW \| PROCMGR_AOP_LOCK \| PROCMGR_AOP_INHERIT_NO \| PROCMGR_AID_PATHSPACE`, and `PROCMGR_AID_PRIORITY` only when `-p` is above 63; then `setgid`/`setuid` to the `-u` user (§6.1, `evidence/unprivileged.txt`) | LR p/procmgr_ability.html |
| slog2_register | sys/slog2.h | `int slog2_register(slog2_buffer_set_config_t *config, slog2_buffer_t *handles, uint32_t flags)` | log buffer; link `-lslog2` | LR s/slog2_register.html |
| slog2f | sys/slog2.h | `int slog2f(slog2_buffer_t buffer, uint16_t code, uint8_t severity, const char *format, ...)` | violation report, ≤ 505 characters | LR s/slog2f.html |
| ChannelCreate | sys/neutrino.h | `int ChannelCreate(unsigned flags)` | client pulse channel (`_NTO_CHF_PRIVATE`) | LR c/channelcreate.html |
| ConnectAttach | sys/neutrino.h | `int ConnectAttach(uint32_t reserved, pid_t pid, int chid, unsigned index, int flags)` | client self-connection; `reserved` = 0 | LR c/connectattach.html |
| MsgRegisterEvent | sys/neutrino.h | `int MsgRegisterEvent(struct sigevent *event, int coid)` | client; required before arming; coid is the server fd | LR m/msgregisterevent.html |
| ionotify | unistd.h | `int ionotify(int fd, int action, int flags, const struct sigevent *event)` | client: `_NOTIFY_ACTION_POLLARM`, `_NOTIFY_COND_INPUT` | LR i/ionotify.html |
| MsgReceivePulse | sys/neutrino.h | `int MsgReceivePulse(int chid, void *pulse, size_t bytes, struct _msg_info *info)` | client wait | LR m/msgreceivepulse.html |
| MsgSendPulse | sys/neutrino.h | `int MsgSendPulse(int coid, int priority, int code, long value)` | probe and test harness only | LR m/msgsendpulse.html |
| mlockall | sys/mman.h | `int mlockall(int flags)` | not called: a no-op in 8.0 | LR m/mlockall.html |
| qcc | utility | `qcc -Vgcc_ntox86_64` | cross-compiler (GCC 12) | https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html |
| slog2info | utility | `slog2info -b violations` | read the log in the demo | https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slog2info.html |

Signatures marked with parameter names were taken from the doc pages during
research (the six rows from `iofunc_attr_lock` to `message_connect` were read
from their pages on 2026-11-28, when `target/qnx` was written). The macro row
lists where each macro is described; their values come from the SDK headers.
Every QNX-specific name `target/qnx/*.c` uses is in this table (plain POSIX
calls such as `pthread_self` are not). The first real compile was on
2026-11-30 with `qcc` from the Linux-host SDP 8.0 in WSL2
(`docs/build-plan.md` W-5): `target/qnx/` and `probes/` built under `-Wall
-Wextra -Werror` with no source change, so no signature in this table had
to be corrected. What the guest answered about the open points:
`iofunc_notify` returning −1 followed by a one-part reply of `msg->o` works;
the default read and notify handlers needed no separate 64-bit versions for
`cat`, `echo`, `ionotify` and `devctl` clients; two watchers on one rule
both get every change; the timer's pulse to the manager's own side channel
needs no `MsgRegisterEvent` (the client's `ionotify` event does); and the
status line's `instant = tick − 1 − D` equals the tick in the violation
line (`evidence/qnx-demo.txt`).

## 7. Code generation

`host/rulesmith/src/codegen.ts`, run as `rulesmith emit <rule.json>... --out
<dir>` (`make gen` writes `build/gen/`). Input: the IR and its `Analysis`.
Output: `rs_<name>.c` exporting `const rs_monitor_desc_t rs_rule_<name>`, plus
`rs_rules.c`, the table declared in `target/core/rs_rules.h`. No AI.

- **Nodes** are numbered in post-order. Each node becomes fixed fields in one
  `struct state` and a fixed block of statements in `step`. There are no
  function pointers, loops over the formula, recursion or heap use in the
  output. The only loops are queue pops, bounded by the window.
- **Field order** is the tick counter and int64 positions first, then uint32
  ring headers, then uint8 delay lines and bits, so padding occurs only at
  the end. The analysis in §4 does not count the 8-byte tick counter, so the
  bound is `sizeof(struct state) ≤ round_up(stateBytes, 8) + 8`, and the
  generator emits a `_Static_assert` for it.
- **Warm-up.** A node's output exists from tick d(node) on. The step code
  checks `tick >= d` with constants; before D the step returns `RS_PENDING`.
- **Per node** (s is the position whose child value just arrived, τ = s − hi
  the instant answered; every `last` starts at `INT64_MIN`):
  - `cmp`: `s = 0; s = s + c0*x[i0]; ...; s op rhs`, one product per
    statement, summed left to right in double, the same order as the TS
    evaluators. No compiler may fuse a multiply-add, so results match bit
    for bit: the file sets `#pragma STDC FP_CONTRACT OFF` for clang, and
    GCC and qcc builds pass `-ffp-contract=off` (GCC does not know the
    pragma and `-Wall -Werror` rejects it; found on gcc 15 in WSL).
  - `and/or/implies`: when the slower child is ready, read the faster
    child's value from its delay line, then push the new one (pop before
    push), and combine.
  - `eventually`: `if (v) last = s; out = last >= s - (hi - lo)`.
    `always`: the dual with the last false position.
  - `until`: when τ ≥ 0, pop qa fronts < τ and qb fronts < τ+lo; push s
    into qa if a is false, into qb if b is true and s ≥ lo; when τ ≥ 0,
    `out = qb nonempty && (qa empty || qb.front <= qa.front)`.
  - bounded `once/historically`: a lo-slot delay line (read the old slot,
    then write), then the last witness position; `out = s >= lo && last >=
    s - hi` for once and its negation, with the last false position, for
    historically.
  - unbounded: sticky bit. `rise/fall`: previous bit, initialized to 0 for
    rise and 1 for fall.
- **The rule verdict** is the body's output: `RS_SAT` if true, `RS_VIOL` if
  false.
- The TS streaming monitor in `online.ts` is the same algorithm, written
  first so it could be checked on the Mac; the generator is a transcription
  of it. `tests/ts/codegen.test.ts` compiles the three rules plus 304 random
  and hand-written formulas into one program with `tests/c/replay_main.c`
  and requires the C verdict to equal `online.ts` at every tick (about
  772,000 ticks per run). `online.ts` is in turn compared with RTAMT (§8).
- Emitted C is C99, compiled on the Mac with `-std=c11 -Wall -Wextra
  -Werror -ffp-contract=off` and for QNX with `qcc -Vgcc_ntox86_64
  -std=gnu11 -Wall -Wextra -Werror -O2 -ffp-contract=off`. qcc (GCC 12.2)
  accepts `-ffp-contract=off`, and the generated `#pragma STDC FP_CONTRACT
  OFF` is guarded so GCC never sees it.
- `make qnx-equiv` replays the same traces through the host-built and the
  QNX-built monitors and compares every verdict
  (`evidence/qnx-equivalence.txt`, §8).

## 8. Checking

| Layer | What it compares | Where |
|---|---|---|
| Parser and lowering | grammar, errors, unit and tick rules | `tests/ts/parse.test.ts`, `spec.test.ts` |
| Bounds | delay and bytes per node; peak queue ≤ capacity on 400 random formulas | `analyze.test.ts`, `online.test.ts` |
| Offline vs streaming | `evaluate.ts` vs `online.ts`, every decided instant | `online.test.ts`, `differential.test.ts` |
| Reference | both TS evaluators vs RTAMT 0.4.10 signs, every decided instant, ties skipped | `differential.test.ts` via `host/oracle/rtamt_oracle.py` |
| Generated C | compiled monitor vs `online.ts` at every tick, pending ticks included: 3 rules × 100 traces plus 304 formulas × 3 traces (1,212 traces, 772,020 ticks) | `tests/ts/codegen.test.ts`, `tests/c/replay_main.c` |
| Pump simulator | `pumpsim.c` feeding the generated `occlusion_alarm` monitor: healthy, on-time, late and missing alarm, and a stated alarm limit and hold (4,074 checks) | `tests/c/test_pumpsim.c` |
| Timelines | each approved timeline gets the expected verdict | `timeline.test.ts` |
| Mutation | single-change mutants of the formula vs the approved timelines | `mutate.ts`, `timeline.test.ts` |
| Runtime | `rs_runtime.c` with stub monitors (169 checks) | `tests/c/test_runtime.c` |
| Oracle | RTAMT clipping probes and protocol | `tests/py/test_oracle.py` |

**Differential run.** Random formulas over random traces, plus every rule in
the repository, each on seeded random traces built to hit boundaries (values
just either side of thresholds, edges at window ends). `make test` runs 100
traces per rule; `make diff-full` runs 10,000 per rule and writes
`evidence/diff-full.txt`. The oracle gets the fully parenthesized RTAMT text
from `rtamt.ts`. Any disagreement fails the build. Each case has its own seed,
so `tests/ts/diff_full.ts` runs the full check as chunks of 1,000 in separate
processes. Batches of 250 cases go to the oracle through temp files, not a
pipe. Limits: 5 min per oracle call, 20 min per chunk, 150 min for the run.
The evidence file is written one chunk at a time. (A first, pipe-fed run held
all 10,000 traces in memory, about 1 GB. It stalled for hours with the oracle
still waiting on stdin, so those limits turn any stall into a quick failure.) The full run on
2026-11-29 (limits raised to 15 min per call, 60 min per chunk and 360 min in all, because the Mac was
short of memory) agreed everywhere in 41.6 min. For `occlusion_alarm` it compared 58,527,008 instants
(1,572,992 ties skipped; 8,495 traces pass, 1,505 fail); `occlusion_stop` 6,094,240 and
`watchdog_alarm` 5,530,000 instants; 10,000 random formulas 358,657 instants.

**Mutation.** Rewrites: comparison flipped or reversed; threshold ±10%;
`not` dropped; `and`↔`or`; `implies`→`and`; `implies` sides swapped;
temporal operator swapped or dropped; `until` reduced to its right side;
window end ±1 tick, start ±1 tick, doubled, halved. A mutant is caught when
some approved timeline changes verdict. A survivor is a misreading the
examples would not reveal, so the tool asks for a timeline that tells them
apart. For `occlusion_alarm`, 19 of 20 mutants are caught. The survivor,
"the eventually window starts one tick later", is nearly equivalent because
the alarm stays on once raised; we show it in the demo as an honest result.

## 9. AI step

Design time only, on the host. Nothing the model writes reaches the target
without a person approving the timelines and the generator rebuilding the
code.

- **Prompt**: `host/rulesmith/prompts/translate.v1.md` (versioned; the
  version is part of the fixture key). It teaches the §2 language, asks for
  stated vs assumed params with notes, exactly six timelines (three pass,
  three fail, at least two at an edge) and an explicit list of assumptions.
- **Client**: `host/rulesmith/src/ai/client.ts`, `@anthropic-ai/sdk` 1.14.0,
  `client.beta.messages.stream(...).finalMessage()`. Model `claude-opus-5-5`
  (override `RULESMITH_MODEL`), `thinking: {type: 'adaptive'}`,
  `output_config: {effort: 'high', format: <json_schema RULE_SPEC_SCHEMA>}`,
  and the server-side fallback beta (`betas: ['server-side-fallback-2026-07-01']`,
  `fallbacks: 'default'`), so a refusal from the primary model is retried
  server side. A `refusal` or `max_tokens` stop reason is still reported as a
  plain error, never parsed.
- **Modes** (`RULESMITH_AI`): `fixture` (default; no network, no key),
  `live`, `record` (live, then saves the reply). Fixtures live in
  `host/rulesmith/fixtures/ai/` under
  `<promptId>.v<version>.<first 16 hex of sha256(system \0 user)>.json`. A
  missing fixture is a clear error, not a silent live call.
- **Automatic checks** (`translate.ts`) before a person sees anything: the
  reply matches the schema; the formula parses and type-checks; the monitor
  fits the memory budget; every timeline gets the verdict the model claimed.
  A failure is shown in plain English with the field it came from.
- **Day-1 kill check** (`host/eval/translation_check/run.ts`): 20 real pump
  sentences in live mode. Each draft that passes the automatic checks is
  reviewed and its edit count recorded. If fewer than 10 of 20 need at most
  one edit, the project stops. With today's fixtures, 2 of 20 pass the
  automatic checks and 18 have no saved reply; the two fixtures (s04, s09)
  are hand-made stand-ins from `make_synthetic_fixture.ts`, not model
  output, so this is a harness test, not a result.

## 10. Language choices

- **TypeScript for the host tool.** The owner's standard stack. Node 23
  runs `.ts` directly with type stripping (`erasableSyntaxOnly` in
  `tsconfig.json`), so there is no build step; `tsc --noEmit` is the type
  gate. The rule schema, parser, both evaluators, mutation and the AI client
  share one set of types.
- **Python only for the oracle.** RTAMT is the reference and is Python
  (BSD-3). It is pinned to 0.4.10 in a local `.venv` on Python 3.12 (RTAMT
  requires < 3.13) and called as a subprocess with a small JSON protocol, so
  no Python leaks into the tool.
- **C99 for the target.** QNX's native language, no runtime, and the only way
  to make "no allocation after start" and fixed state checkable by reading
  the code. The same `target/core` sources build on the Mac for tests and
  with `qcc` for QNX. Copilot made the same choice for the same reasons.
- **Not Haskell/Copilot itself.** Copilot would give bounded C, but its
  input is a Haskell eDSL; we need a generator fed from the approved rule
  file, small enough to read in one sitting.

## 11. Risks

| Risk | Effect | Mitigation |
|---|---|---|
| The model translates fewer than half the sentences with at most one edit | No product | Day-1 kill check (§9); stop if under 10 of 20 |
| Mistaken for "another infusion monitor" | Judges skip it | Title, first screen and first ten seconds show English in, monitor out (`research.md` §5) |
| Prior art (FRET → Ogma → Copilot) | Novelty questioned | Cite it first; claim only the narrow differences in `research.md` §3.4 |
| Timer jitter or lateness at 1 ms in the VM | Late verdicts | Clock-based catch-up and overrun count (§6.2); measured by `scripts/qnx/measure.sh` into `evidence/timer-jitter.txt`; "QEMU/KVM guest" stated next to every number |
| 8.0 API signature drift from the docs | The qcc compile fails | Every call is in the §6.7 table; compile a probe on day 1 (done: no drift found) |
| Generated C disagrees with RTAMT on an edge | Wrong verdicts | Two links: the TS evaluators vs RTAMT on 10,000 traces per rule (`make diff-full`), and the C vs `online.ts` at every tick (`codegen.test.ts`); `make test` fails on any disagreement in either |
| Ties at thresholds hide disagreements | False confidence | Traces avoid exact ties; skipped ties are counted and reported |
| Approved timelines do not pin the formula down | A misreading ships | Mutation check; survivors trigger a request for one more timeline |
| A window too long for the period | Memory blow-up | Bound printed before codegen; 1 MiB cap; error suggests a longer period |
| GIP sentences have no license | Cannot redistribute the corpus | Commit only short attributed quotes, or switch to a fetch script (`research.md` §4.1) |
| Overclaiming | Credibility | Never claim proof of correctness; state exactly what was checked and on how many traces |
