# Handoff: the six closing items, final state (2026-12-01)

All six items are done: code, evidence, clips and documents. What is left
for this phase is one measurement that cannot be made on this PC while other
guests are running.

## Where things are

- Work in the WSL clone `/home/arvind/qnx/rulesmith` (Ubuntu, user
  `arvind`). Run commands as `wsl -d Ubuntu -u root -- su - arvind -c "bash
  /path/script.sh"`. Files written from Windows through `\\wsl.localhost\...`
  end up owned by root: afterwards run `wsl -d Ubuntu -u root -- chown -R
  arvind:arvind /home/arvind/qnx/rulesmith` and `chmod +x scripts/qnx/*.sh`.
- Second clone on Windows: `C:\Users\arvin\Documents\Hackathons\QNX Global
  Hackathon 2026\rulesmith`. `git pull --ff-only` it after every push.
- Guest: `~/bin/qnx-guest.sh start rulesmith 2304`, `qnx-guest.sh stop
  rulesmith`. State at handoff: stopped.
- Before any QNX script: `source ~/qnx800/qnxsdp-env.sh` and `export
  PATH=$HOME/bin:$PATH`.
- Rules that still hold: every commit message ends with `Co-Authored-By:
  Claude Opus 5.5 <noreply@anthropic.com>`; no PR, no change of repo
  visibility, no model calls (demos replay saved replies); never commit SDK
  files, images or keys; report only what was run.

## What each item came to

| Item | Result | Where it is written |
|---|---|---|
| 1. `rulesmithd` not as root | `-u <uid>[:<gid>]`; keeps `PROCMGR_AID_PATHSPACE`, and `PROCMGR_AID_PRIORITY` only above priority 63; measured | `evidence/unprivileged.txt`, design.md §6.1 and §6.7, `target/qnx/README.md`, runbook section 5, README, form |
| 2. Clip 03 overrun count | Re-recorded; last status line `overruns=35` after 60 s | `video/clips/03-*`, video-script "Notes for the edit" |
| 3. How the demo sentences were chosen; a second demo | t16 and t15: the two drafts the pump simulator can drive (one real-valued measurement and one alarm flag, same rule shape); the other 13 need signals it does not have | README, form, build-plan "Disclosed facts", `video/clips/05-*`, `evidence/demo-drafted-rule.txt` |
| 4. The "host deschedules an idle vCPU" guess | Not supported; replaced everywhere by the measured statement (spinner test: p99 lower in 8 of 10 rounds, gaps over 2 ms remain, cause on the host not identified, `cpu-pm` cannot run under nested KVM) | build-plan Status, README, form, `evidence/day1-probes.txt` |
| 5. Voiceover at 390 to 420 words | 418 words; scene 5 now says fewer than one step in a hundred ran late in any of three runs | `docs/voiceover-script.md`, `docs/video-script.md` |
| 6. Docs list nothing open except the quiet rerun | Done; "Known gaps" became "Disclosed facts" | `docs/build-plan.md` |

Timer figures are presented as the three development runs side by side
(`evidence/timer-jitter-run1.txt`, `timer-jitter-run2.txt`,
`timer-jitter.txt`; 1 to 448 late steps per about 60,000, under 1%) and are
marked as to be replaced by the quiet-machine run. A fourth run,
`evidence/timer-jitter-hostlog.txt`, tests the host-side log.

## The host log

`scripts/qnx/measure.sh` starts `scripts/qnx/hostwatch.sh` beside the guest
run. Once a second it records the WSL2 CPUs' steal and irq ticks, busy share
and load average, the CPU of this guest's QEMU and its two busiest threads,
and the CPU of every other QEMU, into `evidence/timer-jitter-<label>-host.csv`.
`scripts/qnx/attribute.sh` prints each second that held a gap over 2 ms (or a
late step) next to the host sample for that second; the time alignment is a
few tenths of a second. The late steps are read from the status line once a
second by a loop at priority 20 on the guest.

## The one open item

Repeat the timer measurement on a quiet PC and record clip 03 again (the
coordinator does this; the other guests must be stopped first):

```
qnx-guest.sh status                 # stop every guest except rulesmith
qnx-guest.sh start rulesmith 2304
cd ~/qnx/rulesmith && source ~/qnx800/qnxsdp-env.sh && export PATH=$HOME/bin:$PATH
scripts/qnx/deploy.sh && scripts/qnx/measure.sh quiet && scripts/qnx/record.sh 03
```

Then replace the development figures with the quiet ones in the README, the
form, `docs/voiceover-script.md` (scene 5; keep it within 390 to 420 words),
`docs/video-script.md` (scene 5) and `media/overruns.csv`, and read the
`-host.csv` log to say what the host was doing during any late step.

Word count of the voiceover: `python3 -c "import re,sys;s=open('docs/voiceover-script.md').read();print(sum(len(b.split()) for b in re.findall(r'(?ms)^## Scene \d [^\n]*\n\n(.*?)\n\n\*', s)))"`.

M-20 (build the video) and M-21 (submit) are later tasks of the plan, in
`docs/build-plan.md`.
