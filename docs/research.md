# Rulesmith research

Research for the QNX Global Hackathon 2026 entry, Robotics & Medical category.
It was done on 2026-11-28. Every claim has a link. Items marked UNCONFIRMED
could not be loaded, or rest only on a search snippet; do not repeat them in
the submission without checking them again.

One wording rule for everything we publish: we never claim a proof of
correctness. We say what we did: "our evaluators checked against a reference
STL library (RTAMT) on 10,000 random traces per rule, the generated C checked
against our streaming monitor at every tick, plus mutation testing of the
approved examples".

## 1. The problem

Device safety requirements are written in English. A typical one reads: "If
an occlusion is detected for more than 2 seconds, the pump shall raise an
alarm within 1 second." Someone then hand-codes a runtime check for it. That
hand-coding step is where meaning drifts: is "more than 2 seconds" inclusive,
what starts the clock, what counts as "detected". Nobody can review the C code
against the sentence, so the drift ships.

Rulesmith closes that gap:

1. The sentence becomes a formula in a small, fixed temporal logic.
2. The person never reads the formula. They approve six example timelines
   (three pass, three fail, at least two right at an edge).
3. Ordinary deterministic code (no AI) generates a C99 monitor from the
   formula, with fixed memory and fixed work per tick.
4. On QNX 8.0 the monitor runs as a resource manager at
   `/dev/rulesmith/<rule>`, fed by messages, with pulses to subscribers when
   the verdict changes and slogger2 entries for each violation.

## 2. Need evidence

### 2.1 Infusion pumps (the demo domain)

- The FDA infusion pump white paper (April 2010) reports about 56,000
  adverse-event reports from 2005 to 2009, "including numerous injuries and
  deaths", and 87 recalls (14 Class I, 70 Class II). It traces many events to
  "deficiencies in device design and engineering".
  https://www.fda.gov/medical-devices/infusion-pumps/white-paper-infusion-pump-improvement-initiative
  (The page gives no death count. A "more than 500 deaths" figure appears
  only in press coverage: UNCONFIRMED, do not use.)
- The FDA ran an infusion pump software safety research program with the
  University of Pennsylvania that produced the generic pump requirements used
  below. https://www.fda.gov/medical-devices/infusion-pumps/infusion-pump-software-safety-research-fda
- Recent software recalls with a timing or alarm component:
  - Baxter SIGMA Spectrum / Spectrum IQ, Class I, started 2023-06-15. After a
    software upgrade the pumps raised false upstream-occlusion alarms that
    interrupted therapy: 22,769 devices, 131 complaints, 3 serious injuries.
    https://www.fda.gov/medical-devices/medical-device-recalls-and-early-alerts/baxter-healthcare-corporation-recalls-sigma-spectrum-infusion-pumps-master-drug-library-and-spectrum
  - CareFusion Alaris Pump Module 8100, Class 1, started 2020-02-04. A
    software error could stop the low-battery alarm, so infusion might not
    stop; cause listed as "Device Design".
    https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfRES/res.cfm?id=179657
  - Fresenius Kabi Ivenix LVP software 5.9.2 and earlier, notice 2025-01-10.
    Pressing Pause Audio 70 or more times during an alarm can make the pump
    stop working; a secondary infusion starting as the primary ends can cause
    overinfusion. No injuries reported.
    http://www.fda.gov/medical-devices/medical-device-recalls-and-early-alerts/update-alert-infusion-pump-software-issue-fresenius-kabi-usa
  - Zyno Z-800 series, notice 2025-05-07. Pumps shipped with software that had
    not finished its required testing; air-in-line detection, alarm
    volume and reverse-flow prevention were affected. 546 serial numbers.
    https://www.fda.gov/medical-devices/medical-device-recalls-and-early-alerts/infusion-pump-recall-zyno-medical-removes-certain-z-800-series-infusion-pumps-due-software-issue
  - Not used: the Baxter wrong-software-version recall (updated 2026-01-05) is
    a configuration fault, not a timing one.

### 2.2 What the standards ask for

- IEC 61508-7 Annex A.9, "Temporal and logical program sequence monitoring":
  its aim is "to detect a defective program sequence", meaning modules run "in
  the wrong sequence or period of time". It covers watchdogs with and without
  a time window and combined temporal and logical monitoring. Read in the
  Indian adoption of the 2000 edition:
  https://law.resource.org/pub/in/bis/S05/is.iec.61508.7.2000.pdf
- ISO 26262-5 Annex D lists the same family of techniques. Only a vendor
  mapping was found, not the standard's text (secondary source):
  https://onlinedocs.microchip.com/oxy/GUID-19E56E84-992B-48CE-9AA5-0B6DAB59D2D6-en-US-1/GUID-90F02565-0E6C-4997-ADA4-ADE0CDE34715.html
- FDA guidance "Content of Premarket Submissions for Device Software
  Functions" (final, June 2023): each requirement in the software requirements
  specification "should be traceable", and it cites the need for "a mechanism
  for addressing incomplete, ambiguous, or conflicting requirements".
  https://www.fda.gov/media/153781/download
  Rulesmith's approved timelines are exactly such a mechanism for timing
  rules: each one is a concrete, reviewable reading of one sentence.
- IEC 62304:2006+AMD1:2015, "Medical device software – Software life cycle
  processes". https://webstore.iec.ch/publication/6792 (Clause numbers for
  requirements analysis and traceability are from memory: UNCONFIRMED.)

### 2.3 The field itself shows the demand

Inside this hackathon at least eight entries hand-wrote a 1 kHz medical
monitor with two or three hard-coded rules (InfuSafe, dosekeeper, MedGuard RT,
VitalPulse, VitalGuard, NeuroGuard-RT, Elvrek, Titra). Each one re-solves the
same problem by hand. That is demand for a generator.

### 2.4 Market (context only, not a headline)

Analyst estimates; none covers runtime monitoring or requirements tools
directly.

- Automotive runtime assurance: $4.2B in 2025, $11.8B by 2034 (Market Intelo,
  June 2026). https://marketintelo.com/report/automotive-runtime-assurance-market
- Medical device testing: $11.99B in 2025 (Fortune Business Insights).
  UNCONFIRMED, snippet only.
  https://www.fortunebusinessinsights.com/medical-device-testing-market-116800
- Medical device software validation: about $238M in 2025 (360iResearch).
  UNCONFIRMED, snippet only.

## 3. Prior art

### 3.1 NASA FRET → Ogma → Copilot (cite first, in every pitch)

NASA already built English-to-monitor by hand, and it works. We say so up
front and state the difference.

- **FRET** (Apache-2.0): a framework for writing requirements in restricted
  English ("FRETish") and formalizing them into metric temporal logic.
  https://github.com/NASA-SW-VnV/fret ;
  https://shemesh.larc.nasa.gov/people/amd/publications/CPP2022-Comp-Framework-FRETish.pdf
- **Ogma** (Apache-2.0): generates runtime monitors on top of Copilot for cFS,
  ROS and F Prime (ROS and F Prime described as preliminary).
  https://github.com/nasa/ogma
- **Copilot** (BSD-3-Clause): emits hard real-time C99 that is "constant in
  memory and time". https://github.com/Copilot-Language/copilot
- The papers that join them:
  - Perez, Mavridou, Pressburger, Goodloe, Giannakopoulou, "Integrating FRET
    with Copilot: Automated Translation of Natural Language Requirements to
    Runtime Monitors" (Feb 2022). https://ntrs.nasa.gov/citations/20220000049
  - Perez, Mavridou, Pressburger, Will, Martin, "Monitoring ROS2: from
    Requirements to Autonomous Robots" (Sept 2022).
    https://arxiv.org/abs/2209.14030

### 3.2 Example-based and LLM-based formalization

| Work | What it does | Executable monitor? | Example traces to confirm? |
|---|---|---|---|
| Gavran, Darulova, Majumdar, OOPSLA 2020, "Interactive Synthesis of Temporal Specifications from Examples and Natural Language" ([link](https://2020.splashcon.org/details/splash-2020-oopsla/77/Interactive-Synthesis-of-Temporal-Specifications-from-Examples-and-Natural-Language)) | Synthesizes LTL from an example plus a description; the user accepts or rejects a few behaviors | Formulas only | Yes, directly |
| LLMon: Cohen, Havelund, Peled, Goldberg, RV 2025, LNCS 16087 ([pdf](https://havelund.com/Publications/rv-2025-llm.pdf)) | LLM proposes semantics for new past-time operators, synthesizes monitor code, shows short distinguishing traces | Yes (past-time propositional) | Partly |
| DialogueSTL, 2022 ([arXiv 2207.00627](https://arxiv.org/abs/2207.00627)) | Learns STL from language, clarifications and demonstrations | Formulas only | Demonstrations |
| nl2spec, CAV 2023 ([arXiv 2303.04864](https://arxiv.org/abs/2303.04864)) | LLM splits the sentence into sub-translations the user edits; LTL | Formulas only | No |
| NL2TL, EMNLP 2023 ([arXiv 2305.07766](https://arxiv.org/abs/2305.07766)) | Fine-tuned T5, text to STL, 28K-pair dataset | Formulas only | No |
| Lang2LTL ([arXiv 2302.11649](https://arxiv.org/abs/2302.11649)) | Grounds robot commands to LTL | Formulas only | No |
| ClarifySTL, May 2026 ([arXiv 2605.01209](https://arxiv.org/abs/2605.01209)) | LLM agent asks clarifying questions, then writes STL | Not stated | No, per the abstract |
| LTLGuard, Mar 2026 ([arXiv 2603.05728](https://arxiv.org/abs/2603.05728)) | Small models plus consistency checks for LTL | Formulas only | No |
| NeuroSTAR, Sept 2026 ([arXiv 2609.03161](https://arxiv.org/abs/2609.03161)) | LTLf, automata-trace comparison guides refinement | Formulas only | Internally, not shown to the user |
| SCP-NL2TL, Aug 2026 ([arXiv 2608.05439](https://arxiv.org/abs/2608.05439)) | Abstains when its reliability score is low | Formulas only | No |

### 3.3 Other monitor generators

- **RTAMT** (BSD-3-Clause): STL robustness monitors in Python, offline and
  online. It is our reference oracle. https://github.com/nickovic/rtamt ;
  PyPI 0.4.10 (uploaded 2026-09-19, Python >=3.8,<3.13):
  https://pypi.org/project/rtamt/
- **R2U2**: MLTL monitoring with C and Rust runtimes for constrained systems.
  https://github.com/R2U2/r2u2
- **TeSSLa**: stream specification language with a Rust backend.
  https://www.tessla.io
- **RTLola**: Rust interpreter and CLI.
  https://github.com/reactive-systems/rtlola-interpreter (license not named on
  the page: UNCONFIRMED).
- **DejaVu** (Apache-2.0): first-order past-time LTL, synthesizes a Scala
  monitor using BDDs. https://github.com/havelund/dejavu
- **Linux kernel RV**: `rvgen` generates C monitors from formal models; the
  closest OS-native analogue. https://docs.kernel.org/trace/rv/monitor_synthesis.html
- **QNX-specific runtime monitor generator**: two searches found none. That is
  absence from a search, not proof.

### 3.4 How Rulesmith differs (only claims the above supports)

1. **Input.** FRET needs FRETish; nl2spec and NL2TL show the user a formula
   to edit. Rulesmith takes free-form English and never shows the formula as
   the thing to approve.
2. **Confirmation.** Example-based confirmation is not new (Gavran 2020 for
   LTL, LLMon 2025 for past-time operators), so we make no blanket novelty
   claim. The narrower claim: approved pass/fail timelines for real-time STL,
   used both as the acceptance record and as a regression suite, with a
   mutation check that asks for one more timeline when the examples do not
   pin the formula down.
3. **Code generation.** Copilot, Ogma and R2U2 already give bounded-memory
   monitors. Our edge is not bounded memory itself; it is a deterministic
   generator fed by the confirmed-timelines pipeline, with the memory bound
   printed per rule before any code exists.
4. **Checking.** We found no prior work that checks its monitors against
   RTAMT differentially (ours: the evaluators against RTAMT, then the
   generated C against the evaluators), or runs mutation testing against approved
   examples. Absence from this search only.
5. **QNX output.** No QNX-native tool found. Linux RV is the closest analogue.
   This is the clearest gap.

## 4. Requirement corpora

We measure the tool on requirement sentences we did not write.

| Corpus | Source | Items | Timing rules, strict / broad | License |
|---|---|---|---|---|
| GIP: Generic Infusion Pump Hazard Analysis and Safety Requirements v1.0, UPenn MS-CIS-08-31, Feb 2009 | https://repository.upenn.edu/cis_reports/893 | 140 | 23 / 39 | None stated |
| OpenPCA: Open PCA Pump Requirements v1.0.0, SAnToS Lab, Kansas State, 2020 | https://ovasicek.github.io/pca-pump-ec-artifacts/Open-PCA-Pump-Requirements.pdf | 146 | 15 / 32 | CC BY-SA 3.0 |
| Combined | | 286 | 38 / 71 | |

- "Strict" means the sentence states a time bound with a number (seconds,
  minutes, hours). "Broad" adds sentences about order or timing without a
  number ("immediately", "before", "after", "until"). Both counts come from a
  keyword pass checked by reading each hit; the day-1 recount is in
  `docs/day1-probes.md`.
- A third document, the UMN GPCA system requirements
  (http://crisys.cs.umn.edu/downloads/gpca/SystemRequirements.pdf), was
  downloaded but not counted.
- **The headline metric** reports, over the strict set: how many sentences
  translate with no edit, with one edit, or not at all; disagreements with
  RTAMT (target 0); and worst-case work per tick.

### 4.1 Licensing decision (needs owner sign-off)

- The full documents are never committed. GIP states no license, so we may
  not redistribute it; OpenPCA is CC BY-SA 3.0, whose share-alike terms do not
  fit an Apache-2.0 repository.
- `host/eval/translation_check/sentences.json` holds 20 short quotations (one
  sentence each) with source, section number and URL, under an "about" note
  saying they are not covered by the repository's Apache-2.0 license. For GIP
  this relies on brief quotation for evaluation, which is a judgment call, not
  a granted license.
- The safer alternative, if the owner prefers it: commit only section numbers
  and have a fetch script pull the sentences from the public PDFs at run time
  (`host/eval/fetch_corpora.ts`, build-plan task M-13, now written).

## 5. Crowding check (2026-11-28)

- **Nobody in the field turns English into a monitor.** Devpost searches for
  "qnx ltl", "stl monitor", "natural language rules", "qnx nasa copilot",
  "qnx requirements monitor english" and "qnx infusion pump requirements"
  return 0 projects. GitHub: "qnx temporal logic" 0 repos; "qnx runtime
  verification" 2, neither a rule compiler; repos created since 2026-10-01
  match only by accident of wording.
- **Nearest neighbors**, and how we differ:
  - GENESIS RT (https://devpost.com/software/genesis-rt) and Deadline Ledger
    (https://devpost.com/software/deadline-ledger-timing-contracts-as-files-on-qnx-8-0):
    timing contracts on QNX, written by hand, not compiled from English.
  - resmgr-kit (https://devpost.com/software/resmgr-kit): resource manager
    scaffolding, no rule logic.
  - kevlint (https://devpost.com/software/kevlint): checks kernel traces
    against fixed rules, on the host.
  - VitalGuard (https://devpost.com/software/vitalguard-hgapes), InfuSafe and
    the other hand-written pump monitors in section 2.3.
- **Look-alike risk.** At a glance Rulesmith reads as "a ninth infusion
  monitor". The title, the first screen and the first ten seconds of the video
  must show English going in and a monitor coming out. The pump is only the
  example.

## 6. RTAMT behavior we match (probed with 0.4.10)

These were probed directly and are pinned by `tests/py/test_oracle.py`.

- Discrete time; bounds are in samples. Windows are clipped to the trace: an
  empty window makes `eventually`/`once`/`until` false and
  `always`/`historically` true.
- At the end of a finite trace, offline evaluation is truncated in the same
  way, so comparisons use only instants τ ∈ [0, N−1−D], where D is the rule's
  look-ahead.
- `a until[lo:hi] b` at τ holds when some s in [τ+lo, τ+hi] has b(s) and a
  holds at every s' in [τ, s).
- `rise(φ)(0) = φ(0)` (the value before the start counts as false) and
  `fall(φ)(0) = ¬φ(0)` (counts as true).
- Robustness is exactly 0 at a tie (a value equal to its threshold). The
  comparison skips ties; trace generation avoids them, and the count of
  skipped instants is reported.
- Some unbracketed arithmetic is rejected, and unary minus on a signal is a
  syntax error, so our RTAMT printer fully parenthesizes and folds signs into
  coefficients. Yes/no signals are fed as 0/1 and written `(x > 0.5)`.

## 7. QNX 8.0 facts that shape the design

Full API table with signatures and links: `docs/design.md` section 6.

- **Tickless kernel.** No periodic clock interrupt when idle; timer
  resolution is still bounded by the clock period, which can only be queried
  in 8.0 (`ClockPeriod` with a non-NULL `new` fails with ENOTSUP). Periods
  under 1 ms are refused by Rulesmith for this reason.
  https://www.qnx.com/developers/docs/8.0/com.qnx.doc.qnxsdp.migration/topic/kernel.html
- **`mlockall()` is a no-op**: all memory is already locked.
  https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/mlockall.html
- **PPS and global channels are discontinued**, so subscriptions use the
  standard resource-manager notify path (`ionotify` plus pulses).
  https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/i/ionotify.html
- **`TIMER_PRECISE` has no effect in 8.0**; `TIMER_TOLERANCE` is the knob,
  and timers finer than the tick need `PROCMGR_AID_HIGH_RESOLUTION_TIMER`.
  https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/t/timer_settime.html
- **Event registration is mandatory**: a client must call `MsgRegisterEvent()`
  on its sigevent, with the server fd, before arming `ionotify`.
  https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgregisterevent.html
- **`resmgr_io_funcs_t` fields are named `read`, `write`, `notify`,
  `devctl`**, not `io_read` and so on, and `iofunc_devctl_verify()` is
  deprecated. https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/r/resmgr_io_funcs_t.html
- **slogger2 lines are limited to 512 bytes** per `slog2f` call; our report
  formatter never writes more. https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/s/slog2f.html
- **Compiler**: `qcc -Vgcc_ntox86_64` (GCC 12).
  https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html
