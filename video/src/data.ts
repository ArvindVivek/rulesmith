// Everything entry-specific that is not picture: the timeline, the narration and every number on screen.
// Each number names the file it came from (evidence/ is in the repo root; paths below are from there). None of these
// names is drawn on screen; they are here so a reader of the code can trace a number.
// The QNX timing numbers are from the quiet-machine run of 2026-12-01 (one guest, idle PC); the checks at the bottom
// stop the render if a number and its source disagree in shape.
import clipsJson from './generated/clips.json';
import type { ClipData } from './kit/Terminal';
import { withVoice, type SceneSpec } from './kit/timing';
import voiceTiming from './voice-timing.json';

export const clips = clipsJson as unknown as Record<'sentence' | 'violation' | 'pump' | 'checks' | 'second', ClipData>;

export const product = {
  name: 'rulesmith',
  title: 'Rulesmith',
  tagline: 'A sentence in, a QNX monitor out.',
  target: '8.0 · QEMU guest',
  repo: 'github.com/ArvindVivek/rulesmith',
  license: 'Apache-2.0',
  category: 'Robotics & Medical',
  event: 'QNX Global Hackathon 2026',
};

/** Required on-screen text, word for word from docs/voiceover-script.md "What must be on screen". */
export const captions = {
  target: 'QNX 8.0 in a QEMU/KVM virtual machine, not device hardware',
  host: 'built on the host for QNX 8.0 · virtual machine, not device hardware',
  illustration: 'illustration, not a reported case',
  replay: 'saved reply replayed, no model call',
  vm: 'a QNX virtual machine, not device hardware',
};

// Scene times and words are copied from docs/voiceover-script.md. To re-time a scene, change its
// start and end here (and the scenes after it); cues inside a scene follow the words automatically.
const baseScenes: SceneSpec[] = [
  {
    id: 'problem',
    label: 'The problem',
    start: 0,
    end: 26,
    narration:
      "Consider one sentence from the requirements of an open infusion pump: a downstream occlusion alarm shall be triggered if the pressure exceeds ten psi. The sentence does not say how quickly the alarm must sound, and for a sleeping patient whose line has become kinked, that silence matters. Rulesmith turns such a sentence into a monitor that watches the pump on QNX.",
  },
  {
    id: 'sentence',
    label: 'From sentence to C',
    start: 26,
    end: 64,
    narration:
      "A model drafts a formal rule from the sentence, once, at design time, and records an assumption wherever the text is silent; here it chose an alarm latency of one second. Rulesmith then draws six timelines for an engineer to approve, three that should pass and three that should fail, including one where the alarm arrives a single step late. A plain generator without AI writes the C code, which needs 116 bytes of fixed state. This demonstration replays a saved model reply, so no model is called.",
  },
  {
    id: 'onqnx',
    label: 'Live on QNX',
    start: 64,
    end: 97,
    narration:
      "The generated monitor then runs on QNX 8.0 inside a resource manager, a server process that presents itself as a file, so each rule can be read from a path. A simulated pump blocks its line and never raises the alarm. About one second after the pressure crosses the limit, the verdict changes from satisfied to violated, a watcher is notified, and the system log records the broken rule. A second requirement, an overheating alarm, behaved the same way.",
  },
  {
    id: 'specific',
    label: 'What is specific to QNX',
    start: 97,
    end: 123,
    narration:
      "QNX supplies most of this. The file comes from the path namespace, and timer pulses at real-time priority thirty drive the steps. The watcher is woken through ionotify, and slogger2, the QNX system logger, writes the entry. One finding changed the design: QNX timers fire on the clock tick, so the monitor steps by the clock and counts every late step.",
  },
  {
    id: 'numbers',
    label: 'The measured numbers',
    start: 123,
    end: 174,
    narration:
      "Three checks were made. Seventy thousand four hundred traces, more than seventy-six million ticks, were replayed through the monitor built on the host and the same code built for QNX, and the verdicts never differed. On an idle PC, a minute of one-millisecond steps included sixty-four late steps, about one in a thousand; the same gaps appear on the WSL2 host with no guest running, so they come from the machine beneath this QNX virtual machine, not device hardware. Of twenty real pump sentences, fifteen drafts were usable, against three on a first attempt, which is why a person approves the timelines and no AI runs on the device. Rulesmith is open source, and every number comes from a recorded run.",
  },
];

// With a recording (npm run voice), every scene's start and end follow its real voice: see video/README.md.
export const scenes: SceneSpec[] = withVoice(baseScenes, voiceTiming as never);

export const scene = (id: string): SceneSpec => {
  const s = scenes.find((x) => x.id === id);
  if (!s) throw new Error(`no scene "${id}"`);
  return s;
};

// ---- the requirement ---------------------------------------------------------------------------
// evidence/demo-drafted-rule.txt: Open PCA Pump Requirements R7.2.0(5), word for word.
export const requirement = {
  id: 'R7.2.0(5)',
  text: 'A downstream occlusion alarm shall be triggered if the pump senses a downstream (patient side) occlusion exceeding Pdo = 10 psi.',
};

// ---- numbers -----------------------------------------------------------------------------------
export const numbers = {
  note: 'quiet-machine run of 2026-12-01 (one guest, idle PC)',
  // evidence/demo-drafted-rule.txt: "monitor state 116 bytes", "6 of 6 example timelines", grep malloc count 0
  rule: { stateBytes: 116, timelines: 6, mallocs: 0, latencyAssumedS: 1, source: 'evidence/demo-drafted-rule.txt' },
  // evidence/demo-drafted-rule.txt: broken at tick 1974 (19.740 s), window ticks 1974..2074, SAT -> VIOL tick=2075, 10 ms ticks
  violation: { brokenTick: 1974, reportedTick: 2075, tickMs: 10, source: 'evidence/demo-drafted-rule.txt' },
  // evidence/pidin.txt: one thread, priority 30f, RECEIVE
  monitor: { priority: 30, source: 'evidence/pidin.txt' },
  // evidence/qnx-equivalence.txt (media/equivalence.csv): TOTAL: 70400 traces, 76654000 ticks, 308 monitors, 0 differ
  equivalence: { traces: 70400, ticks: 76654000, monitors: 308, differ: 0, source: 'evidence/qnx-equivalence.txt' },
  // evidence/timer-jitter-quiet.txt section 2: rulesmithd steps that ran a tick late, from the status line
  lateSteps: [
    { label: 'Idle guest', late: 64, steps: 60372 },
    { label: 'Loaded guest', late: 5, steps: 60389 },
  ],
  // evidence/defects/timer_gaps_root_cause.txt: the same kind of late step on the WSL2 host with no guest running
  // (host only, idle, 5 runs: late steps 41 of 300,000 ticks; gaps over 2 ms 26 of 300,000, worst 6.6 ms)
  hostLate: { label: 'Host, no guest', late: 41, steps: 300000, source: 'evidence/defects/timer_gaps_root_cause.txt' },
  // evidence/translation-check.txt (3 of 20, translate.v1) and translation-check-v2.txt (15 of 20, translate.v2)
  translations: [
    { label: 'First attempt', usable: 3, of: 20 },
    { label: 'Second attempt', usable: 15, of: 20 },
  ],
  // clip 04: C tests built with qcc and run on the guest
  tests: { runtime: 169, pumpsim: 4064, source: 'evidence/qnx-tests.txt' },
};

// ---- checks: a number must agree with the others that are derived from it ------------------------------
if (numbers.violation.reportedTick - numbers.violation.brokenTick !== 101) throw new Error('101 ticks = 2075 - 1974');
if (numbers.equivalence.differ !== 0) throw new Error('the equivalence run must show 0 differences');
if (numbers.translations[0].usable >= numbers.translations[1].usable) throw new Error('the second attempt must be the better one');
