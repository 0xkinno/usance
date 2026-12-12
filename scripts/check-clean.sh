#!/usr/bin/env bash
# Fails when a committed file contains a word from the private banned list.
#
# The list is not stored in the repository. Locally it is read from
# reference/banned-words.txt, in CI from the BANNED_WORDS environment variable
# (one word per line). Without either, the check falls back to scripts/banned.sha256,
# which holds only SHA-256 hashes of lowercase words, so it still works in a clean clone
# without revealing what it looks for.
set -euo pipefail
cd "$(dirname "$0")/.."
exec python3 -I - "$@" <<'PY'
import hashlib, os, re, subprocess, sys

words = set()
if os.environ.get("BANNED_WORDS"):
    words = {w.strip().lower() for w in os.environ["BANNED_WORDS"].splitlines() if w.strip()}
elif os.path.exists("reference/banned-words.txt"):
    words = {w.strip().lower() for w in open("reference/banned-words.txt", encoding="utf8") if w.strip()}
hashes = {h.strip() for h in open("scripts/banned.sha256", encoding="utf8") if h.strip()}

files = subprocess.check_output(["git", "ls-files", "-co", "--exclude-standard"], text=True).split("\n")
skip_ext = (".png", ".jpg", ".jpeg", ".webp", ".woff", ".woff2", ".pdf", ".webm", ".mp4", ".ico", ".lock", ".gif")
skip = {"scripts/banned.sha256", "scripts/check-clean.sh", "package-lock.json", "off-chain/package-lock.json", "frontend/package-lock.json"}
tok = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]*")
bad = 0
for f in files:
    if not f or f in skip or f.endswith(skip_ext) or not os.path.isfile(f) or f.startswith("reference/"):
        continue
    try:
        text = open(f, encoding="utf8").read()
    except (UnicodeDecodeError, OSError):
        continue
    for n, line in enumerate(text.split("\n"), 1):
        for m in tok.finditer(line):
            t = m.group(0).lower()
            if t in words or hashlib.sha256(t.encode()).hexdigest() in hashes:
                print(f"{f}:{n}: banned word")
                bad += 1
if bad:
    sys.exit(f"check-clean: {bad} hit(s)")
print("check-clean: ok")
PY
