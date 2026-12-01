# Voiceover script

The narration for the video, timed per scene. It is written in a formal,
explanatory register for one speaker: whole sentences, no slogans, and each
scene leading into the next. It runs to 420 words, which is about 2:54 at a
speaking pace of 145 words a minute; the hard limit is 3:00. It goes with the shots in
[video-script.md](video-script.md), which names the capture in `video/clips/`
for each scene.

Every number spoken here is in a file under `evidence/`, listed after each
scene. The QNX numbers come from QNX 8.0 in a QEMU/KVM guest under WSL2 on a
Windows 11 desktop: one guest, idle PC (the quiet-machine run of 2026-12-01).

Never say "proved", "certified" or "guaranteed". Say what was checked and
against what.

## Scene 1 — the problem (0:00–0:27)

In the requirements for an open infusion pump, one clause states that a downstream
occlusion alarm shall be triggered if the pressure exceeds ten psi. The sentence does
not say how quickly the alarm must sound, and for a sleeping patient whose line has
become kinked that omission matters. Rulesmith converts a sentence like this into a
monitor that checks the pump while it is running.

*The patient is an illustration, not a reported case. Nothing here is measured. The clause is
Open PCA Pump requirement R7.2.0(5); `evidence/demo-drafted-rule.txt` shows the same text (ten psi).*

## Scene 2 — from sentence to C (0:27–1:07)

A model drafts a formal rule from the sentence and records an assumption wherever the
text is silent; here it chose an alarm latency of one second and marked it as assumed.
Because examples are easier to judge than formulas, Rulesmith then draws six timelines
for an engineer to approve, including one in which the alarm arrives a single step late
and must fail. An ordinary generator with no AI then writes the C code, which needs 116
bytes of fixed state. This demonstration replays a saved model reply, so no model call
is made.

*Source: `evidence/demo-drafted-rule.txt` (the sentence, "alarm_latency = 1s
(assumed)", 6 of 6 timelines, state 116 bytes). The sentence is t16 in
`host/eval/translation_check/sentences.v2.json`.*

## Scene 3 — live on QNX (1:07–1:40)

The generated monitor was then run on QNX. It lives inside a resource manager, a server
process that presents itself as a file, so the current verdict can be read from a path.
A watcher is started, followed by a simulated pump that blocks its line and never raises
the alarm. About one second after the pressure crosses the limit, the verdict changes to
violated, the watcher is notified, and the system log records which rule was broken and
when.

*Source: `evidence/demo-drafted-rule.txt` (broken at tick 1974, reported at
tick 2075, 10 ms ticks; the log line).*

## Scene 4 — what is QNX-specific (1:40–2:10)

QNX supplies most of this. The file comes from the path namespace, timer pulses at a
fixed real-time priority drive the steps, the watcher is woken through ionotify, which
delivers an event to a waiting process, and the log entry is written by slogger2, the
QNX system logger. One finding changed the design: QNX timers fire on the clock tick, so
the monitor now steps by the clock and counts every late step.

*Source: `evidence/pidin.txt` (one thread, priority 30f); `docs/design.md` §6.2.*

## Scene 5 — the measured numbers (2:10–2:54)

Three checks were made. Seventy thousand four hundred traces, more than seventy-six
million ticks, were replayed through the monitor built on the host computer and through
the same code built for QNX, and the verdicts never differed. On an idle PC, a minute at
a thousand steps a second included sixty-four late steps, about one in a thousand, which
nothing on the host explains; this is a QNX virtual machine and not device hardware.
Finally, of twenty real pump sentences, fifteen drafts were usable, whereas a first
attempt produced only three, which is why a person approves the timelines and no AI runs
on the device.

*Sources: `evidence/qnx-equivalence.txt` (70,400 traces, 76,654,000 ticks,
308 monitors, 0 differ); `evidence/timer-jitter-quiet.txt` (one guest, idle PC: late steps 64 of
60,372 idle, 5 of 60,389 loaded); `evidence/translation-check-v2.txt` (15 of
20) and `evidence/translation-check.txt` (3 of 20).*

## Rules for changing this text

- Keep the formal, explanatory register: complete sentences, no first person,
  no lists read aloud, no three-part slogans, and a spoken link from each
  scene to the next.
- A number changes here only after the file it comes from changes.
- Both translation attempts stay together: never "fifteen of twenty" without
  the first attempt's three.
- The words "a QNX virtual machine" stay next to the late-step counts.
- The demo in scenes 2 and 3 replays a saved model reply, and the capture
  says so on screen ("no model is called"). Do not call it a live
  translation.
- The opening is a picture, not a report. Do not turn it into a claim about
  a real patient or incident.
