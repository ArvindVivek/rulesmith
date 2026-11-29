# target/qnx

The QNX 8.0 layer goes here: `rs_resmgr.c` (the resource manager that serves
`/dev/rulesmith/<rule>`), the 1 kHz timer loop and the slogger2 log sink. It
wraps `target/core/rs_runtime.c` and a generated monitor.

Nothing here is written yet. Every QNX call it will use, with its signature
and documentation link, is listed in `docs/design.md` section 6, and the tasks
are in `docs/build-plan.md` (tags W-1 onward). It is built only on the Windows
host with `make qnx`; the Mac gate never compiles this folder.

Never commit QNX SDP headers, libraries, images or license keys here.
