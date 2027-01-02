#!/usr/bin/env python3
"""Jan 2, 2027 tracker update: the January release is live (Firebase + Vercel), AW-44 and AW-31 verified on live,
AW-52 Done, and the new AW-58 (Trending endless scroll, preview only). Run once."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from issue_comments_lib import load, save, add_comment, issue

AT = '2027-01-02T15:10:00+01:00'
d = load()
if 'AW-58' in {i['id'] for i in d['issues']}:
    sys.exit('already applied')


def move(iid, to, note):
    i = issue(d, iid)
    if i['status'] != to:
        i['history'].append({'at': AT, 'from': i['status'], 'to': to, 'note': note})
        i['status'] = to
    i['updated'] = AT
    return i


def tick(i, *prefixes):
    for c in i['checklist']:
        if any(c['text'].startswith(p) for p in prefixes):
            c['done'] = True


def say(iid, text):
    add_comment(d, iid, text, author='Charlie', at=AT)


# AW-44
i = move('AW-44', 'Done', 'Verified on live altarword.com after the Jan 2 deploy')
tick(i, 'Check on live')
say('AW-44', '**Verified on live (Jan 2).** After the Vercel deploy `dpl_BFpLwAVYiUqeXcg5eS9cEZba7ysi` the home page '
    '"Owner dashboard" link points at `/dashboard.html`, and `/dashboard`, `/agents` and `/tutorials` all open the right view on '
    'altarword.com (no not-found page), signed in and signed out, phone and desktop, light and dark: 48 page loads, 0 not-found, '
    '0 sideways scrolling. Screenshots: `/home/sprite/jan2-live/shots`.')

# AW-31
move('AW-31', 'Done', 'Verified on live after the Jan 2 deploy')
say('AW-31', '**Verified on live (Jan 2).** With the strip paused at its start on altarword.com/packs, the first logo starts '
    '22px in, right where the fixed 22px edge fade ends, at full opacity. The live CSS carries the AW-31 rule. '
    'Screenshot: `jan2-live/shots/live-aw31-works-with.png`.')

# AW-52
i = move('AW-52', 'Done', 'Released Jan 2: Firebase (AltarWord only) and Vercel; live checks passed')
tick(i, 'Owner approves', 'Batch 0', 'Preview checks', 'Owner yes', 'Deploy Vercel', 'Live checks', 'Tracker')
say('AW-52', '''**Released Jan 2, 2027, after your yes.**
- **GitHub:** main and `tracker/linear-issues` were already at ca5f33c; nothing local was waiting. This tracker record is the only new commit on main.
- **Backup first:** `release-backup-20270102-full-deploy`: repo bundle, a fresh full export of the main database, the live Firestore and Storage rules of every database and bucket, the live indexes, the functions list, server settings and the hosting release list.
- **Diff before deploy:** Firestore rules, Storage rules and indexes in the repo were the same text as live, and the functions code was the Dec 30 code, so the Firebase deploy re-published the same rules (new version numbers, same content) and redeployed the same code.
- **Firebase deploy, AltarWord only:** `firebase deploy --only functions:alterwords-functions,firestore:rules,firestore:indexes,storage`. 16 AltarWord functions updated, none created or deleted. Studio's three functions (`studioNotificationSender`, `studioWorkspaceApi`, `studioRetentionSweep`) and the rules of `ginjah-studiobase`, `ginjah-xbase`, `alliance-cosmic` and the Studio bucket were not touched. Firebase Hosting was not deployed: altarword.com is served by Vercel and the Firebase site is only used for the preview channel.
- **Vercel:** `vercel deploy --prod --yes` from the clean copy of ca5f33c (checked file-by-file against `git archive ca5f33c`): `dpl_BFpLwAVYiUqeXcg5eS9cEZba7ysi`, aliased to altarword.com.
- **Live checks:** 48 page loads (signed out 8 pages, signed in 4, phone and desktop, light and dark): 0 not-found, 0 sideways scrolling. Like 1 to 2 to 1 and a [TEST] comment shown. MCP with the existing AlterWords key: `whoami` active, no key rotation needed.
- **Test data removed:** the [TEST] comment, the test like, the test account and its owner record, 42 rate-limit records and the App Check test token. The post's reply count was put back to 0. Its like count is now 3 because two real visitors liked it during the check.
- **Rollback:** Vercel `vercel rollback dpl_8R3Rs1dwxE4eg5n9iyr5KESNgRWA`. Firebase: rules back to the saved files in the backup (same text as now), functions were the same code as before, so there is nothing to undo; if ever needed, redeploy `functions/` from the backup's repo bundle with the same `--only` target.''')

# AW-58
d['issues'].append({
    'id': 'AW-58', 'type': 'Feature', 'title': 'Trending page: endless scroll, no advert, footer or sections under the feed',
    'area': 'Site', 'priority': 'Medium', 'status': 'Review', 'release': 'B · Ships with the next deploy',
    'created': AT, 'updated': AT, 'labels': ['trending', 'feed', 'preview only'],
    'links': ['branch feature/aw-58-trending-endless-scroll (commit 96df8a0, local, not pushed)',
              'https://ginjah-x--packs-preview-jjlrwdj3.web.app', 'tests/preview/trending-endless-scroll-check.mjs',
              '/home/sprite/jan2-trending-preview'],
    'checklist': [
        {'text': 'Replace "See more" with endless scroll (sentinel + skeletons)', 'done': True},
        {'text': 'One load at a time, no duplicate posts', 'done': True},
        {'text': 'Add only the new posts on each load (no full redraw)', 'done': True},
        {'text': 'Clean end state', 'done': True},
        {'text': 'Hide the advert line, dark and effect sections and footer on Trending only', 'done': True},
        {'text': 'Home, Tutorial and About unchanged', 'done': True},
        {'text': 'Preview check: phone and desktop, light and dark', 'done': True},
        {'text': 'Real iPhone check', 'done': False},
        {'text': 'Owner approval, then push to GitHub', 'done': False},
        {'text': 'Deploy (Vercel) and check on live', 'done': False}],
    'history': [{'at': '2027-01-02T11:42:00+01:00', 'to': 'To do', 'note': 'Requested by GinJah (voice, Jan 2)'},
                {'at': AT, 'from': 'To do', 'to': 'Review', 'note': 'Built on its own branch; on the preview only'}],
    'comments': [],
    'body': '''## What you asked for (voice, Jan 2)
On the **Trending page only**: endless scrolling like X. No "See more" button, and none of what came after it on that page: the floating advert line, the footer and the blog sections under it. You just keep scrolling inside the feed. Every other page stays as it is.

## What was built (branch `feature/aw-58-trending-endless-scroll`, commit 96df8a0, not pushed)
- **Endless scroll** (`app/js/feed/render.js`): after the last post sits a sentinel with two post skeletons. When it comes within 900px of the bottom of the feed, the next **7 posts** are added. Only one load runs at a time, and the observer is rebuilt after each load.
- **Only new posts are drawn:** each load adds the next posts under the ones already showing and binds just those. The first version redrew the whole list each time, and on desktop the slowest step grew from 76ms to 349ms by post 115. If the list changed order since it was drawn (a new post arrived), it falls back to one full redraw.
- **End state:** "You're all caught up" under the last post.
- **Trending page only** (`app/js/app/router.js`, `app/css/feed/loading.css`): while Trending shows, `body` gets `aw-view-trending`, which hides the advert line (`.advert-ticker-bar`), the dark and effect sections (`#darkSection`, `#effectLayer`) and the footer (`#appFooter`). Home, Tutorial and About remove the class, so they keep all of it.
- **Videos** (`app/js/feed/video-players.js`): a video that already has its player keeps it when more posts are added, so taps don't toggle twice.
- Cache version numbers raised on every changed file and the files that import them.
- The old "See more" styles were removed. "See more" on long posts and comments is a different control and is unchanged.

## Checked on the preview (Confirmed)
`tests/preview/trending-endless-scroll-check.mjs`, phone (iPhone 13 test browser) and desktop, light and dark, read-only:
- Posts grew 7, 14, 28 ... 112, 115 with **no duplicate posts** in any of the 4 runs, and nothing more loaded after the end.
- "You're all caught up" showed at 115 posts (all posts).
- On Trending: no "See more" button, advert line, dark or effect section or footer, and the page itself doesn't scroll (only the feed does).
- About and Tutorial still show the advert line and footer.
- Lag: each scroll step took about 0.7s in the test, including its fixed 0.7s wait. Desktop main-thread tasks over 50ms went from 22 per run (up to 349ms) to 6 per run (one of 234 to 252ms, the rest under 100ms). Phone light had a few slower steps (up to about 3s) near the end, which phone dark didn't, so I think that was the test browser loading videos, not the feed.
- Page errors: 0 on desktop. The phone test browser showed the same 2 background connection messages that live altarword.com shows today.

## Unconfirmed
- A real iPhone.
- Behaviour when a new post arrives while you are deep in the feed: it falls back to one full redraw that keeps your place. This is written in the code but wasn't tested with a real new post.

## Release
Not pushed to GitHub and not on live. Waiting for your approval.''',
})
say('AW-58', 'Built Jan 2 on its own branch and put on the preview only. See the write-up for what changed and the checks. Not pushed, not live; waiting for your approval.')

d['updated'] = AT
d['howToUpdate'] = d['howToUpdate'].replace('(next: AW-52)', '(next: AW-59)')
save(d)
print('ok')
