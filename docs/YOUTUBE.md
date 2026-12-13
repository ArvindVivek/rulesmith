# YouTube: Rulesmith demo

Paste these fields when uploading. The Devpost form needs the video to be **Public**.

**Title** (under 100 characters)

Rulesmith: timing rules for an infusion pump, checked live on QNX 8.0

**Description**

Rulesmith takes a timing requirement from a medical device, like "a downstream occlusion alarm shall be triggered if the pump senses an occlusion exceeding 10 psi", and turns it into a small C monitor with a fixed block of state and no memory allocation. A model drafts the formal rule once at design time and writes down every guess it makes (here, that the alarm must sound within one second), then I approve six example timelines instead of reading a formula, and a plain generator with no AI writes the C.

The monitor runs on QNX 8.0 inside a resource manager, so each rule is a file under /dev/rulesmith. A timer pulse steps it once per tick (1 ms for the hand-written occlusion rule, 10 ms for the drafted one), a watcher gets an ionotify pulse when the verdict changes, and every violation goes to slogger2. In the video a simulated pump blocks its line and never sounds the alarm, and the verdict flips from SAT to VIOLATED about one second after the pressure crosses the limit. Most of the film is one continuous screen recording, from the requirement on the build host to the monitor on the QNX guest, and the draft in it comes from a live model call made while recording. Everything runs in a QEMU/KVM virtual machine inside WSL2 on Windows 11, not on device hardware, and every number on screen comes from a recorded run in the repo.

Source, evidence and build steps: https://github.com/ArvindVivek/rulesmith

Built for the QNX Global Hackathon.

**Tags**

Rulesmith, QNX, QNX 8.0, QNX Neutrino, RTOS, real-time, resource manager, runtime verification, Signal Temporal Logic, medical devices, infusion pump, embedded C, QEMU, hackathon

**Visibility:** Public (Devpost rejects unlisted and private videos)

**Category:** Science & Technology

**Made for kids:** No

**Thumbnail:** `media/thumbnail.png` (1280x720, 16:9)

**Subtitles:** upload `video/out/rulesmith-demo-draft.srt` (Subtitles > Add > Upload file > With timing).

## Owner steps

All commands run from the repo root on the Mac. The video tooling needs Node 20 or newer; the first render downloads
Remotion's headless browser (about 100 MB).

**1. Record the voice.** Read the paragraphs under "The script" in `docs/voiceover-script.md` from first to last in
one take (10 paragraphs, one per scene). Pause about 2 seconds between paragraphs (each paragraph is one scene, and the build finds the scenes from
those pauses) and keep pauses inside a paragraph under a second. Leave about a second of silence at the start and the
end. If a sentence goes wrong, pause 2 seconds and read the whole paragraph again, then cut the bad take out before
saving. Save the recording as `video/voiceover.mp3`. If you record in Voice Memos, drag the file to Downloads first
(other programs can't read the Voice Memos folder), then convert it:

```sh
ffmpeg -i ~/Downloads/<your recording>.m4a -codec:a libmp3lame -q:a 2 video/voiceover.mp3
```

**2. Build the video.**

```sh
npm --prefix video install
npm --prefix video run voice      # optional: checks the words and the scene splits without rendering
npm --prefix video run render     # runs the voice step, then renders
```

The upload file is `video/out/rulesmith-demo-draft-nosubs.mp4`, with subtitles in `video/out/rulesmith-demo-draft.srt`.
A copy with subtitles burned in is `video/out/rulesmith-demo-draft.mp4`. If the voice step stops because it found the
wrong number of paragraphs, it prints the gaps and a suggested command. Run
`npm --prefix video run voice -- --min-silence 1.4` until it passes, then add `"voice": { "minSilence": 1.4 }` to
`video/kit.config.json`, because render runs the voice step again without the flag, and render again. The other fixes
are in `video/README.md`, section "4. Fix a mis-split".

**3. Check the length is under 3:00.**

```sh
ffprobe -v error -show_entries format=duration -of csv=p=0 video/out/rulesmith-demo-draft-nosubs.mp4
```

The number printed is seconds and must be below 180 (the voice step already refuses anything over 178; with the
placeholder voice the film is about 174, or 2:54).

**4. Upload.** Upload `video/out/rulesmith-demo-draft-nosubs.mp4` to YouTube with the fields above, set it to Public,
add the `.srt` and the thumbnail, then paste the video URL into `docs/SUBMISSION.md` ("Demo video URL") and into the
Devpost form. Commit `video/voiceover.mp3` and `video/src/voice-timing.json` so the repo rebuilds the same video.
