#!/bin/bash
# Line up per-second event counts from a guest run with the host samples from
# hostwatch.sh, so each second with a late event can be read next to what the
# host was doing.
#
#   scripts/qnx/attribute.sh <host.csv> <end epoch> <events file>
#
# The events file has one number per line: the late events in second 1, second
# 2 and so on of the phase. The phase is placed so that its last second ends at
# <end epoch> (the host clock when the ssh call returned), which is accurate to
# a few tenths of a second, not better: the guest clock is not used. A second
# of events is shown with the host sample that covers the same second and the
# one before and after it (the "+-1 s" columns take the larger of the three).
set -u
csv="$1"; end="$2"; ev="$3"
awk -F, -v end="$end" '
  FILENAME == ARGV[1] { if ($1 ~ /^[0-9]/) { n++; ep[n] = $1; st[n] = $2; irq[n] = $3; busy[n] = $4; ld[n] = $5; g[n] = $6; v0[n] = $7; v1[n] = $8; oth[n] = $9 } ; next }
  { N++; e[N] = $1 }
  function at(t,  i, best, bd, d) {          # index of the host sample nearest to time t
    best = 0; bd = 1e9
    for (i = 1; i <= n; i++) { d = ep[i] - t; if (d < 0) d = -d; if (d < bd) { bd = d; best = i } }
    return (bd <= 1.5) ? best : 0
  }
  function mx(a, i,  m, k) { m = 0; for (k = i - 1; k <= i + 1; k++) if (k >= 1 && k <= n && a[k] > m) m = a[k]; return m }
  END {
    ev_total = 0; bad = 0; miss = 0
    printf "    second  events  | host at that second: steal irq busy%% load1 guest_cpu thread1 thread2 others_cpu | largest of +-1 s: steal guest_cpu others_cpu\n"
    for (k = 1; k <= N; k++) {
      ev_total += e[k]
      if (e[k] > 0) {
        bad++
        i = at(end - (N - k))
        if (i == 0) { miss++; printf "    %6d  %6d  | no host sample\n", k, e[k]; continue }
        printf "    %6d  %6d  | %5d %4d %5.1f %5s %9d %5d %5d %10d | %5d %9d %10d\n", k, e[k], st[i], irq[i], busy[i], ld[i], g[i], v0[i], v1[i], oth[i], mx(st, i), mx(g, i), mx(oth, i)
        sb += st[i]; gb += g[i]; ob += oth[i]; bb += busy[i]; cb++
      } else {
        i = at(end - (N - k))
        if (i) { sg += st[i]; gg += g[i]; og += oth[i]; bg += busy[i]; cg++ }
      }
    }
    printf "    seconds with a late event: %d of %d (%d events in all)%s\n", bad, N, ev_total, (miss ? sprintf("; %d without a host sample", miss) : "")
    if (cb > 0 && cg > 0)
      printf "    mean host values, seconds with a late event vs the others: steal %.1f vs %.1f; busy%% %.1f vs %.1f; rulesmith QEMU cpu %.0f vs %.0f; other QEMU cpu %.0f vs %.0f\n", sb / cb, sg / cg, bb / cb, bg / cg, gb / cb, gg / cg, ob / cb, og / cg
    else if (bad == 0)
      print "    no late event in this phase, nothing to attribute"
  }' "$csv" "$ev"
