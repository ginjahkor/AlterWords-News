#!/usr/bin/env python3
"""Dec 31, 2026 tracker update: GitHub push (AW-42), new issues AW-43..AW-50, Linear links. Run once."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from issue_comments_lib import load, save, add_comment, issue

AT = '2026-12-31T05:50:00+01:00'
d = load()
ids = {i['id'] for i in d['issues']}
if 'AW-42' in ids:
    sys.exit('already applied')

LIN = 'https://linear.app/altarword/issue/'

def new(iid, type_, title, area, prio, status, body, checklist, links=(), labels=(), note='Created'):
    d['issues'].append({
        'id': iid, 'type': type_, 'title': title, 'area': area, 'priority': prio, 'status': status,
        'release': 'Packs v1', 'created': AT, 'updated': AT, 'labels': list(labels), 'links': list(links),
        'checklist': [{'text': t, 'done': dn} for t, dn in checklist],
        'history': [{'at': AT, 'to': status, 'note': note}], 'comments': [], 'body': body})

def move(iid, to, note):
    i = issue(d, iid)
    if i['status'] != to:
        i['history'].append({'at': AT, 'from': i['status'], 'to': to, 'note': note})
        i['status'] = to
    i['updated'] = AT

# ---------- AW-42: the push ----------
new('AW-42', 'Release', 'Dec 31: push everything to GitHub (branch and main)', 'Release', 'High', 'Done', '''## What was done (all confirmed)
- **Backup first:** `/home/sprite/release-backup-20261231-github-push/` holds a git bundle of every branch (verified with `git bundle verify`), a tar of the working tree without node_modules, and `SHAS.txt` with the starting SHAs.
- **Checks:** working tree clean; `git fetch` showed GitHub main still at `45d92c1` and every commit on it is in our branch (ancestor check passed).
- **Secret scan** of the 7 commits (`45d92c1..453f6f1`, 54 files): no OpenRouter, Gemini, GitHub, Vercel, Stripe or private keys. The only key-shaped text is the public Firebase web config key in `app/firebase-config.json`, which is already on main and is public by design. `functions/.env.ginjah-x` holds switches only (no secrets); its one change adds the preview address. No `.env`, `.openrouter.key` or service-account file is tracked.
- **Tests, with emulators, on a quiet machine:** packs + products folders 52 of 52 passed; functions folder + keys-rotation 72 of 72 passed. Emulators stopped afterwards; `functions/.env.local` came back unchanged (md5 checked).
- **Does main auto-deploy to Vercel? No.** `vercel project inspect alterwords-news` says Git Repository: Not connected. GitHub shows no Vercel statuses, checks, deployments or webhooks on the last 30 main commits, and no Vercel status appeared on the branch after it was pushed.
- **Pushed (normal push, never force):**
  - 5:27 AM WAT: new branch `tracker/linear-issues` at `453f6f1`.
  - 5:29 AM WAT: `main` fast-forwarded `45d92c1..453f6f1`.
  - The tracker update for this push is a later commit on top, pushed the same way.
- **Nothing went live:** altarword.com still serves the Dec 27 site (`packs-page.js?v=8`); Vercel production is still `dpl_8R3Rs1dwxE4eg5n9iyr5KESNgRWA` from Dec 27, 20:56 UTC.

## How to undo
- **GitHub main** (only if needed; never force): `git revert --no-edit 45d92c1..<new main>` then a normal push. The branch can simply stay.
- **If a force reset were ever chosen instead**, it needs the owner's explicit yes: the old main is `45d92c1`, also in the bundle.
- Vercel and Firebase did not change in this step, so nothing to undo there.
''', [('Backup (bundle + tar + SHAs)', True), ('Fetch + ancestor check', True), ('Secret scan', True), ('Targeted tests', True), ('Vercel auto-deploy check', True), ('Push branch', True), ('Fast-forward main', True), ('Tracker + runbook updated and pushed', True)],
    links=['/home/sprite/release-backup-20261231-github-push/SHAS.txt', 'https://github.com/ginjahkor/AlterWords-News/tree/tracker/linear-issues'])

# ---------- AW-43: preview sign-in ----------
new('AW-43', 'Test', 'Preview sign-in is per site address: test the preview signed in', 'Testing', 'Medium', 'To do', '''## What happens
Signing in is saved per site address. Being signed in on altarword.com does not sign you in on the preview link (`ginjah-x--packs-preview-jjlrwdj3.web.app`). Signed out, the preview hides signed-in-only entries such as Packs and Dashboard, so it can look older or emptier than live.

## Why it matters
This is one likely reason the preview looked out of date on Dec 31. Release checks done signed out miss everything an owner sees.

## Rule (added to the runbook)
Every preview check is done twice: signed out, and signed in with the test account (or the owner signing in on the preview). Screenshots say which.

## Status
- Confirmed: sign-in is stored per address (browser rule).
- Unconfirmed: that this was the exact cause of what the owner saw.
''', [('Rule written in the runbook', True), ('Next preview check done signed in and signed out', False)])

# ---------- AW-44: clean links ----------
new('AW-44', 'Bug', 'Home page "Owner dashboard" link goes to /dashboard, which is a 404', 'Site', 'Medium', 'To do', '''## What happens (confirmed Dec 31, curl)
- `/dashboard`, `/agents` and `/tutorials` (without `.html`) are **404 on both live and the preview**. They looked different only because the 404 page differs: Vercel shows a plain redirect/404, Firebase Hosting shows its own "Page Not Found" page.
- Both sites have `cleanUrls: false` (`vercel.json:56`, `firebase.json:53`), so a link without `.html` only works if a rewrite exists.
- **Real bug found:** the home page rail link "Owner dashboard" uses `href="/dashboard"` (`app/index.html:165`), so it opens a 404 on live.
- `app/js/shared/back.js:89` only reads `/dashboard` as a path prefix; it does not link to it.

## Fix (not done; needs a site release)
Change the link to `/dashboard.html`, or add rewrites for `/dashboard`, `/agents`, `/tutorials` in both `vercel.json` and `firebase.json`. Then check every page for other links without `.html`.

## Status
Logged only. No code changed.
''', [('Cause found', True), ('Fix the link or add rewrites', False), ('Search all pages for other .html-less links', False), ('Check on live after the next site release', False)], links=['app/index.html:165', 'vercel.json:56', 'firebase.json:53'])

# ---------- AW-45: Vercel CLI ----------
new('AW-45', 'Task', 'Vercel CLI sign-in on the workspace looked expired; deploy list now checked', 'Release', 'Low', 'Done', '''## What happened
On the morning of Dec 31 the saved Vercel sign-in looked expired, so the deploy list couldn't be read. Re-checked at about 5:40 AM WAT with the current Vercel CLI (69.12.0): it signed in as **ginjahworld** using the saved refresh token. The saved token runs until 12:30 PM UTC today and refreshes itself on use.

## What the deploy list shows (confirmed, read-only)
- altarword.com production: `dpl_8R3Rs1dwxE4eg5n9iyr5KESNgRWA`, made Dec 27 20:56 UTC by ginjahworld. That is the Packs v1 release. **No one deployed to live after it**, so the "live deployed outside GitHub" idea from Dec 31 is ruled out.
- Git Repository: Not connected for alterwords-news, alterstudio and altarstudio-vapi-followup (see AW-49 / Linear ALT-27).

## If it expires again
Run `npx vercel@latest whoami`. If it asks to sign in, the owner signs in once in the live view.
''', [('Sign-in checked', True), ('Deploy list read', True)])

# ---------- AW-46: workspace cleanup ----------
new('AW-46', 'Task', 'Workspace cleanup plan (nothing deleted until approved)', 'Release', 'Medium', 'Review', '''## What this is
A plan to tidy `/home/sprite` (about 235 items). Each group is marked Keep, Archive or Delete, with its size, date, reason and whether anything in `alterwords-build` points to it. **Nothing has been moved or deleted.**

## Rules
- Every app code folder (alterwords-build, altarword-studio and any other repo) is Keep: read-only.
- Jerry is left untouched.
- The newest release backups with rollback steps stay: 20261227-packs-v1, 20261230-server, 20261231-github-push.
- Sensitive files (auth and database exports, the exposed key file) are named separately with where they should go.

## Waiting for
The owner's approval of the plan page (`altarword-workspace-cleanup-plan.html`).
''', [('Inventory with sizes and dates', True), ('Reference check against alterwords-build', True), ('Plan page sent', True), ('Owner approval', False), ('Archive made and checked before any delete', False)])

# ---------- Shared issues (also in Linear) ----------
new('AW-47', 'Task', 'Shared ginjah-x: deploy guard rails between AltarWord and Studio', 'Security', 'High', 'To do', '''## Shared with Studio: Linear [ALT-25](''' + LIN + '''ALT-25)

## Confirmed (Dec 31, read-only)
- Functions are split by codebase: AltarWord `alterwords-functions` (`functions/`), Studio `alterstudio-functions` (`studio-functions/`).
- AltarWord rules go to the `(default)` database; Studio's to `ginjah-studiobase`.
- Studio targets its own bucket (`ginjah-studio-assets`); AltarWord's `storage.rules` has no target (default bucket).
- Both `.firebaserc` files default to `ginjah-x` (no staging project).

## Fix
Only `--only` deploys from either repo; the same rule in both runbooks; back up and list functions before every deploy. Decide later on a staging project.
''', [('Rule in AltarWord runbook', True), ('Rule in Studio notes (Antigravity / owner)', False), ('Staging decision', False)], labels=['shared', 'linear'], links=[LIN + 'ALT-25'])

new('AW-48', 'Task', 'Delete protection and point-in-time recovery are off on all four databases', 'Security', 'High', 'To do', '''## Shared with Studio: Linear [ALT-26](''' + LIN + '''ALT-26)

## Confirmed (Dec 31, `firebase firestore:databases:get`)
`(default)` (AltarWord), `ginjah-studiobase` (Studio), `ginjah-xbase` and `alliance-cosmic` (owners unknown): delete protection DISABLED and point-in-time recovery DISABLED on all four.

## Fix (needs the owner's yes; live setting)
Turn on delete protection for `(default)` and `ginjah-studiobase`; decide on PITR after a cost check; find out what the other two hold.
''', [('Owner approval', False), ('Delete protection on', False), ('PITR decision', False), ('Identify ginjah-xbase and alliance-cosmic', False)], labels=['shared', 'linear', 'needs you'], links=[LIN + 'ALT-26'])

new('AW-49', 'Task', 'Vercel projects are not linked to GitHub; the Vapi bridge code has no repo', 'Release', 'Medium', 'To do', '''## Shared with Studio: Linear [ALT-27](''' + LIN + '''ALT-27)

## Confirmed (Dec 31, `vercel project inspect`)
alterwords-news, alterstudio and altarstudio-vapi-followup: Git Repository Not connected. Releases are manual CLI deploys, so a GitHub push never deploys (good for safety). The Vapi bridge source was not found in any GitHub repo.

## Fix
Confirm where the Vapi bridge source lives; if nowhere else, put it in a private repo without secrets. Keep auto-deploy off unless the owner chooses it.
''', [('Source location confirmed', False), ('Private repo for the Vapi bridge', False)], labels=['shared', 'linear'], links=[LIN + 'ALT-27'])

new('AW-50', 'Task', 'Shared sign-in pool: one user base and one sign-in domain list for both apps', 'Security', 'Medium', 'To do', '''## Shared with Studio: Linear [ALT-28](''' + LIN + '''ALT-28)

## Confirmed
The Dec 30 backup (`release-backup-20261230-server/auth-config-before.json`) lists one set of sign-in domains for the whole project, Studio's and AltarWord's together, including the AltarWord preview `ginjah-x--packs-preview-jjlrwdj3.web.app`.

## Unconfirmed
Today's live list (permission denied when read on Dec 31).

## Fix
Remove each preview address when its preview ends; note any sign-in setting change on ALT-28; decide whether Studio's terms say it is the same account.
''', [('Remove the preview domain at preview cleanup', False), ('Shared-account wording decided', False)], labels=['shared', 'linear'], links=[LIN + 'ALT-28'])

# ---------- existing issues ----------
a10 = issue(d, 'AW-10')
if 'shared' not in a10['labels']:
    a10['labels'] += ['shared', 'linear']
a10['links'].append(LIN + 'ALT-29')
a10['updated'] = AT

a41 = issue(d, 'AW-41')
for c in a41['checklist']:
    if c['text'].startswith('GitHub push'):
        c['done'] = True
a41['updated'] = AT

save(d, AT)

C = {
 'AW-42': 'Pushed. Branch `tracker/linear-issues` at `453f6f1` (5:27 AM WAT) and main `45d92c1..453f6f1` (5:29 AM WAT), normal pushes. Secret scan clean, targeted tests 124 of 124, backup in `release-backup-20261231-github-push`. Vercel is not linked to GitHub, so nothing went live: altarword.com is still the Dec 27 site.',
 'AW-41': 'GitHub push ticked: done on Dec 31 (see AW-42). The Vercel production deploy is still waiting for your yes.',
 'AW-10': 'Also logged in Linear as [ALT-29](' + LIN + 'ALT-29), in Backlog there too, because the secrets live in the shared ginjah-x project. Studio\'s code does not use them (checked Dec 31).',
 'AW-43': 'Logged from the Dec 31 preview question. The runbook now says: check every preview signed in and signed out.',
 'AW-44': 'Found while checking: the 404s happen on both sites, and the home page\'s "Owner dashboard" link points at /dashboard, so it is broken on live. Not fixed yet; needs a site release.',
 'AW-45': 'Rechecked: the Vercel CLI works again and the deploy list shows production is still the Dec 27 release. Nobody deployed outside GitHub.',
 'AW-46': 'Plan page made and sent. Nothing moved or deleted; waiting for your yes.',
 'AW-47': 'Created with Linear [ALT-25](' + LIN + 'ALT-25).',
 'AW-48': 'Created with Linear [ALT-26](' + LIN + 'ALT-26). Changing it is a live setting, so it waits for your yes.',
 'AW-49': 'Created with Linear [ALT-27](' + LIN + 'ALT-27).',
 'AW-50': 'Created with Linear [ALT-28](' + LIN + 'ALT-28).',
}
d = load()
for k, v in C.items():
    add_comment(d, k, v, author='Charlie', at=AT)
d['howToUpdate'] = d['howToUpdate'].replace('(next: AW-37)', '(next: AW-51)')
save(d, AT)
print('ok', len(d['issues']))
