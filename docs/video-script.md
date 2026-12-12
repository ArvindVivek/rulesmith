# Rulesmith demo film: shots

"The margin": a directed product demo, about 2:54 (limit 2:58, hard limit 3:00), 1920x1080 at 30 fps. The
narration is `docs/voiceover-script.md`; this file is the picture. Both use the same ten paragraph numbers.
The film is built by `video/` (Remotion); nothing is edited by hand.

## Where the pictures come from

- **The take:** `video/footage/take.mp4`, one continuous screen recording (210.1 s, 2880x1620) of Rulesmith
  from the requirement sentence to a monitor running on the QNX 8.0 guest (QEMU/KVM), made on 2026-12-11 by
  `video/take/demo.sh`. Three terminal panes: the build host (`$`, where the rule is drafted, checked and
  compiled), a guest shell (`qnx#`) and a second guest shell that reads the verdict. Six of the ten paragraphs
  play over it. Step 2 is a live model call. How it was recorded, and how to record it again, is in
  `video/take/README.md`.
- **The marks:** `video/footage/take.events.json` names the moments of the take (`ai-start`, `assumed`,
  `mutate`, `state`, `fault-start`, `viol`, ...), with the box of the line on screen and, where the line
  carries a value (`= 1s`, `12 of 13`, `116 bytes`, `tick=4856`), that value. Every camera step, margin note
  and the ruler are placed by mark, never by hand-typed times, and the numbers in the margin notes are the
  marks' values.
- **The edit:** `video/footage/EDL.json` says which stretch of the take each paragraph shows; the build fits
  it to the voice (`npm run take` prints the fit).
- **Graphics:** paragraphs 1, 8, 9 and 10, drawn from `video/src/data.ts`, where every evidence number names
  its file.
- **The signature:** the margin. The terminal sits on paper at the left; notes in the right-hand margin are
  joined to their line by a thin rule, and nothing is drawn over the terminal text. In paragraph 6 a ruler
  in the margin counts real seconds from the start of the fault to `SAT -> VIOL`.
- **Framing:** each shot frames one pane at 1.8x; the host pane is shown whole from column 0, the device pane is
  centred on the stage, and the rest of the take is masked, so no part of a neighbouring pane is cut through on screen.

Times below are with the placeholder voice (`npm run voice -- --say`); the recorded voice moves them, and
every picture cue follows its words.

## Paragraphs

| # | Time | Source | Picture |
| --- | --- | --- | --- |
| 1 The requirement | 0:00 | graphic | The requirement (Open PCA Pump R7.2.0(5), number in small caps) types in on a paper card from frame 0, under the header (the product name and the QNX badge), which leaves when the card steps into the stage. At "ten psi" the limit `Pdo = 10 psi` turns teal; at "does not say how quickly" an orange dashed gap opens, "how quickly?". |
| 2 The draft | 0:13 | take 1.1-43.7 s (live call as a wait at 5.0x, the rest 1.0x) | The same sentence in the host pane, then the draft command typed. Chip: the virtual-machine line (4.5 s, before the call). "live model call" with a timer that counts the call's real time to 23.6 s while the take runs sped up under a speed badge. Step to the assumed limit, note "assumed: 1s" in orange; step to the formula, note "the rule, drafted once". |
| 3 The approval | 0:30 | take 43.7-62.5 s (0.93x) | Step to the six check rows; in the margin six small stepped timelines draw level with their rows, three teal (must pass) and three red (must fail). Note "one step late: fails" on the late-alarm row. Step to the mutation line, note "12 of 13 changes caught". |
| 4 The C code | 0:50 | take 62.5-101.4 s (waits 8.5x, actions 1.0x) | Step to the header line of the generated C, note "116 bytes, fixed"; step to the allocation count `0`, note "no allocation". The qcc line, sped under a speed badge with the camera on its first words; note "built for QNX 8.0". |
| 5 The monitor | 1:05 | take 101.9-131.7 s (waits 4.0x, actions 1.0x) | Camera steps to the guest pane; the waits run under a speed badge. `./rulesmithd-demo -p 30 -u 1000:1000 &`. On the `/dev/rulesmith` listing, note "each rule is a file"; `verdict=SAT` outlined. The verdict pane starts its loop, note "the verdict, live". |
| 6 The violation | 1:22 | take 141.1-162.1 s (1.0x to 3 s after the flip, then a wait at 1.3x) | Both guest panes. The watcher and the pump start (`--fault alarm-missing`). At the fault the ruler starts in the margin, "since the fault", in real time; `SAT -> VIOL tick=4856` arrives 1.07 s later; a 0.33 s hold, a red sweep on the line, and the verdict pane turns to `verdict=VIOL`. When the ruler and the sweep leave, note "the alarm never sounded" on the violation line (its rule drops when the pump's next lines scroll the pane); the tail after the fault runs at 1.3x under a speed badge. |
| 7 The record | 1:42 | take 164.1-206.9 s (waits 5.5x, actions 1.0x) | Step to the slogger2 line, note "logged with its inputs". The second pump run, sped under a speed badge, ends with the verdict still `SAT`: note "alarm on time: no violation". `pidin` shows `rulesmithd-demo 30f 1000 1000`: note "priority 30, user 1000". |
| 8 What QNX supplies | 1:58 | graphic | A row of pieces appears as each is named: the path namespace, the timer pulse at priority 30, the monitor step, the ionotify watcher, the slogger2 log. Under it ten clock steps, one drawn late and counted. |
| 9 Three checks | 2:16 | graphic | Three page turns: 70,400 traces, 76,654,000 ticks, 0 verdicts differ between the host and QNX builds; 64 late steps of 60,372 in one minute, with the same gaps on the host alone, beside the virtual-machine line; usable drafts from 20 real sentences, 3 with the first prompt and 15 with the revised one, always shown together. |
| 10 Close | 2:40-2:54 | graphic | The sentence returns with its teal limit and orange gap above one stepped timeline whose late alarm is red; page turn to the end card: rulesmith, the tagline, the repo, Apache-2.0, Robotics & Medical, QNX Global Hackathon 2026, the QNX logo. |

Take share: paragraphs 2 to 7 are 105.3 s of 174.0 s, 60.5 % (doc 15: 60 to 71 %).

## Rules the build keeps

- **Real time where it matters.** Paragraph 6 plays the fault at exactly 1.0x from the pump command to 3 s
  after `SAT -> VIOL`, and the ruler shows real seconds; the one hold is a 0.33 s frozen frame on the
  violation line. The live model call in paragraph 2 plays sped up, but its timer counts the call's real
  duration from the marks. Every stretch faster than 1.05x carries a speed badge with its rate.
- **Numbers.** Over the take, numbers are the text on screen, read from the marks (`1s`, `12 of 13`,
  `116 bytes`, `tick=4856`); the build stops if a mark lacks its value. Evidence numbers (70,400 traces,
  76,654,000 ticks, 64 of 60,372, 3 and 15 of 20) appear only in the graphic paragraphs, each with its file in
  `video/src/data.ts`.
- **Disclosure.** "QNX 8.0 in a QEMU/KVM virtual machine, not device hardware" for 4.5 s at the start of
  paragraph 2, and in paragraph 9 from the late-step numbers to the end of the paragraph; "live model call" on the call. The pump is a
  simulator and the narration says so.
- **Branding.** The QNX logo only; no other marks. No file paths, host names, hashes or keys on screen; the
  prompts are `$` and `qnx#`.
- **Readability.** Zooms are at least 1.5x, so a terminal row is at least 40 px tall; margin notes are five
  words or fewer, held at least 1.8 s, at most two at once, and never cover the terminal.

## Narration and picture

Paragraph 6 is real time, so the flip comes early in the paragraph: `SAT -> VIOL` appears about 13 s into
it, and the narration reaches "One second after the pressure crosses the limit" near the end. The ruler and
the red line stay on screen after the flip, and the note "the alarm never sounded" stays for 3.5 s, so the
narration describes each event while it, or its result, is on screen. Slowing that stretch would break the
real-time rule.

The draft in the take is a live call, so its words are the model's own on that day. The narration names
what this draft said (one second assumed, 12 of 13 changes caught, 116 bytes); the margin notes read those
values from the take's marks, and `video/src/data.ts` stops the build if a mark differs from the spoken
value, so a new take with a different draft cannot go out with narration that no longer matches it.

## What changed from the earlier script

The earlier video replayed five terminal recordings (`video/clips/`) as text with a saved model reply. They
remain in the repo as evidence (`docs/build-plan.md` and `README.md` cite them) but no longer feed the film.
The film now shows one continuous take of the product, with a live model call, so every stretch is in
increasing take order and nothing is spliced. The second requirement (the overheating alarm) and the
late-step bar chart are no longer in the film; both remain in `evidence/` and the README.
