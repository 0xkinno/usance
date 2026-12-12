#!/usr/bin/env bash
# Mutation check: break one rule at a time in the on-chain source and confirm the test suite
# notices. A mutation that still passes the tests would mean a rule has no test behind it.
set -u
cd "$(dirname "$0")/../on-chain"
declare -a M=(
  "lib/usance/sale.ak|expect !terms.paused|expect True|M1 pause check removed"
  "lib/usance/sale.ak|  expect listing.price > 0|  expect True|M6 zero price allowed"
  "lib/usance/sale.ak|  expect no_deed_withdrawal(deed_hash, self)|  expect True|M7 deed withdrawal allowed in a market spend"
  "lib/usance/sale.ak|>= to_seller \&\& paid_with_tag|>= 0 \&\& paid_with_tag|M4 seller payment unchecked"
  "lib/usance/issue.ak|a.total > 0|True|I1 zero totals allowed"
  "lib/usance/issue.ak|>= a.total }|>= 0 }|I7 short lock allowed"
  "lib/usance/issue.ak|d.recovery_time >= floor + grace|True|I5 recovery grace removed"
  "lib/usance/issue.ak|d.start_time < d.end_time|True|I2 start not before end"
)
fail=0
for m in "${M[@]}"; do
  IFS='|' read -r file from to name <<<"$m"
  cp "$file" "$file.orig"
  python3 - "$file" "$from" "$to" <<'PY'
import sys
p, a, b = sys.argv[1:4]
s = open(p).read()
b = b.replace("\\&", "&"); a = a.replace("\\&", "&")
if a not in s:
    print("MISSING", a); sys.exit(3)
open(p, "w").write(s.replace(a, b, 1))
PY
  rc=$?
  if [ $rc -ne 0 ]; then mv "$file.orig" "$file"; echo "SKIP  $name (pattern not found)"; fail=1; continue; fi
  if aiken check >/dev/null 2>&1; then echo "SURVIVED  $name"; fail=1; else echo "killed    $name"; fi
  mv "$file.orig" "$file"
done
git -C .. diff --quiet -- on-chain/lib || { echo "source not restored"; exit 2; }
exit $fail
