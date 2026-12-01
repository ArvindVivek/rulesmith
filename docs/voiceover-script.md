# Voiceover script

The narration for the video, timed per scene. It is written to be spoken by
one person, the way you would explain the project to a friend who builds
software: whole sentences, no slogans, and each scene handing over to the
next. It runs to about 448 words, which is about 2:53 at an easy
speaking pace (155 words a minute); the
hard limit is 3:00. It goes with the shots in
[video-script.md](video-script.md), which names the capture in `video/clips/`
for each scene.

Every number spoken here is in a file under `evidence/`, listed after each
scene. The QNX numbers come from QNX 8.0 in a QEMU/KVM guest under WSL2 on a
Windows 11 desktop, with other guests running: they are development numbers.
If the quiet-machine run ([windows-runbook.md](windows-runbook.md), "A quiet
machine") is done before recording, replace the two late-step counts in
scene 5 with the ones in `evidence/timer-jitter-quiet.txt` and change nothing
else.

Never say "proved", "certified" or "guaranteed". Say what was checked and
against what.

## Scene 1 — the problem (0:00–0:23)

Picture someone asleep in a hospital bed with an infusion pump beside them,
and the line to their arm gets kinked. What protects them
is an alarm, and whether it sounds in time comes down to one sentence in a
requirements document. I built Rulesmith to turn a sentence like that into
something that watches the pump while it runs.

*The patient is an illustration, not a reported case. Nothing here is measured.*

## Scene 2 — from sentence to C (0:23–1:05)

Here is a real one, from the Open PCA Pump requirements, which says an
occlusion alarm shall be triggered when the downstream pressure goes above
ten psi. It never says how quickly, so when the model drafts the rule it
picks one second and writes that down as an assumption. Since most of us
judge examples better than formulas, Rulesmith then draws six short timelines
for you to approve, where an alarm exactly on the deadline passes and one a
single step late fails. After that an ordinary generator with no AI in it
writes the C, which for this rule needs a hundred and sixteen bytes of fixed
state.

*Source: `evidence/demo-drafted-rule.txt` (the sentence, "alarm_latency = 1s
(assumed)", 6 of 6 timelines, state 116 bytes). The sentence is t16 in
`host/eval/translation_check/sentences.v2.json`.*

## Scene 3 — live on QNX (1:05–1:39)

So let me show you that monitor on QNX. It lives inside a resource manager,
which means the rule shows up as a file under slash dev slash rulesmith, and
reading the file tells you the current verdict. I'm starting a watcher, and
then a simulated pump that blocks its line and never raises the alarm. One
second after the pressure crosses the limit the verdict changes to violated,
the watcher hears about it right away, and the system log records which rule
broke and at which tick.

*Source: `evidence/demo-drafted-rule.txt` (broken at tick 1964, reported at
tick 2065, 10 ms ticks; the log line).*

## Scene 4 — what is QNX-specific (1:39–2:03)

Nearly all of that is QNX doing the work. The file comes from the path
namespace, the steps come from timer pulses at a fixed
real-time priority, the watcher uses ionotify, and the log is slogger2. The
guest taught me that QNX timers fire on the system clock tick, so the
monitor now steps by the clock and counts every late step.

*Source: `evidence/pidin.txt` (one thread, priority 30f); `docs/design.md` §6.2.*

## Scene 5 — the measured numbers (2:03–2:53)

That leaves the question of how much I actually checked. I replayed seventy
thousand four hundred traces through the monitor built on my machine and the
same code built for QNX and run on the guest, more than seventy-six million
ticks in all, and the verdicts never differed. Over a
minute at a thousand steps a second, twenty steps ran a tick late on an idle
guest and one did under load, and that is QNX in a virtual machine on a busy
desktop, not real device hardware. The plain English step has limits too,
because on twenty real pump sentences fifteen drafts were usable and my first
attempt only managed three. That is why a person approves the timelines, and
why no AI runs on the device.

*Sources: `evidence/qnx-equivalence.txt` (70,400 traces, 76,654,000 ticks,
308 monitors, 0 differ); `evidence/timer-jitter.txt` (overruns 20 in 60,006
ticks idle, 1 in 60,648 loaded); `evidence/translation-check-v2.txt` (15 of
20) and `evidence/translation-check.txt` (3 of 20).*

## Rules for changing this text

- Keep it sounding like a person talking: complete sentences, no lists read
  aloud, no three-part slogans, and a spoken link from each scene to the
  next.
- A number changes here only after the file it comes from changes.
- Both translation attempts stay together: never "fifteen of twenty" without
  the first attempt's three.
- "QNX in a virtual machine" stays next to the late-step counts.
- The demo in scenes 2 and 3 replays a saved model reply, and the capture
  says so on screen ("no model is called"). Do not call it a live
  translation.
- The opening is a picture, not a report. Do not turn it into a claim about
  a real patient or incident.
