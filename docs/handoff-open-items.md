# Handoff: the six closing items (2026-11-30, late session)

This file is enough to continue. Read it top to bottom, then do "Next step"
of each item that is not done. The code, evidence and clips for all six
items are committed and pushed. **What is left is almost only documentation:
the docs still describe the state before these six items.**

## Where things are

- Work in the WSL clone `/home/arvind/qnx/rulesmith` (Ubuntu, user `arvind`).
  Run commands as `wsl -d Ubuntu -u root -- su - arvind -c "bash /path/script.sh"`.
  Files written from Windows through `\\wsl.localhost\...` end up owned by
  root: afterwards run `wsl -d Ubuntu -u root -- chown -R arvind:arvind /home/arvind/qnx/rulesmith`
  and `chmod +x scripts/qnx/*.sh`.
- Second clone on Windows: `C:\Users\arvin\Documents\Hackathons\QNX Global Hackathon 2026\rulesmith`.
  `git pull --ff-only` it after every push.
- Guest: `~/bin/qnx-guest.sh start rulesmith 2304` (the port is required),
  `qnx-guest.sh stop rulesmith`. **State at handoff: stopped.** `/data/rs` on
  the guest still holds the last deployed programs; `scripts/qnx/deploy.sh`
  replaces them.
- Before any QNX script: `source ~/qnx800/qnxsdp-env.sh`, and `export
  PATH=$HOME/bin:$PATH` so `qnx-guest.sh` is found.
- Rules that still hold: every commit message ends with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; no PR, no change
  of repo visibility, no model/API calls (demos replay saved replies), never
  commit SDK files, images or keys; report only what was run.
- Host gate: `make test PYTHON_BOOT="$(~/.local/bin/uv python find 3.12)"`
  (last full run at dc2fcab: TS 83/83, Py 10/10, C 169/169 and 4064/4064;
  `make test-c` rerun after the later C changes: 169/169, 4064/4064).

## Item 1 — `rulesmithd` must not run as root

**Status: code and evidence done; design.md and the other docs not updated.**

- Commit b13d404: `rulesmithd -u <uid>[:<gid>]` (`target/qnx/rs_resmgr.c`,
  function `drop_root`). Started by root, it calls `procmgr_ability(0,
  PROCMGR_ADN_NONROOT | PROCMGR_AOP_ALLOW | PROCMGR_AOP_LOCK |
  PROCMGR_AOP_INHERIT_NO | PROCMGR_AID_PATHSPACE, ..., PROCMGR_AID_EOL)`,
  then `setgroups(0, NULL)`, `setgid`, `setuid`, and checks it cannot get
  root back. This happens before anything is created, so the channel, the
  paths, the timers and the priority are all obtained as that user.
- The ability set, measured (`evidence/unprivileged.txt`, written by
  `scripts/qnx/unprivileged.sh`):
  - `PROCMGR_AID_PATHSPACE`: needed for `resmgr_attach`. Control: the same
    user started with `on -u 1000:1000 ./rulesmithd` gets "resmgr_attach
    ...: Operation not permitted".
  - `PROCMGR_AID_PRIORITY`: kept only when `-p` is above 63. Measured:
    priority 63 works without it, 64 is refused without it ("Operation not
    permitted") and works with it. The default 30 does not need it.
  - Nothing else. `public_channel` is allowed for non-root by default;
    timers, pulses to its own channel and slogger2 needed no ability.
  - `pidin -p rulesmithd users` shows uid, euid and suid 1000;
    `pidin -p rulesmithd abilities` shows `pathspace RNL-`, `priority R---`.
- The device files are then owned by `qnxuser` (mode 0660), so clients must
  be root or uid/gid 1000. The demo clients run as root.
- All scripts (`collect.sh`, `measure.sh`, `demo.sh`) now start it with
  `-u 1000:1000`; the committed evidence and clips are from unprivileged
  runs. C tests on the guest after the change: see `evidence/qnx-tests.txt`
  (169/169, 4064/4064).

**Next step.** Docs only:
1. `docs/design.md` §6.1: replace "The demo runs as root in the VM; a
   secured system would use `secpol_resmgr_attach()` instead." with the
   ability set above. In the §6.7 table, the `procmgr_ability` row says "not
   called yet ... future work": rewrite it as called, with the flags above.
2. `target/qnx/README.md`: usage is now `rulesmithd [-p <prio>] [-u <uid>[:<gid>]]`.
3. `docs/windows-runbook.md` step "Session A": `./rulesmithd -p 30 -u 1000:1000 &`
   and "(started as root, runs as uid 1000)".
4. `docs/build-plan.md` "Known gaps": delete the line "`rulesmithd` runs as
   root; dropping root ... is not done". README and submission form: add one
   row/sentence "runs as an ordinary user with one kept ability
   (`evidence/unprivileged.txt`)".

## Item 2 — clip 03 showed `overruns=62`

**Status: re-recorded and committed; two doc lines still mention 62.**

- The committed `video/clips/03-qnx-pump-rule.{cast,txt}` is a new take
  (unprivileged `rulesmithd`, with a `pidin ... users` line). Its last status
  line reads `overruns=35` at tick about 60,000 (0.06%), which is in line
  with the measured runs in item 4. An earlier take the same hour showed 699
  while the host load average was 7.7; it was discarded, not shipped.
- All five clips were re-recorded this session (01, 04, 05 once; 02 and 03
  twice). Record again with `scripts/qnx/record.sh 03` (any list of scene
  numbers; needs `TERM=xterm-256color` when there is no terminal).

**Next step.**
1. `docs/video-script.md`, "Notes for the edit": the bullet about
   "`overruns=62`" must now say the clip shows `overruns=35` after 60 s on a
   shared PC. `docs/build-plan.md` has no mention; check with
   `grep -rn "overruns=62" docs README.md`.
2. `docs/windows-runbook.md` §7 (quiet run): add one line, "after the quiet
   measurement also run `scripts/qnx/record.sh 03` so the clip's overrun
   count comes from the quiet machine".

## Item 3 — how the demo sentence was chosen; a second demo

**Status: second demo built, run, recorded and committed; docs not updated.**

- Second end-to-end demo: sentence t15, Open PCA R6.4.0(8), "If the pump
  gets overheated to more than Tpoh = 55 C, the pump shall issue an pump
  overheated alarm." Saved reply
  `evidence/translation-check-v2-replies/translate.v2.97b5fdc1b1dea01f.json`
  (usable with 0 edits). Rule `pump_overheat_alarm`: 10 ms period, looks
  ahead 100 ticks, 116 bytes, 6 of 6 timelines.
- Commits: 84abd16 (`pumpsim --scale <k> --offset <c>`: the first signal is
  sent as c + k × pressure, so the same ramp can be a temperature), 647d7c2
  (`make qnx-demo` now drafts both rules and links both into
  `rulesmithd-demo`; `scripts/qnx/demo.sh 05`; `record.sh` records 05).
- Result on the guest (`video/clips/05-second-requirement.txt`): the pump
  heats from about 38 C to 62 C with `--fault alarm-late`; `rswatch` prints
  `SAT -> VIOL` and then `VIOL -> SAT` when the late alarm sounds; the
  slogger2 line names `pump_overheat_alarm`.
- How the two sentences were chosen (this is the fact to disclose): of the
  15 usable drafts, these are the two whose signals are one real-valued
  measurement and one alarm flag, which is what the pump simulator can
  drive. Both drafts have the same shape (threshold, then alarm within an
  assumed 1 s). The other 13 need signals the simulator does not have
  (key presses, battery, reservoir, bolus state). They were not picked at
  random.
- Not done on purpose: `pump_overheat_alarm` was not added to
  `make qnx-equiv`, so the totals stay 70,400 traces / 308 monitors.

**Next step.** Docs only:
1. README (after the QNX table) and `docs/submission-form.md` ("What it
   does" item 5 or Accomplishments): state the paragraph "How the two
   sentences were chosen" above in plain words, and add the second demo.
2. `evidence/demo-drafted-rule.txt` is a copy of clip transcripts 01 and 02
   from an older take. Regenerate it from the committed transcripts 01, 02
   and 05 (the recipe is the `{ ...; cat video/clips/01-...txt; ... }` block:
   three header lines, then the files separated by a line of `=`), and check
   the tick numbers quoted in `docs/voiceover-script.md` scene 3 source note
   ("broken at tick 1964, reported at tick 2065") against the new 02
   transcript; correct the note.
3. `docs/video-script.md`: add clip `05-second-requirement` to the clip
   table; `docs/build-plan.md` Known gaps: reword the "demo rule ... one
   saved model reply" bullet to the two-sentence fact; runbook §8 says "four
   scenes": now five; §9 `make qnx-demo` drafts two rules.

## Item 4 — the "host deschedules an idle virtual CPU" guess

**Status: tested; evidence committed; the guess is NOT supported and the
docs still contain it.**

- Method (311b7b0): `probes/p9_spin.c` (one busy loop pinned to one CPU at
  priority 1) and `scripts/qnx/idle-test.sh [label] [rounds] [ticks]`:
  alternate `./p5_timer -n 20000 -p 30` on the idle guest and with one
  spinner per virtual CPU, so the virtual CPUs never halt.
- Result, two runs of 5 rounds (`evidence/timer-idle-test.txt`,
  `evidence/timer-idle-test-run2.txt`), 200,000 gaps per case:
  - Typical jitter is a little lower when the CPUs never halt: p99 was
    lower with spinners in 8 of 10 rounds (1056–1093 µs against 1099–1283).
  - Gaps over 2 ms are NOT explained by halting: they happened with
    spinners too (totals 289 and 184 with spinners, 74 and 138 idle), and
    the two worst rounds of all were spinner rounds (275 and 172 gaps over
    2 ms), with the idle rounds next to them also bad (36 and 64). The long
    gaps come in bursts that hit both cases.
  - Not measured: what the host was doing during a burst. Other guests were
    using about five host CPUs; that they cause the bursts is likely but was
    not logged.
- Dead end: QEMU `-overcommit cpu-pm=on` cannot be used under WSL2's nested
  KVM: "KVM: entry failed, hardware error 0x0", the guest never starts
  (`evidence/timer-idle-test-cpu-pm.txt`). Pinning QEMU to host CPUs 20–23
  with `taskset` made no visible difference in a short try (not kept).
- Three development timer runs are now kept side by side
  (`scripts/qnx/measure.sh`): `evidence/timer-jitter-run1.txt` (root, 20
  late steps in 60,006 idle, 1 in 60,648 loaded), `-run2.txt` (host load
  average 7.7: 85 idle, 448 loaded), and `timer-jitter.txt` (latest: 15 in
  60,006 idle, 5 in 60,609 loaded; p5_timer idle mean 1000.4 µs, p99 1088,
  max 3023, 8 over 2 ms; loaded mean 1000.3, p99 1029, max 2940, 5 over
  2 ms). `media/timer-gaps.csv`, `-run1.csv`, `-run2.csv` match them.

**Next step.** Replace the guess with the measured statement (first two
bullets of "Result") in: `evidence/day1-probes.txt` (P5, "Inferred, not
shown: ..."), `docs/build-plan.md` (Status, "Inferred, not shown: the idle
guest does worse ..."), and anywhere `grep -rn -i "deschedul\|idle virtual\|takes the virtual CPU" README.md docs evidence/day1-probes.txt scripts`
finds it. Then update every quoted timer number (README QNX table,
`docs/submission-form.md`, `docs/build-plan.md` Status, `media/overruns.csv`,
`docs/video-script.md` scene 5, `docs/voiceover-script.md` scene 5 and its
source note): they still say "20 idle, 1 loaded". Say the range over the
three development runs (1 to 448 late steps per 60,000, that is under 1%
in the worst run) and name the three files.

## Item 5 — voiceover at 390–420 words

**Status: done, commit 55c8868 — except one sentence that item 4 makes stale.**

- `docs/voiceover-script.md` is 418 words (counted over the five scene
  paragraphs only), first person, conversational, complete sentences, both
  translation attempts spoken; scene times in `docs/video-script.md` match
  (0:00–0:24, 0:24–1:06, 1:06–1:36, 1:36–2:01, 2:01–2:47).
- Count words with: `python3 -c "import re,sys;s=open('docs/voiceover-script.md').read();print(sum(len(b.split()) for b in re.findall(r'(?ms)^## Scene \d [^\n]*\n\n(.*?)\n\n\*', s)))"`

**Next step.** Scene 5 says "twenty steps ran a tick late on an idle guest
and one under load". Replace with a sentence true of all three runs, for
example: "Over a minute at a thousand steps a second, fewer than one step
in a hundred ran a tick late even in the worst run, and that is QNX in a
virtual machine on a crowded desktop, not device hardware." Recount (stay
within 390–420), fix the "It runs to N words" line and the scene 5 source
note, and keep the on-screen text in `docs/video-script.md` scene 5 the
same as what is spoken.

## Item 6 — docs list nothing open except the quiet rerun; push; pull; stop

**Status: push, pull and guest stop done for everything above. The doc sweep
is not done** (it is the sum of the "Next step" lists above).

**Next step.**
1. Do the doc edits of items 1 to 5.
2. `docs/build-plan.md`: in "Status", add the six items as done; rename
   "Known gaps" to disclosed facts (virtual machine, test not proof, how the
   demo sentences were chosen, expected verdicts written by the same
   author) and make "Still to do" list exactly one open item from this
   phase, the quiet-machine rerun: `scripts/qnx/deploy.sh &&
   scripts/qnx/measure.sh quiet && scripts/qnx/record.sh 03`, done by the
   coordinator. M-20 (build the video) and M-21 (submit) are later tasks of
   the plan, not open items of this phase; keep them in the task table.
3. Checks before the last commit: `grep -rn -i "vmware" README.md docs/submission-form.md docs/voiceover-script.md`
   prints nothing; `grep -rn "as root\|runs as root" docs README.md target/qnx/README.md`
   shows only true statements; every number in the voiceover and the form is
   in a file under `evidence/`.
4. `git pull --rebase && git push origin main`; `git pull --ff-only` in the
   Windows clone; `qnx-guest.sh stop rulesmith`.
