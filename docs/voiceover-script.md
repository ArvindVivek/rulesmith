# Rulesmith voiceover script

Narration for the demo film "The margin", written in a formal, explanatory register for a single speaker.
Ten paragraphs, 440 words, planned at 2:53; the hard limit is 2:58. Shots are in `docs/video-script.md`;
the two files use the same paragraph numbers.

Six paragraphs (2 to 7) play over one continuous screen recording of Rulesmith on the QNX 8.0 guest
(`video/footage/take.mp4`). Each of them describes what that stretch of the recording shows, in the order it
happens. The other four are drawn graphics.

**Rule for numbers:** every number spoken here is on screen in the recording or in `evidence/`. The last
table says where. The QNX numbers are from QNX 8.0 in a QEMU/KVM guest under WSL2 on a Windows 11 desktop.

## Recording note

Record the whole script as one file, `video/voiceover.mp3`, and pause about 2 seconds between paragraphs. Each
paragraph under "The script" is one scene of the film, so one paragraph is read straight through without a
long pause inside it. The build finds the gaps, cuts the paragraphs, times the scenes to the voice, fits the
recording to each scene, and checks the length: see `video/README.md`, "Record and rebuild on the Mac".

## The script

### 1. The requirement (graphic)

> This sentence comes from the requirements of an open infusion pump: a downstream occlusion alarm shall be
> triggered when the pressure exceeds ten psi. It does not say how quickly the alarm must sound.

### 2. The draft (recording)

> Rulesmith sends the same sentence to a model once, at design time. The model drafts a formal rule with a
> stated limit of ten psi, and wherever the text is silent it writes an assumption down. Here it assumes that
> the alarm must follow within one second.

### 3. The approval (recording)

> The engineer does not review the formula. Rulesmith runs six example timelines instead, three that must pass
> and three that must fail, including an alarm that arrives one step late. A mutation check then alters the
> formula in small ways, and twelve of thirteen changes are caught by the timelines.

### 4. The C code (recording)

> A plain generator with no AI writes the monitor in C, with one hundred and sixteen bytes of fixed state and
> no memory allocation. The QNX compiler builds it for QNX 8.0 with every warning treated as an error.

### 5. The monitor on QNX (recording)

> On QNX, the monitor runs inside a resource manager, a server that appears as a file. It runs as an ordinary
> user at real-time priority thirty, each rule is a file, and a second shell reads the verdict from that file
> twice a second.

### 6. The violation (recording)

> A simulated pump now blocks its line and never raises the alarm. The ruler in the margin counts real time
> from the moment the fault begins. One second after the pressure crosses the limit, the verdict changes from
> satisfied to violated, the second shell shows the violation, and the watcher is notified.

### 7. The record (recording)

> The system log records the broken rule with its tick and the inputs that led to it. In the second run the
> alarm sounds in time, and the verdict stays satisfied. The process list confirms that the monitor runs at
> priority thirty as user one thousand.

### 8. What QNX supplies (graphic)

> QNX supplies these pieces: the path namespace for the file, timer pulses at priority thirty, ionotify for
> the watcher, and slogger2 for the log. Timers fire on the clock tick, so the monitor steps by the clock and
> counts every late step.

### 9. Three checks (graphic)

> Seventy thousand four hundred traces were replayed through the host and QNX builds, and no verdict differed.
> In one minute on the QNX virtual machine, sixty-four of about sixty thousand steps were late, and the same
> gaps appear on the host alone. Of twenty real sentences, three drafts were usable at first and fifteen after a
> revised prompt.

### 10. The close (graphic)

> No AI runs on the device, and a person approves every rule before it is built. Rulesmith is open source
> under the Apache license, at the address on screen.

If a read runs long, shorten paragraph 6 first ("The ruler in the margin counts real time from the moment the
fault begins." can go: the ruler is on screen), then the last sentence of paragraph 7.

## What must be on screen while a line is spoken

- Paragraph 2: the chip "QNX 8.0 in a QEMU/KVM virtual machine, not device hardware" for its first 4.5
  seconds, and beside the model call either "live model call" with its real time, or "saved model reply" when
  the take replayed the saved reply.
- Paragraph 9: the same chip beside the measured numbers; the two translation counts together (3 of 20 and
  15 of 20).
- No file names, paths, host or user names, hashes or keys anywhere in the film; device paths such as
  `/dev/rulesmith/...` are part of the product and may appear.

## Where each spoken number or claim comes from

| Paragraph | Spoken | Value | Source |
| --- | --- | --- | --- |
| 1 | the sentence and ten psi | "A downstream occlusion alarm shall be triggered if the pump senses a downstream (patient side) occlusion exceeding Pdo = 10 psi." (Open PCA Pump R7.2.0(5)) | the take (`cat requirement.txt`), `evidence/demo-drafted-rule.txt` |
| 2 | the assumed time limit | the draft's `limit ... (assumed)` line | the take (mark `assumed`) |
| 3 | six timelines, three pass and three fail, one a single step late | `rulesmith check`: six rows, three expected to pass | the take (mark `six`) |
| 3 | twelve of thirteen changes caught | `rulesmith mutate`: "12 of 13 small changes ..." | the take (mark `mutate`), `evidence/demo-drafted-rule.txt` |
| 4 | one hundred and sixteen bytes, no allocation | the generated file's header "state 116 bytes"; `grep -c malloc|calloc|free` prints 0 | the take (marks `state`, `zero`) |
| 4 | every warning an error | `qcc ... -Wall -Wextra -Werror` prints nothing | the take (mark `qcc`) |
| 5 | an ordinary user at priority thirty, a file per rule, read twice a second | `rulesmithd-demo -p 30 -u 1000:1000`; `ls -l /dev/rulesmith`; the loop in the lower pane | the take (marks `daemon`, `files`, `live`) |
| 6 | one second after the pressure crosses the limit | `SAT -> VIOL`, about one second after the fault line, timed by the ruler from the take's own clock | the take (marks `fault-start`, `viol`) |
| 7 | the log records the rule, its tick and inputs | the `slog2info` line for the broken rule | the take (mark `slog`) |
| 7 | priority thirty and user one thousand | `pidin`: `30f`, user 1000 | the take (marks `prio`, `users`), `evidence/unprivileged.txt` |
| 8 | timers fire on the clock tick; late steps counted | design finding, section 6.2; the `overruns=` counter | `docs/design.md`, `evidence/timer-jitter-quiet.txt` |
| 9 | seventy thousand four hundred traces, no verdict differed | `TOTAL: 70400 traces, 76654000 ticks, 308 generated monitors ... 0 differ` | `evidence/qnx-equivalence.txt` |
| 9 | sixty-four of about sixty thousand steps late in one minute | `ticks=60372 overruns=64` | `evidence/timer-jitter-quiet.txt` |
| 9 | the same gaps on the host alone | late steps on the WSL2 host with no guest running (41 in 300,000 ticks) | `evidence/defects/timer_gaps_root_cause.txt` |
| 9 | three drafts usable at first, fifteen after the prompt was revised | `3 of 20 usable` (translate.v1), 15 of 20 (translate.v2) | `evidence/translation-check.txt`, `evidence/translation-check-v2.txt` |

## What the narration does not say, on purpose

- It does not say the late steps are a Rulesmith or QNX defect, or that they would occur on device hardware:
  the measurement shows them on the WSL2 host with no guest, and the words "QNX virtual machine" stay next to
  the count.
- It does not say "proved", "certified" or "guaranteed": it says what was checked and against what.
- It does not name the model or its provider; the film shows the call, its time and its reply.

## Rules for changing this text

- Keep the formal, explanatory register: complete sentences, little first person, no lists read aloud, and a
  spoken link from each paragraph to the next.
- A number changes here only after the recording or the evidence file it comes from changes.
- Both translation attempts stay together: never "fifteen of twenty" without the first attempt's three.
- A paragraph over the recording says only what that stretch of the recording shows, in its order.
