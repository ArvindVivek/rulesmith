# Video script

Target length 2:50, hard limit 3:00. The narration below is the full spoken
text, at about 150 words a minute. Numbers in `[brackets]` are filled from
`evidence/` before recording (task W-12 in [build-plan.md](build-plan.md));
every other number is already measured on the Mac.

The first ten seconds must show "English in, monitor out", so nobody files
this as another infusion-pump monitor ([research.md](research.md) §5).

Never claim proof or certification on screen or in narration: say what was
checked and against what (the banned-word check is in
[build-plan.md](build-plan.md) M-19).

## Shots and narration

### 0:00–0:12 The hook

**Shot.** Split screen. Left: the sentence "If the line pressure stays above
15 psi for 2 seconds, the pump shall sound the occlusion alarm within 1
second." Right: `/dev/rulesmith/occlusion_alarm` in a QNX shell, status line
reading `verdict=SAT`. Title card: "Rulesmith".

**Narration.** Rulesmith turns a timing rule written in plain English into a
small C monitor that runs on QNX and watches a device while it runs.

### 0:12–0:32 The problem

**Shot.** The sentence alone, with "stays above", "for 2 seconds" and
"within 1 second" highlighted. Then a slide: "FRET → Ogma → Copilot (NASA)",
with one line "structured English, by experts".

**Narration.** Medical device rules look like this. Each one hides timing
details: does the two seconds include both ends, is the deadline inclusive.
NASA's FRET, Ogma and Copilot already turn structured English into monitors,
for experts. Rulesmith starts from the sentence an engineer actually wrote.

### 0:32–0:55 From sentence to rule

**Shot.** Terminal: the translate step's output, the formula
`always ((historically[0s, occl_hold] (pressure > p_occl)) implies eventually[0s, alarm_deadline] alarm)`,
the three named limits marked "assumed", and the three written assumptions.

**Narration.** An AI model drafts the rule once, at design time, in a small
fixed language of signals, limits and time windows. Every limit gets a name,
and every guess is written down as an assumption. You can read all of it.

### 0:55–1:22 Six timelines

**Shot.** The six timelines from `rules/occlusion_alarm.json` drawn as
pressure and alarm traces, three marked "should pass", three "should fail".
Zoom on p2 (alarm exactly at the deadline) and f2 (1 ms late). Then the
`cli.ts check` output: six "ok" lines, "first broken at tick 3000".

**Narration.** But people judge examples better than formulas. So Rulesmith
shows six timelines: three that should pass and three that should fail, each
placed on a boundary. Here the alarm sounds exactly at the deadline, which
passes, and here one millisecond late, which fails. You approve the examples,
not the math. All six agree with the rule.

### 1:22–1:40 The generated C

**Shot.** The generated `rs_occlusion_alarm.c` scrolling, then the header
line "looks ahead 1000 ticks, monitor state 1024 bytes", and the
`_Static_assert` on the state size.

**Narration.** Then a plain generator, with no AI, writes C. One fixed block
of state, 1,024 bytes for this rule, no memory allocation, no recursion, and
a known delay: the verdict trails the input by exactly one second.

### 1:40–2:02 The checks

**Shot.** `evidence/diff-full.txt` summary: 10,000 traces per rule, instants
compared, zero disagreements. Then the mutation output: "19 of 20 small
changes to the formula are caught by the timelines", with the survivor line
highlighted.

**Narration.** Is the monitor right? We check it in two links. Our own
evaluators are compared against RTAMT, an independent reference tool, on ten
thousand random traces per rule: [instants] instants, no disagreements. Then
the generated C is compared with our streaming monitor at every tick. Then we
make twenty small changes to
the rule and check that the timelines notice. They catch nineteen. The one
they miss starts the alarm window a tick later, which barely matters because
the alarm stays on. We show it anyway.

### 2:02–2:42 Running on QNX

**Shot.** Three ssh panes into the QNX 8.0 guest. Pane A: `rulesmithd -p 30`
and `cat /dev/rulesmith/occlusion_alarm`. Pane C: `pumpsim --fault
alarm-missing`. Pane B: `rswatch` printing `SAT -> VIOL`. Then
`slog2info | grep "broken at tick"` with the full line. Overlay:
"`[overruns]` late steps in 60,000 ticks (late = missed the next 1 ms tick)",
from `evidence/timer-jitter.txt`, with "QNX 8.0 in a VMware guest" under it.

**Narration.** On QNX, the monitor is a resource manager. Each rule is a file
under slash dev slash rulesmith. A timer steps it every millisecond, at a
fixed real-time priority. Device processes write values to the file. Here
the simulated pump blocks its line and the alarm never sounds. Watchers
subscribe with ionotify and get a pulse the moment the verdict changes, and
the violation goes to the system log with the time, the window and the
recent inputs.

### 2:42–2:55 Close

**Shot.** The split screen from the opening, then the repo README "for
judges" table.

**Narration.** No AI runs on the device. The model helps write the rule; the
examples, the reference checks and a fixed-size C monitor decide what ships.
Rulesmith.

## Recording notes

- Record the QNX panes at 1920×1080 with a large terminal font (at least
  20 px), dark background, light text.
- Record the terminal shots first and the narration last, to the cut.
- If probe P6 fell back to polling, replace "get a pulse the moment the
  verdict changes" with "see the verdict change within ten milliseconds".
- The "plain English" line in the hook stays. The first live translation
  check (W-11, 2026-11-29) was STOP, 3 of 20; the second attempt
  (2026-11-30: prompt `translate.v2`, 20 new sentences fixed before the run)
  was GO, 15 of 20, and the rule set beforehand was "10 or more restores the
  claim" (`evidence/translation-check-v2.txt`). If a number goes on screen,
  show both attempts: "15 of 20 drafts usable (first attempt: 3 of 20)".
  Do not say every sentence translates.
- If probe P5 moved the period to 2 ms, change "every millisecond" to "every
  two milliseconds" and recheck the delay and state numbers with
  `cli.ts check`.
