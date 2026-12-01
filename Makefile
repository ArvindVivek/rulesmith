# Rulesmith build.
#   make test   every Mac-side check: TypeScript types, TS tests (including the
#               comparison against RTAMT and the generated C against the
#               streaming monitor), Python oracle tests, C runtime and pump
#               simulator tests.
#   make gen    write the C monitors for rules/*.json into build/gen.
#   make qnx    cross-build the QNX target (QNX SDP 8.0 environment loaded,
#               in WSL2 on the Windows host; see docs/windows-runbook.md).
#   make qnx-test   cross-build the C runtime and pump simulator tests for QNX.
#   make qnx-demo   two rules drafted from real requirements (saved model
#               replies), their C, and a rulesmithd that serves them too.
#   make qnx-equiv  replay the same traces through the host-built and the
#               QNX-built monitors and compare every verdict (needs the guest).
# Paths stay relative: the checkout path contains spaces.

PYTHON_BOOT ?= python3.12
VENV        := .venv
PY          := $(VENV)/bin/python
RTAMT_STAMP := $(VENV)/.rtamt-0.4.10
CC          ?= cc
CFLAGS_MAC  := -std=c11 -Wall -Wextra -Werror -O2 -ffp-contract=off -Itarget/core
BUILD       := build

.PHONY: test typecheck test-ts test-py test-c diff-full gen qnx qnx-test qnx-demo qnx-equiv clean

test: typecheck test-ts test-py test-c

node_modules/.package-lock.json: package.json package-lock.json
	npm ci --no-audit --no-fund

$(RTAMT_STAMP):
	$(PYTHON_BOOT) -m venv $(VENV)
	$(PY) -m pip install --quiet rtamt==0.4.10
	touch $(RTAMT_STAMP)

typecheck: node_modules/.package-lock.json
	npx tsc --noEmit -p tsconfig.json

test-ts: node_modules/.package-lock.json $(RTAMT_STAMP)
	RULESMITH_AI=fixture RULESMITH_PYTHON=$(PY) node --no-warnings --test --test-reporter=spec "tests/ts/**/*.test.ts"

# The full comparison against RTAMT: 10,000 cases per check in chunks of
# 1,000, each chunk in its own process under a 20 min limit and the whole run
# under 150 min. Writes evidence/diff-full.txt as it goes.
diff-full: node_modules/.package-lock.json $(RTAMT_STAMP)
	RULESMITH_PYTHON=$(PY) node --no-warnings tests/ts/diff_full.ts

test-py: $(RTAMT_STAMP)
	$(PY) -m unittest discover -s tests/py -v

$(BUILD)/test_runtime: target/core/rs_runtime.c target/core/rs_runtime.h target/core/rs_monitor.h tests/c/test_runtime.c
	mkdir -p $(BUILD)
	$(CC) $(CFLAGS_MAC) target/core/rs_runtime.c tests/c/test_runtime.c -lm -o $(BUILD)/test_runtime

# The pump simulator drives the generated occlusion_alarm monitor in-process.
$(BUILD)/test_pumpsim: gen target/core/pumpsim/pumpsim.c target/core/pumpsim/pumpsim.h tests/c/test_pumpsim.c
	$(CC) $(CFLAGS_MAC) target/core/pumpsim/pumpsim.c tests/c/test_pumpsim.c $(BUILD)/gen/rs_occlusion_alarm.c -lm -o $(BUILD)/test_pumpsim

test-c: $(BUILD)/test_runtime $(BUILD)/test_pumpsim
	./$(BUILD)/test_runtime
	./$(BUILD)/test_pumpsim

# The generated monitors, one per rule file, plus the rule table.
RULE_FILES := $(wildcard rules/*.json)
gen: node_modules/.package-lock.json
	node --no-warnings host/rulesmith/src/cli.ts emit $(RULE_FILES) --out $(BUILD)/gen

# QNX cross-build. qcc comes from the SDP 8.0 environment (qnxsdp-env.bat).
QCC        ?= qcc
QNX_TARGET_FLAGS := -Vgcc_ntox86_64 -std=gnu11 -Wall -Wextra -Werror -O2 -ffp-contract=off -Itarget/core
GEN_SRC    = $(wildcard $(BUILD)/gen/*.c)
qnx: gen
	@command -v $(QCC) >/dev/null 2>&1 || { echo "qcc not found: load the QNX SDP 8.0 environment first (docs/windows-runbook.md)"; exit 1; }
	mkdir -p $(BUILD)/qnx
	$(QCC) $(QNX_TARGET_FLAGS) target/qnx/rs_resmgr.c target/qnx/rs_qnx_platform.c target/core/rs_runtime.c $(GEN_SRC) -lm -lslog2 -o $(BUILD)/qnx/rulesmithd
	$(QCC) $(QNX_TARGET_FLAGS) target/qnx/pumpsim_main.c target/core/pumpsim/pumpsim.c -lm -o $(BUILD)/qnx/pumpsim
	$(QCC) $(QNX_TARGET_FLAGS) target/qnx/rswatch.c -o $(BUILD)/qnx/rswatch

# The host C tests, built for QNX. Run them on the guest (scripts/qnx/deploy.sh).
qnx-test: gen
	mkdir -p $(BUILD)/qnx
	$(QCC) $(QNX_TARGET_FLAGS) target/core/rs_runtime.c tests/c/test_runtime.c -lm -o $(BUILD)/qnx/test_runtime
	$(QCC) $(QNX_TARGET_FLAGS) target/core/pumpsim/pumpsim.c tests/c/test_pumpsim.c $(BUILD)/gen/rs_occlusion_alarm.c -lm -o $(BUILD)/qnx/test_pumpsim

# The demo rule: a real requirement (OpenPCA R7.2.0(5), sentence t16 of the
# second translation check) drafted by the model. The saved reply is replayed;
# nothing calls the model. rulesmithd-demo serves it next to the three rules.
DEMO          := $(BUILD)/demo
DEMO_SENTENCE := A downstream occlusion alarm shall be triggered if the pump senses a downstream (patient side) occlusion exceeding Pdo = 10 psi.
DEMO_RULE     := $(DEMO)/downstream_occlusion_alarm.json
DEMO_SENTENCE2 := If the pump gets overheated to more than Tpoh = 55 C, the pump shall issue an pump overheated alarm.
DEMO_RULE2    := $(DEMO)/pump_overheat_alarm.json
qnx-demo: node_modules/.package-lock.json
	RULESMITH_AI=fixture node --no-warnings host/rulesmith/src/cli.ts translate "$(DEMO_SENTENCE)" --prompt translate.v2.md --fixtures evidence/translation-check-v2-replies --out $(DEMO_RULE)
	RULESMITH_AI=fixture node --no-warnings host/rulesmith/src/cli.ts translate "$(DEMO_SENTENCE2)" --prompt translate.v2.md --fixtures evidence/translation-check-v2-replies --out $(DEMO_RULE2)
	rm -rf $(DEMO)/gen
	node --no-warnings host/rulesmith/src/cli.ts emit $(RULE_FILES) $(DEMO_RULE) $(DEMO_RULE2) --out $(DEMO)/gen
	mkdir -p $(BUILD)/qnx
	$(QCC) $(QNX_TARGET_FLAGS) target/qnx/rs_resmgr.c target/qnx/rs_qnx_platform.c target/core/rs_runtime.c $(DEMO)/gen/*.c -lm -lslog2 -o $(BUILD)/qnx/rulesmithd-demo

qnx-equiv: node_modules/.package-lock.json
	node --no-warnings tests/ts/qnx_equiv.ts

clean:
	rm -rf build
