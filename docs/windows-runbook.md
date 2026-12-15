# Windows runbook

Exact steps for the Windows 11 build machine and the QNX 8.0 guest, as they
were actually run on 2026-11-30. Everything happens inside **WSL2 (Ubuntu)**:
the host tests, the cross-build with the Linux-host QNX SDP, and the guest
itself, which is **QEMU with KVM inside WSL2**. Because Windows runs WSL2 on
Hyper-V, KVM is nested under Hyper-V. Say so next to every measured number.

The first plan was a VMware guest built from Git Bash. VMware Workstation
could not boot QNX on this PC with Hyper-V on, and it was removed; nothing
in this repo uses it.

Task IDs (W-n) refer to [build-plan.md](build-plan.md). The probes (P-n) are
in [day1-probes.md](day1-probes.md).

Ground rules:

- Never copy QNX SDP files, images, license files or keys into the repo. The
  SDP lives in `~/qnx800`, the guest image in `~/qnx-vm/rulesmith`, both
  outside the clone.
- Work in a clone under the WSL home folder (`~/qnx/rulesmith`), not under
  `/mnt/c`: builds there are slow and file modes get lost.
- No step below calls the AI model. The translation check (step 9) is
  settled; demos replay the saved replies.

## 1. What must be installed (W-1, W-3)

| Thing | Where | Check |
|---|---|---|
| QNX SDP 8.0, Linux host, with its license (installed through the QNX Software Center) | `~/qnx800` | `source ~/qnx800/qnxsdp-env.sh; qcc -V` lists `gcc_ntox86_64` |
| An official Node 23.6 or newer (Ubuntu's own Node has no TypeScript support) | on `PATH` (here `/opt/node-v24.23.0-linux-x64/bin`) | `node --version` |
| Python 3.12 (Ubuntu 26.04 ships 3.14, too new for RTAMT 0.4.10) | `uv python install 3.12` | `uv python find 3.12` |
| gcc, make, git | apt | `cc --version` |
| QEMU with KVM | apt `qemu-system-x86`; the user is in the `kvm` group | `ls -l /dev/kvm` is writable |
| asciinema (for the video captures only) | apt | `asciinema --version` |

## 2. Host gate (W-3, probe P8)

```
cd ~/qnx/rulesmith
make test PYTHON_BOOT="$(uv python find 3.12)"
```

The first run creates `.venv`, installs RTAMT 0.4.10 and runs `npm ci`.
Expected: typecheck clean, then the counts in the gate table of
[build-plan.md](build-plan.md).

## 3. Build and boot the guest (W-2, probe P2)

`mkqnximage` from the SDP builds the image; QEMU boots it. The helper
`~/bin/qnx-guest.sh` (outside this repo, shared by all entries on this PC)
wraps both:

```
qnx-guest.sh build rulesmith      # mkqnximage --type=qemu --arch=x86_64 --cpu=2 --ram=1G
                                  #   --secure-procfs=no --graphics=no --ssh-ident=~/.ssh/id_ed25519.pub
qnx-guest.sh start rulesmith 2304 # qemu-system-x86_64 -smp 2 -enable-kvm -cpu host -m 1G ..., ssh on port 2304
qnx-guest.sh ssh rulesmith uname -a
```

Expected: `QNX rulesmith 8.0.0 ... x86pc x86_64`. Without the helper, the
same thing by hand is `mkqnximage` with the options above in an empty folder,
then `qemu-system-x86_64 -smp 2 -enable-kvm -cpu host -m 1G -drive
file=output/disk-qemu,format=raw,if=ide,id=drv0 -netdev
user,id=net0,hostfwd=tcp:127.0.0.1:2304-:22 -device
virtio-net-pci,netdev=net0 -kernel output/ifs.bin -display none`.

Facts about this guest that the scripts rely on:

- The root file system is a small read-only image and `/tmp` is not a place
  to keep programs. `/data` is writable (63 MB) and survives a reboot, so
  everything is copied to `/data/rs`.
- Log in as `root` with the ssh key; there is no password prompt.
- `slogger2` is already running. `slay`, `pidin`, `slog2info` are present.
- `qnx-guest.sh stop rulesmith` shuts it down. Stop it when you are done.

## 4. Cross-build and deploy (W-5, W-6)

```
source ~/qnx800/qnxsdp-env.sh
scripts/qnx/deploy.sh
```

This runs `make qnx qnx-test qnx-demo` and `make -C probes`, then copies 13
programs to `/data/rs` on the guest: `rulesmithd`, `rulesmithd-demo`,
`pumpsim`, `rswatch`, `test_runtime`, `test_pumpsim` and the five probes.
Every file is compiled with `qcc -Vgcc_ntox86_64 -std=gnu11 -Wall -Wextra
-Werror -O2` (plus `-ffp-contract=off` for the monitors).

The scripts read `QNX_SSH_PORT` (2304), `QNX_SSH_KEY` (`~/.ssh/id_ed25519`)
and `QNX_DIR` (`/data/rs`) from the environment if yours differ.

## 5. Probes, tests and the demo flow (W-4, W-7, W-9, W-10)

```
scripts/qnx/collect.sh
```

It runs probes P3 to P7, the two C test programs, and the whole demo flow on
the guest, and writes `evidence/day1-probes-output.txt`, `qnx-tests.txt`,
`qnx-demo.txt`, `rswatch.txt`, `slog2info.txt`, `status.txt` and `pidin.txt`.

To do the demo by hand, open three ssh sessions (`qnx-guest.sh ssh
rulesmith`) and `cd /data/rs`:

Session A, the monitor (started as root, it becomes uid 1000 before it
creates anything; SCHED_FIFO priority 30):

```
./rulesmithd -p 30 -u 1000:1000 &
ls /dev/rulesmith
cat /dev/rulesmith/occlusion_alarm
echo "pressure=5" > /dev/rulesmith/occlusion_alarm
echo "nope=1" > /dev/rulesmith/occlusion_alarm
```

Expected: three rules listed; the status line reads `rule=occlusion_alarm
verdict=PENDING ...` for the first 1000 ticks and `SAT` after; the first
write succeeds silently; the second fails with exit status 1 and changes
nothing.

Session B, the watcher: `./rswatch /dev/rulesmith/occlusion_alarm`

Session C, the pump with a missing alarm:

```
./pumpsim --rule occlusion_alarm --fault alarm-missing --at 2s --for 10s
```

Expected in session B: `SAT -> VIOL` about 3 s after the fault begins (the
2 s hold, then the 1 s deadline), and `VIOL -> SAT` after it ends. Then in
session A:

```
slog2info -b rulesmithd | grep "rule occlusion_alarm broken at tick"
```

`--fault occlusion` is the healthy pump (alarm on time; stays SAT) and
`--fault alarm-late` sounds the alarm half a second late.

A rule that no process feeds reads every input as 0. `watchdog_alarm`
therefore reports VIOL from tick 0 when only the pump simulator is running;
that is the rule doing its job, not a fault.

## 6. Host-built against QNX-built verdicts

```
source ~/qnx800/qnxsdp-env.sh
make qnx-equiv
```

Compiles the generated monitors with `cc` and with `qcc`, replays the same
traces on this machine and on the guest, and compares every verdict. Writes
`evidence/qnx-equivalence.txt`; about two minutes.

## 7. Timer measurement (W-8), and the final quiet-machine run

```
scripts/qnx/measure.sh
```

About five minutes. It writes `evidence/timer-jitter.txt` and
`media/timer-gaps.csv`: the gaps between 60,000 pulses of a 1 ms timer at
priority 30, idle and with one busy loop per virtual CPU, and the number of
steps `rulesmithd` ran a whole tick late over 60,000 ticks, idle and loaded.

**The quoted numbers are from the quiet run (2026-12-01); three development runs are kept side
by side (`evidence/timer-jitter-run1.txt`, `timer-jitter-run2.txt`,
`timer-jitter.txt`), all taken while four to seven other QEMU guests and their
builds were running on the same PC. While it runs, the script also samples the
host once a second (`scripts/qnx/hostwatch.sh`: steal and irq ticks of the
WSL2 CPUs, busy share, load average, the CPU of this guest's QEMU process and
its two vCPU threads, the CPU of every other QEMU) into
`evidence/timer-jitter-<label>-host.csv`, and prints each second that held a
gap over 2 ms or a late step next to the host sample for that second
(`scripts/qnx/attribute.sh`; the alignment is a few tenths of a second). The
file `evidence/timer-jitter-hostlog.txt` is one development run that shows
this working.

For the numbers that go in the video and the form, the coordinator runs this
once more with only this guest up. This is the one command:

```
qnx-guest.sh status                 # stop every guest except rulesmith
qnx-guest.sh start rulesmith 2304   # if it is not running
cd ~/qnx/rulesmith && source ~/qnx800/qnxsdp-env.sh && export PATH=$HOME/bin:$PATH
scripts/qnx/deploy.sh && scripts/qnx/measure.sh quiet && scripts/qnx/record.sh 03
```

That writes `evidence/timer-jitter-quiet.txt`,
`evidence/timer-jitter-quiet-host.csv` and `media/timer-gaps-quiet.csv` next
to the development files, and records clip 03 again so that its overrun count
comes from the quiet machine. Then replace the timer numbers in
[voiceover-script.md](voiceover-script.md), [video-script.md](video-script.md),
[SUBMISSION.md](../submission/SUBMISSION.md) and the README with the quiet ones,
and say which file they come from.

## 8. Video captures (W-12)

```
scripts/qnx/record.sh
```

Records the five scenes of `scripts/qnx/demo.sh` with asciinema into
`video/clips/NN-name.cast`, each with a plain-text transcript
`NN-name.txt`. Play one with `asciinema play video/clips/02-qnx-catches-violation.cast`.
The shot list is in [video-script.md](video-script.md) and the narration in
[voiceover-script.md](voiceover-script.md).

## 9. The translation check (W-11): settled, do not rerun

It ran twice with the live model: 3 of 20 usable on 2026-11-29 (STOP), then
15 of 20 on 2026-11-30 with prompt `translate.v2` on 20 new sentences (GO).
Both results are in `evidence/translation-check.txt` and
`evidence/translation-check-v2.txt`, and both must be reported wherever the
claim about the model's drafting step appears. The replies are saved; every test and demo
replays them:

```
make qnx-demo      # drafts the two demo rules from the saved replies for sentences t16 and t15
```

## 10. Before recording or submitting

- `git status --short` shows only the files you meant to change. No SDK
  files, no image, no license, no key.
- Every number in [voiceover-script.md](voiceover-script.md),
  [video-script.md](video-script.md) and
  [SUBMISSION.md](../submission/SUBMISSION.md) is in a file under `evidence/`.
- The guest is stopped: `qnx-guest.sh stop rulesmith`.

Boot the raw disk file, not `disk-qemu.vmdk`. QEMU's vmdk driver appends a `parentCID=` line to the 512-byte
descriptor at every start; after about 19 starts the extent line is cut off and the guest boots with no disk
("cannot mount /boot, /system, /data"). The disk data is untouched. Found and verified on 2026-12-01 (budgetd,
`evidence/defects/io_sock_core_on_shutdown.txt`).
