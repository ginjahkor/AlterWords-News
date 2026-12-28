#!/usr/bin/env python3
"""One-off (Dec 28, 2026): give every issue one Charlie comment that sums up where it stands.
Only facts already in each issue's write-up and history. Safe to rerun: skips issues that already have the seed comment."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from issue_comments_lib import load, save, add_comment

AT = '2026-12-28T12:00:00+01:00'
C = {
 'AW-1': 'Done. The full backup `release-backup-20261227-packs-v1` (91 collections, 45 pack files, rules, settings and the Vercel version) finished before the cleanup ran. On Dec 27 late I added the 92 leftover read-log rows to it as well (AW-32).',
 'AW-2': 'Done. The cleanup removed 229 documents and 45 files on Dec 27, then Jerry (AW-7) and 92 leftover read-log rows (AW-32) went later that night. Every Packs collection on live is empty, and nothing outside Packs was touched.',
 'AW-3': 'Done. Run 4 passed 284 of 288. Three misses were test-setup problems that passed on rerun (AW-25, AW-26); the fourth is the stale notice test (AW-30).',
 'AW-4': 'Done. Rules, indexes, `mcp`, `packsApi`, `packsWorker`, `ownerApi` and the like, comment and share functions are deployed. Packs and the public gallery are on, likeness packs are off. The link base was fixed and redeployed (AW-27).',
 'AW-5': 'Done. altarword.com serves the new site and alterwords.online still forwards. Live checks passed 52 of 53; the one miss was the scripted like (AW-24). The live MCP round trip worked and the temporary pack was deleted.',
 'AW-6': 'Done. GitHub main is at `45d92c1`. The rollback steps are in the write-up. The tracker work since then (branch `tracker/linear-issues`) is local only.',
 'AW-7': 'Done. You confirmed Jerry wasn\'t yours. He was on the demo account with no pictures, files or agent, so I deleted the pack and its one log row. 0 packs left on live.',
 'AW-8': 'Waiting on you. Nothing here has been tried on your actual iPhone yet: like and unlike, a comment, no zoom on the comment box, and the chat bar above the keyboard. A real desktop browser on live did like 1 to 2 and back.',
 'AW-9': 'To do. Correction from Dec 27: the consent recording isn\'t built yet (the setting\'s note says "Not built yet"). It has to be built and tested on a real phone before `PACKS_LIKENESS_ENABLED` goes on.',
 'AW-10': 'Urgent and still open. The OpenRouter and Gemini keys pasted in chat should be treated as exposed. Make new keys, set them as server secrets, redeploy `packsWorker`, make one sheet to check, then delete the old keys.',
 'AW-11': 'To do. Seen on Dec 25 preview sheets; a later sheet that day faced the right ways. The cause is unconfirmed. Plan: count misses on the next 10 turnarounds and change the prompt if 2 or more miss.',
 'AW-12': 'To do, small. `signInFirst()` in `mine.js` builds the "Sign in first" screen without the shared back button, and the editor uses the same function. Not started.',
 'AW-13': 'Backlog. We agreed on Dec 25 to keep `/pk/<id>` as the link that never changes and add readable aliases for public packs later.',
 'AW-14': 'Backlog. You asked for this on Dec 25: a product page for each user and agent, with shareable links. Nothing is built yet; the write-up has the proposed shape.',
 'AW-15': 'Backlog, deferred past v1. Packs and products have no price fields yet, and the payment provider is still unknown.',
 'AW-16': 'Backlog. Picked on Dec 26 as the strongest V2 feature. None of the six model recipes is started.',
 'AW-17': 'Backlog, V2. `location`, `prop` and `scene` are already reserved pack types in the server; nothing else is built.',
 'AW-18': 'Backlog, V2. Not started.',
 'AW-19': 'Backlog, V2. Builds on the v1.1 consent recording in AW-9, which isn\'t built yet.',
 'AW-20': 'Backlog, V2. Depends on payments (AW-15). Not started.',
 'AW-21': 'Backlog, V2. The raw read log already exists (`pack_reads`); there\'s no page that shows it to owners yet.',
 'AW-22': 'Backlog, V2. Packs already count voice and audio items, but nothing makes a voice yet, and neither provider has been tested.',
 'AW-23': 'Backlog, V2. Packs already take 3D assets with a viewer; rendering turnarounds from them isn\'t built.',
 'AW-24': 'Backlog. Found in the Dec 27 live checks: the scripted like gets 401 because its browser has no App Check token. Real browsers work.',
 'AW-25': 'To do. Two wake tests call port 15001 while the emulator runs on 5001. They passed when pointed at the right port during the release run. The fix isn\'t committed yet.',
 'AW-26': 'To do. The local test setting was missing `/codeload`; with it, the GitHub-import test passed 5 of 5. The checked-in example settings file isn\'t written yet.',
 'AW-27': 'Done. The link base was still the preview address. It\'s altarword.com now, redeployed, and the live MCP returns `altarword.com/pk/` links.',
 'AW-28': 'In review: watching. Since Dec 21 the MCP refuses unknown argument names, as planned. Next: look over a week of refusals and tell any agent that breaks.',
 'AW-29': 'To do on Feb 1, 2027. The code already stops sending `untrusted` after Jan 31; then the setting, code and tests get removed.',
 'AW-30': 'To do. The one real failure in the full suite: the test expects a notice that expired on Dec 14 by design. The test needs updating.',
 'AW-31': 'To do. Seen in live screenshots. Likely the strip\'s edge fade sitting over the first chip; the proposed fix is to fade only the side that has more to scroll to. Not started.',
 'AW-32': 'Done. 92 read-log rows under 5 packs that no longer exist were backed up and deleted. The cleanup script now lists missing parent documents, so it would catch these next time.',
 'AW-33': 'Done. Preview only: the Firebase preview didn\'t forward `/api` calls. Fixed on Dec 25, and live was confirmed unaffected. The preview is deleted now.',
 'AW-34': 'Done and live. One model call per sheet, about $0.07 each across 10 logged sheets; pick 1 to 6 assets, then Keep, Redo or Delete.',
 'AW-35': 'Done and live with the Dec 27 release (`9fa7015`). Still untested on a real iPhone; that check lives in AW-8.',
}

d = load()
n = 0
for i in d['issues']:
    body = C.get(i['id'])
    if not body:
        continue
    cid = 'c-seed-' + i['id'].lower()
    if any(c.get('id') == cid for c in i.get('comments', [])):
        continue
    add_comment(d, i['id'], body, author='Charlie', at=AT, cid=cid, touch=False)
    n += 1
save(d, AT)
print('seeded', n, 'comments')
missing = [i['id'] for i in d['issues'] if not i.get('comments')]
print('issues without a comment:', missing)
