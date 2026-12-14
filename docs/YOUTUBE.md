# YouTube: Rulesmith demo

Paste these fields when uploading. The Devpost form needs the video to be **Public**.

**Title** (under 100 characters)

Rulesmith: timing rules for an infusion pump, checked live on QNX 8.0

**Description**

Rulesmith takes a timing requirement from a medical device, like "a downstream occlusion alarm shall be triggered if the pump senses an occlusion exceeding 10 psi", and turns it into a small C monitor with a fixed block of state and no memory allocation. A model drafts the formal rule once at design time and writes down every guess it makes (here, that the alarm must sound within one second), then I approve six example timelines instead of reading a formula, and a plain generator with no AI writes the C.

The monitor runs on QNX 8.0 inside a resource manager, so each rule is a file under /dev/rulesmith. A timer pulse steps it once per tick (1 ms for the hand-written occlusion rule, 10 ms for the drafted one), a watcher gets an ionotify pulse when the verdict changes, and every violation goes to slogger2. In the video a simulated pump blocks its line and never sounds the alarm, and the verdict flips from SAT to VIOLATED about one second after the pressure crosses the limit. Most of the film is one continuous screen recording, from the requirement on the build host to the monitor on the QNX guest, and the draft in it comes from a live model call made while recording. Everything runs in a QEMU/KVM virtual machine inside WSL2 on Windows 11, not on device hardware, and every number on screen comes from a recorded run in the repo.

Chapters:

0:00 The requirement
0:12 The draft
0:29 The approval
0:48 The C code
1:03 The monitor on QNX
1:18 The violation
1:39 The record
1:55 What QNX supplies
2:12 Three checks
2:35 The close

Source, evidence and build steps: https://github.com/ArvindVivek/rulesmith

Built for the QNX Global Hackathon.

**Tags**

Rulesmith, QNX, QNX 8.0, QNX Neutrino, RTOS, real-time, resource manager, runtime verification, Signal Temporal Logic, medical devices, infusion pump, embedded C, QEMU, hackathon

**Visibility:** Public (Devpost rejects unlisted and private videos)

**Category:** Science & Technology

**Made for kids:** No

**Thumbnail:** `media/thumbnail.png` (1280x720, 16:9)

**Subtitles:** upload `video/out/rulesmith-demo-draft.srt` (Subtitles > Add > Upload file > With timing).

## Upload steps

All paths are inside the repo, `/Users/arvind/Documents/Hackathons/QNX Global Hackathon 2026/rulesmith`.

The film is built with my recorded voice and runs 2:48.5. The file to upload is `video/out/rulesmith-demo-draft-nosubs.mp4`, and the captions are in `video/out/rulesmith-demo-draft.srt`.

1. Upload `video/out/rulesmith-demo-draft-nosubs.mp4` to YouTube.
2. Paste the title, description and tags from above, and set the thumbnail to `media/thumbnail.png`.
3. Set Category to Science & Technology and Made for kids to No.
4. Under Subtitles choose Add language > English > Upload file > "With timing", and pick `video/out/rulesmith-demo-draft.srt`.
5. Set Visibility to Public.
6. Paste the video URL under "Demo video URL" in `docs/SUBMISSION.md` and into the Devpost form.

To rebuild the same film, run `npm --prefix video ci` and then `npm --prefix video run render`. It uses the committed `video/voiceover.mp3` and `video/voice-splits.json`.
