# Day-1 probes (docs/day1-probes.md). Cross-built on the Windows host in the
# QNX SDP 8.0 shell:  make -C probes
# Paths are relative to this folder because the build path may contain spaces.

QCC    ?= qcc
CFLAGS := -Vgcc_ntox86_64 -std=gnu11 -Wall -Wextra -Werror -O2

PROBES := p3_hello p4_attach p5_timer p6_notify p7_slog p9_spin

.PHONY: all clean

all: $(addprefix build/,$(PROBES))

build/%: %.c | build
	$(QCC) $(CFLAGS) $< -o $@

# slog2_* live in libslog2.
build/p7_slog: p7_slog.c | build
	$(QCC) $(CFLAGS) $< -lslog2 -o $@

build:
	mkdir -p build

clean:
	rm -rf build
