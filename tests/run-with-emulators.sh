#!/usr/bin/env bash
# Run test files against fresh emulators (project demo-alterwords, made-up data only). AW-25.
#   tests/run-with-emulators.sh wake/wake-check.test.mjs wake/wake-flow.test.mjs
#   tests/run-with-emulators.sh            # the whole suite (npm test)
# Ports come from firebase.json (tests/helpers/ports.mjs reads the same file).
# Test settings come from tests/emulator.env; functions/.env.local is restored on exit, even on failure.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
local_env="$root/functions/.env.local"
backup="$(mktemp /tmp/env.local.before-tests.XXXXXX)"
# AW-26: a fresh checkout has no functions/.env.local (it is git-ignored). Start from an empty one and remove it
# again afterwards, so the checked-in tests/emulator.env alone is enough and nobody edits settings by hand.
had_local=1
[ -f "$local_env" ] || { had_local=0; : > "$local_env"; }
cp "$local_env" "$backup"
restore() { if [ "$had_local" = 1 ]; then cp "$backup" "$local_env"; else rm -f "$local_env"; fi; rm -f "$backup"; }
trap restore EXIT

# Overlay: keep every line of .env.local whose name tests/emulator.env does not set, then add the test values.
python3 - "$backup" "$root/tests/emulator.env" "$local_env" <<'PY'
import sys
base, over, out = sys.argv[1:]
def pairs(p):
    d = {}
    for l in open(p):
        l = l.strip()
        if l and not l.startswith('#') and '=' in l:
            k, v = l.split('=', 1); d[k] = v
    return d
o = pairs(over)
# Pack file links and upload URLs go straight to the packsApi function in the emulator: the test runs have no
# site server in front to forward /packs-api (that was why "links: one, a set, by tag, all" failed, Dec 30).
import json, os
fp = json.load(open(os.path.join(os.path.dirname(over), '..', 'firebase.json')))['emulators']['functions']['port']
o.setdefault('AW_PACKS_API_BASE', f'http://127.0.0.1:{fp}/demo-alterwords/africa-south1/packsApi')
kept = [l.rstrip('\n') for l in open(base) if not (l.strip() and not l.strip().startswith('#') and l.split('=', 1)[0].strip() in o)]
open(out, 'w').write('\n'.join(kept + [f'{k}={v}' for k, v in o.items()]) + '\n')
PY

if [ "$#" -gt 0 ]; then
  cmd="cd tests && node --test --test-concurrency=1 $*"
else
  cmd="cd tests && npm test"
fi
cd "$root"
firebase emulators:exec --project demo-alterwords --only functions,firestore,auth,storage "$cmd"
