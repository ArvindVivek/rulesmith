# Rulesmith build.
#   make test   every Mac-side check: TypeScript types, TS tests (including the
#               comparison against RTAMT and the generated C against the
#               streaming monitor), Python oracle tests, C runtime and pump
#               simulator tests.
#   make gen    write the C monitors for rules/*.json into build/gen.
#   make qnx    cross-build the QNX target (Windows host with the QNX SDP 8.0
#               environment loaded; see docs/windows-runbook.md).
# Paths stay relative: the checkout path contains spaces.

PYTHON_BOOT ?= python3.12
VENV        := .venv
PY          := $(VENV)/bin/python
RTAMT_STAMP := $(VENV)/.rtamt-0.4.10
CC          ?= cc
CFLAGS_MAC  := -std=c11 -Wall -Wextra -Werror -O2 -ffp-contract=off -Itarget/core
BUILD       := build

.PHONY: test typecheck test-ts test-py test-c diff-full gen qnx clean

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

clean:
	rm -rf build
