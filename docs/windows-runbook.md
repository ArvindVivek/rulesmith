# Windows runbook

Exact steps for the Windows host and the QNX 8.0 guest, in order. Each step
says what you should see. Lines marked **check on day 1** are things we could
not confirm from the Mac; if one is wrong, fix this file first, then go on.

Task IDs (W-n) refer to [build-plan.md](build-plan.md). The probes (P-n) are
in [day1-probes.md](day1-probes.md); run them where this file says to.

Order on Day 0, the first Windows day: step 11 (W-11, the live translation
check) in the first hour, since it needs no VM and decides the pitch; then
steps 1 and 6 (W-1, W-2) on the shared install and guest image; then the
probes (step 7). Steps 2 and 5 (W-3) are needed only if you build from Git
Bash on the Windows host; if Day 0 sets up the shared WSL2 build with the
Linux-host SDP, the repo's Makefile runs there as on the Mac and W-3 is
dropped.

Ground rules:

- Never copy QNX SDP files, license files or keys into the repo. The SDP and
  its license stay under your user folder; the API key lives only in one
  shell's memory (step 9).
- Run every repo command from **Git Bash started inside the SDP shell**
  (step 3), so `qcc`, `make`, `bash` tools and the QNX variables are all on
  the path.
- `<repo>` below means the folder you cloned into, for example
  `C:\work\rulesmith` (Git Bash: `/c/work/rulesmith`). `<guest>` means the
  guest's IP address.

## 1. Install the QNX SDP 8.0 and license (W-1)

1. Sign in at myQNX and get the free non-commercial license for QNX SDP 8.0.
2. Install the **QNX Software Center** for Windows and sign in with the same
   account.
3. In the Software Center, add the license key, then install
   **QNX Software Development Platform 8.0**. Default folder:
   `C:\Users\<you>\qnx800`. **Check on day 1:** the exact package name and
   folder.
4. The license is stored by the Software Center under your user profile
   (**check on day 1:** `%USERPROFILE%\.qnx\license`). Do not move it.

Expected: `C:\Users\<you>\qnx800\qnxsdp-env.bat` exists.

## 2. Install Git, Node and Python (W-3)

In PowerShell:

```
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS -e
winget install --id Python.Python.3.12 -e
```

Node must be 23.6 or newer (the repo runs TypeScript directly). Python must
be 3.12, because RTAMT 0.4.10 does not install on 3.13 or newer.

What the first Windows session found (2026-11-30,
`evidence/host-gate-windows-wsl.txt`): the gate was run in WSL2, where it is
green, because native Windows has no `make` or C compiler. In Ubuntu 26.04
use an official Node build (the distro's Node 22 has no TypeScript support)
and a separate Python 3.12 (the distro has 3.14). Node 22.x on Windows works
for the TS tests with `--experimental-strip-types`. The repo's
`.gitattributes` now forces LF, so the `core.autocrlf=false` option below is
no longer required.

Expected, in a new PowerShell:

```
node --version      # v23.6.0 or newer
py -3.12 --version  # Python 3.12.x
git --version
```

## 3. Open the build shell

In `cmd.exe`:

```
C:\Users\<you>\qnx800\qnxsdp-env.bat
"C:\Program Files\Git\bin\bash.exe"
```

Git Bash inherits the SDP variables. In it:

```
echo $QNX_TARGET
qcc -V 2>&1 | head
command -v make
```

Expected: `QNX_TARGET` points into `qnx800\target\qnx`, `qcc -V` lists
`gcc_ntox86_64`, and `make` is found. **Check on day 1:** whether the SDP
ships `make.exe`; if not, `winget install --id ezwinports.make -e` and reopen
the shell. This is probe **P1**.

Use this shell for every step below.

## 4. Get the repo onto Windows

The repo has no remote. On the Mac, after the last commit:

```
git -C "/Users/arvind/Documents/Hackathons/QNX Global Hackathon 2026/rulesmith" bundle create /Users/arvind/Desktop/rulesmith.bundle --all
```

Copy `rulesmith.bundle` to Windows (USB drive or a shared folder). In the
build shell:

```
git clone -c core.autocrlf=false /c/Users/<you>/Downloads/rulesmith.bundle /c/work/rulesmith
git -C /c/work/rulesmith log --oneline | head -3
```

`core.autocrlf=false` keeps line endings exactly as on the Mac; the saved AI
replies and the rule files are compared byte for byte.

## 5. Run the Mac gate on Windows (W-3, probe P8)

```
make -C /c/work/rulesmith test PYTHON_BOOT="py -3.12" PY=.venv/Scripts/python.exe
```

The first run creates `.venv`, installs RTAMT 0.4.10 and runs `npm ci`.

Expected: typecheck clean, then the same counts as the Mac gate in
[build-plan.md](build-plan.md) (TS tests, 8/8 Python, C checks). The C tests
need a host C compiler; **check on day 1** whether `cc` exists in Git Bash.
If not, run the other three targets and leave `test-c` to the Mac:

```
make -C /c/work/rulesmith typecheck test-ts test-py PYTHON_BOOT="py -3.12" PY=.venv/Scripts/python.exe
```

## 6. Build the QNX guest (W-2, probes P2 and P3)

1. Install VMware Workstation Pro (free for personal use).
2. In the build shell, make an empty folder and build an image with the SDP's
   `mkqnximage` tool:

   ```
   mkdir -p /c/work/qnxvm
   cd /c/work/qnxvm
   mkqnximage --type=vmware --arch=x86_64 --ip=dhcp --ssh-ident=none --build
   ```

   **Check on day 1:** the exact options (`mkqnximage --help`), and whether
   the Software Center also offers a ready-made VMware image.
3. Open the generated `.vmx` in VMware, set the network to NAT, and boot.
4. Log in on the console as `root`. **Check on day 1:** the default password
   that `mkqnximage` sets.
5. On the guest: `ifconfig` and note the address as `<guest>`.

From the build shell:

```
ssh root@<guest> uname -a
```

Expected: a line starting `QNX` with release `8.0.x` and `x86_64`.

## 7. Day-1 probes (W-4)

Follow [day1-probes.md](day1-probes.md) top to bottom and write each result
into `evidence/day1-probes.txt`. Do not start step 8 until P1–P7 pass or a
STOP decision is written down.

## 8. Cross-build and deploy (W-5, W-6)

```
make -C /c/work/rulesmith qnx
file /c/work/rulesmith/build/qnx/rulesmithd
```

Expected: three binaries in `build/qnx/` (`rulesmithd`, `pumpsim`,
`rswatch`); `file` reports `ELF 64-bit LSB executable, x86-64`. If the link
fails on `slog2_*`, the `-lslog2` flag is missing from the `qnx` target.

```
ssh root@<guest> mkdir -p /tmp/rs
scp /c/work/rulesmith/build/qnx/rulesmithd /c/work/rulesmith/build/qnx/pumpsim /c/work/rulesmith/build/qnx/rswatch root@<guest>:/tmp/rs/
ssh root@<guest> ls -l /tmp/rs
```

**Check on day 1:** whether `/tmp` survives a guest reboot. If not, copy
again after each boot.

## 9. Run the demo on the guest (W-7, W-9, W-10)

Open three ssh sessions to the guest.

Session A, the monitor (runs as root, SCHED_FIFO priority 30):

```
/tmp/rs/rulesmithd -p 30 &
ls /dev/rulesmith
cat /dev/rulesmith/occlusion_alarm
```

Expected: `occlusion_alarm` is listed, and the status line reads
`rule=occlusion_alarm verdict=PENDING tick=... signals=pressure,alarm`
(PENDING for the first 1000 ticks, then SAT while inputs hold).

Input checks (W-7):

```
echo "pressure=5" > /dev/rulesmith/occlusion_alarm
echo "nope=1" > /dev/rulesmith/occlusion_alarm
```

Expected: the first succeeds silently; the second fails with
`Invalid argument` and changes nothing.

Session B, the watcher (W-9):

```
/tmp/rs/rswatch /dev/rulesmith/occlusion_alarm
```

Session C, the pump with a missing alarm:

```
/tmp/rs/pumpsim --rule occlusion_alarm --fault alarm-missing --at 2s --for 10s
```

Expected in session B: `PENDING -> SAT` near the start, then `SAT -> VIOL`
about 3 s after the fault begins. Then, in session A:

```
slog2info | grep "rule occlusion_alarm broken at tick"
```

Expected: one line, `rule occlusion_alarm broken at tick N (N/1000 s);
window ticks a..b; recent inputs: pressure=...@tick ...`.

Then a healthy run, which must stay SAT:

```
/tmp/rs/pumpsim --rule occlusion_alarm --fault occlusion --at 2s --for 10s
```

`--fault occlusion` raises the pressure and sounds the alarm on time.

## 10. Collect evidence

From the build shell:

```
ssh root@<guest> "slog2info" | grep rulesmith > /c/work/rulesmith/evidence/slog2info.txt
ssh root@<guest> "cat /dev/rulesmith/occlusion_alarm" > /c/work/rulesmith/evidence/status.txt
ssh root@<guest> "pidin -p rulesmithd" > /c/work/rulesmith/evidence/pidin.txt
```

Save session B's output as `evidence/rswatch.txt` (copy from the terminal,
or rerun rswatch with `| tee /tmp/rs/rswatch.txt` and `scp` it back).

Timer jitter (W-8). The P5 probe program is the measuring tool:

```
scp /c/work/rulesmith/probes/build/p5_timer root@<guest>:/tmp/rs/
ssh root@<guest> "/tmp/rs/p5_timer -n 60000 -p 30" > /c/work/rulesmith/evidence/timer-jitter.txt
```

Then under load: in another ssh session start `while true; do :; done &`
(default priority, below 30), run the same command with `>>` instead of `>`,
and kill the loop. Append the `overruns=` value from `status.txt`.

## 11. Live translation check (W-11, Day 0)

Run this on Day 0, in the first hour, before any VM work: it needs only Node,
the repo and the key, not QNX, and its GO or STOP decides the pitch. It is
written here last only because it uses a different shell setup. It is the
only step that uses the AI, and the only place the key exists. In the build
shell (or any shell with Node and the repo):

```
read -s ANTHROPIC_API_KEY
export ANTHROPIC_API_KEY
RULESMITH_AI=record node --no-warnings /c/work/rulesmith/host/eval/translation_check/run.ts
```

`read -s` keeps the key out of the shell history and off the screen. Close
this shell when the run ends.

Expected: 20 sentences processed; `host/eval/translation_check/out/review.json`
and `review.md` written (the `out/` folder is gitignored). Scoring is
mechanical and needs no review: a draft is usable when it gives the verdicts
committed in `host/eval/translation_check/expected.json` for that sentence's
hand-written timelines, either as drafted (no edit) or after one small change
(one edit). The last line prints the count and GO or STOP; STOP also exits 1.

GO means at least 10 of 20 are usable with at most one edit. Copy the printed
summary into `evidence/translation-check.txt`. STOP means the pitch drops the
"from English" claim and leads with the timelines and the checks (see
[video-script.md](video-script.md)).

## 12. Before recording

- `git -C /c/work/rulesmith status --short` shows only `evidence/` files and
  the doc edits you meant to make. No SDK files, no license, no key.
- Every number in [video-script.md](video-script.md) and
  [submission-form.md](submission-form.md) is replaced from `evidence/`.
