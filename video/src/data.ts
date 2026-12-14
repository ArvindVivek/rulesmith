// Everything entry-specific that is not picture: the timeline, the narration and every number on screen.
// The film is "The margin" (qnx-hackathon docs/15-demo-take-films.md, section 4): ten paragraphs, six of them on
// the recorded take (footage/take.mp4, fitted by footage/EDL.json). Numbers shown over the take come from the
// take's own marks (footage/take.events.json, read below); the evidence numbers appear only in graphic scenes, and
// each one names the file it came from (evidence/ is in the repo root; none of these names is drawn on screen).
import { DEMO } from './kit/demo';
import { withVoice, type SceneSpec } from './kit/timing';
import voiceTiming from './voice-timing.json';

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

/** Required on-screen text (doc 15, sections 4 and 6). */
export const captions = {
  target: 'QNX 8.0 in a QEMU/KVM virtual machine, not device hardware',
  live: 'live model call',
  replay: 'saved model reply',
};

/** Scenes that show the take (they have an entry in footage/EDL.json); the others are graphic scenes. */
export const takeScenes = ['draft', 'approve', 'build', 'serve', 'pump', 'log'];

// Scene times and words are copied from docs/voiceover-script.md. The times are the planned map (doc 15, section
// 4.3); a recorded voice replaces them (npm run voice). Cues inside a scene follow the words.
const baseScenes: SceneSpec[] = [
  {
    id: 'problem',
    label: 'The requirement',
    start: 0,
    end: 13,
    narration:
      'This sentence comes from the requirements of an open infusion pump: a downstream occlusion alarm shall be triggered when the pressure exceeds ten psi. It does not say how quickly the alarm must sound.',
  },
  {
    id: 'draft',
    label: 'Design time: the draft',
    start: 13,
    end: 33,
    narration:
      'Rulesmith sends the same sentence to a model once, at design time. The model drafts a formal rule with a stated limit of ten psi, and wherever the text is silent it writes an assumption down. Here it assumes that the alarm must follow within one second.',
  },
  {
    id: 'approve',
    label: 'Design time: the approval',
    start: 33,
    end: 51,
    narration:
      'The engineer does not review the formula. Rulesmith runs six example timelines instead, three that must pass and three that must fail, including an alarm that arrives one step late. A mutation check then alters the formula in small ways, and twelve of thirteen changes are caught by the timelines.',
  },
  {
    id: 'build',
    label: 'Design time: the C code',
    start: 51,
    end: 67,
    narration:
      'A plain generator with no AI writes the monitor in C, with one hundred and sixteen bytes of fixed state and no memory allocation. The QNX compiler builds it for QNX 8.0 with every warning treated as an error.',
  },
  {
    id: 'serve',
    label: 'On QNX: the monitor',
    start: 67,
    end: 85,
    narration:
      'On QNX, the monitor runs inside a resource manager, a server that appears as a file. It runs as an ordinary user at real-time priority thirty, each rule is a file, and a second shell reads the verdict from that file twice a second.',
  },
  {
    id: 'pump',
    label: 'On QNX: the violation',
    start: 85,
    end: 107,
    narration:
      'A simulated pump now blocks its line and never raises the alarm. The ruler in the margin counts real time from the moment the fault begins. One second after the pressure crosses the limit, the verdict changes from satisfied to violated, the second shell shows the violation, and the watcher is notified.',
  },
  {
    id: 'log',
    label: 'On QNX: the record',
    start: 107,
    end: 123,
    narration:
      'The system log records the broken rule with its tick and the inputs that led to it. In the second run the alarm sounds in time, and the verdict stays satisfied. The process list confirms that the monitor runs at priority thirty as user one thousand.',
  },
  {
    id: 'qnx',
    label: 'What QNX supplies',
    start: 123,
    end: 139,
    narration:
      'QNX supplies these pieces: the path namespace for the file, timer pulses at priority thirty, ionotify for the watcher, and slogger2 for the log. Timers fire on the clock tick, so the monitor steps by the clock and counts every late step.',
  },
  {
    id: 'checks',
    label: 'Three checks',
    start: 139,
    end: 159,
    narration:
      'Seventy thousand four hundred traces were replayed through the host and QNX builds, and no verdict differed. In one minute on the QNX virtual machine, sixty-four of about sixty thousand steps were late, and the same gaps appear on the host alone. Of twenty real sentences, three drafts were usable at first and fifteen after a revised prompt.',
  },
  {
    id: 'close',
    label: 'Open source',
    start: 159,
    end: 173,
    narration:
      'No AI runs on the device, and a person approves every rule before it is built. Rulesmith is open source under the Apache license, at the address on screen.',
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
// evidence/demo-drafted-rule.txt and video/take/demo.sh (requirement.txt): Open PCA Pump Requirements R7.2.0(5), word for word.
export const requirement = {
  id: 'R7.2.0(5)',
  text: 'A downstream occlusion alarm shall be triggered if the pump senses a downstream (patient side) occlusion exceeding Pdo = 10 psi.',
};

// ---- numbers for the graphic scenes (evidence/) ---------------------------------------------------
export const numbers = {
  // evidence/qnx-equivalence.txt: "TOTAL: 70400 traces, 76654000 ticks, 308 generated monitors ... 0 differ"
  equivalence: { traces: 70400, ticks: 76654000, monitors: 308, differ: 0 },
  // evidence/timer-jitter-quiet.txt section 2: "ticks=60372 overruns=64" (rulesmithd -p 30 -u 1000:1000, 1 ms rule)
  late: { late: 64, steps: 60372 },
  // evidence/defects/timer_gaps_root_cause.txt: the same kind of late step on the WSL2 host with no guest running
  hostLate: { late: 41, steps: 300000 },
  // evidence/translation-check.txt (3 of 20, translate.v1) and translation-check-v2.txt (15 of 20, translate.v2)
  translations: [
    { label: 'first prompt', usable: 3, of: 20 },
    { label: 'revised prompt', usable: 15, of: 20 },
  ],
};

// ---- values read from the take (footage/take.events.json) ----------------------------------------
// Every number in a margin note over the take is the text on screen at a mark (doc 15 rule 3).
const markValue = (id: string): string | null => {
  const m = DEMO.events?.events.find((e) => e.kind === 'mark' && e.id === id);
  return m && m.kind === 'mark' && m.value ? m.value : null;
};
/** One check row of `rulesmith check`: its offset in rows from the first row, and whether it must pass. */
export type CheckRow = { off: number; pass: boolean };
const parseRows = (v: string | null): CheckRow[] =>
  (v ?? '')
    .split(',')
    .filter(Boolean)
    .map((p) => {
      const [o, k] = p.split(':');
      return { off: Number(o), pass: k === 'P' };
    });
export const takeFacts = {
  /** "= 1s" on the draft's assumed limit line, as "1s". */
  assumed: (markValue('assumed') ?? '').replace(/^=\s*/, ''),
  /** "12 of 13" from the mutation line. */
  mutate: markValue('mutate') ?? '',
  /** "116 bytes" from the generated file's header line. */
  state: markValue('state') ?? '',
  /** The six check rows. */
  six: parseRows(markValue('six')),
  /** True when step 2 replayed the saved reply (no live model call): the take has no "ai-live" mark then. */
  saved: !!DEMO.events && !DEMO.events.events.some((e) => e.kind === 'mark' && e.id === 'ai-live'),
};

// ---- checks: a number must agree with the others that are derived from it --------------------------------
if (numbers.equivalence.differ !== 0) throw new Error('the equivalence run must show 0 differences');
if (numbers.translations[0].usable >= numbers.translations[1].usable) throw new Error('the second attempt must be the better one');
if (DEMO.events) {
  if (takeFacts.six.length !== 6 || takeFacts.six.filter((r) => r.pass).length !== 3) throw new Error(`take mark "six" must list six rows, three that pass: ${markValue('six')}`);
  if (!/^\d+ of \d+$/.test(takeFacts.mutate)) throw new Error(`take mark "mutate" has no "N of M" value: ${takeFacts.mutate}`);
  if (!/^\d+ bytes$/.test(takeFacts.state)) throw new Error(`take mark "state" has no "N bytes" value: ${takeFacts.state}`);
  if (!takeFacts.assumed) throw new Error('take mark "assumed" has no value');
  // The narration speaks these three values of the live draft; a new take with a different draft must update both.
  const spoken: [string, string, string, string][] = [
    ['assumed', takeFacts.assumed, '1s', 'within one second'],
    ['mutate', takeFacts.mutate, '12 of 13', 'twelve of thirteen'],
    ['state', takeFacts.state, '116 bytes', 'one hundred and sixteen bytes'],
  ];
  for (const [id, got, want, words] of spoken) {
    if (got !== want) throw new Error(`take mark "${id}" is "${got}" but the narration says "${words}": update docs/voiceover-script.md and src/data.ts`);
    if (!baseScenes.some((s) => s.narration.includes(words))) throw new Error(`the narration no longer says "${words}" (take mark "${id}")`);
  }
}
