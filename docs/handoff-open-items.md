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
| 2. Clip 03 overrun count | Re-recorded in the quiet run; last status line `overruns=28` after 60 s | `video/clips/03-*`, video-script "Notes for the edit" |
| 3. How the demo sentences were chosen; a second demo | t16 and t15: the two drafts the pump simulator can drive (one real-valued measurement and one alarm flag, same rule shape); the other 13 need signals it does not have | README, form, build-plan "Disclosed facts", `video/clips/05-*`, `evidence/demo-drafted-rule.txt` |
| 4. The "host deschedules an idle vCPU" guess | Not supported; replaced everywhere by the measured statement (spinner test: p99 lower in 8 of 10 rounds, gaps over 2 ms remain, cause is the host: same gaps with no guest, `evidence/defects/timer_gaps_root_cause.txt`, `cpu-pm` cannot run under nested KVM) | build-plan Status, README, form, `evidence/day1-probes.txt` |
| 5. Voiceover at 390 to 420 words | 418 words; scene 5 now says fewer than one step in a hundred ran late in any of three runs | `docs/voiceover-script.md`, `docs/video-script.md` |
| 6. Docs list nothing open except the quiet rerun | Done; "Known gaps" became "Disclosed facts" | `docs/build-plan.md` |

Timer figures are the quiet-machine run of 2026-12-01 (`evidence/timer-jitter-quiet.txt`:
64 late steps of 60,372 idle, 5 of 60,389 loaded; `p5_timer` idle 19 gaps over 2 ms,
worst 7.4 ms), with the three development runs kept beside them for comparison. The
host log found no host-side cause it can see (steal 0, same host load in late and other
seconds); the root cause is shown in `evidence/defects/timer_gaps_root_cause.txt`: the
same gaps (26 over 2 ms in 300,000 ticks, worst 6.6 ms) occur on the WSL2 host with no
guest running, so they are not QNX or rulesmith.

## The host log

`scripts/qnx/measure.sh` starts `scripts/qnx/hostwatch.sh` beside the guest
run. Once a second it records the WSL2 CPUs' steal and irq ticks, busy share
and load average, the CPU of this guest's QEMU and its two busiest threads,
and the CPU of every other QEMU, into `evidence/timer-jitter-<label>-host.csv`.
`scripts/qnx/attribute.sh` prints each second that held a gap over 2 ms (or a
late step) next to the host sample for that second; the time alignment is a
few tenths of a second. The late steps are read from the status line once a
second by a loop at priority 20 on the guest.

## The quiet run (done 2026-12-01)

Done with only this guest up (`measure.sh quiet`, `record.sh 03`); the numbers are
in the README, form, voiceover, video script and `media/overruns.csv`.

M-20 (build the video) and M-21 (submit) are later tasks of the plan, in
`docs/build-plan.md`.
