#!/usr/bin/env python3
"""Jan 1, 2027 tracker update: cleanup done (AW-46), deployment plan (AW-52), roadmap order A-D,
duplicates merged, social posting phase (AW-37 epic + AW-53..AW-57). Run once."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from issue_comments_lib import load, save, add_comment, issue

AT = '2027-01-01T12:10:00+01:00'
d = load()
ids = {i['id'] for i in d['issues']}
if 'AW-52' in ids:
    sys.exit('already applied')

ORDER = {
    'A': 'A · Release blockers',
    'B': 'B · Ships with the next deploy',
    'C': 'C · Next build: Social v1',
    'D': 'D · Later / V2',
}


def new(iid, type_, title, area, prio, status, order, body, checklist, links=(), labels=()):
    d['issues'].append({
        'id': iid, 'type': type_, 'title': title, 'area': area, 'priority': prio, 'status': status,
        'release': ORDER[order], 'created': AT, 'updated': AT, 'labels': list(labels), 'links': list(links),
        'checklist': [{'text': t, 'done': dn} for t, dn in checklist],
        'history': [{'at': AT, 'to': status, 'note': 'Created'}], 'comments': [], 'body': body})


def move(iid, to=None, note='', prio=None, order=None, title=None, add_labels=()):
    i = issue(d, iid)
    if to and i['status'] != to:
        i['history'].append({'at': AT, 'from': i['status'], 'to': to, 'note': note})
        i['status'] = to
    if prio:
        i['priority'] = prio
    if order:
        i['release'] = ORDER[order]
    if title:
        i['title'] = title
    for l in add_labels:
        if l not in i['labels']:
            i['labels'].append(l)
    i['updated'] = AT


def say(iid, text):
    add_comment(d, iid, text, author='Charlie', at=AT)


# ---------- AW-46: cleanup done ----------
i = issue(d, 'AW-46')
for c in i['checklist']:
    c['done'] = True
move('AW-46', 'Done', 'Owner approved Jan 1; plan carried out')
say('AW-46', '''**Done, Jan 1 (confirmed).** You approved the plan and I carried it out as written.
- **Backup checked first:** `release-backup-20261231-github-push` exists; `git bundle verify` passed and the worktree tar opens.
- **Archived, then removed:** 817 entries (old screenshot folders, old release backups from Nov 20 to Dec 25, old review pages, voice-note MP3s, old notes) went into `archive/workspace-archive-2026-12-31.tar.gz` (165 MB, owner-only). The archive passed `gzip -t`, and two sample items extracted byte-for-byte equal before the originals were removed.
- **Moved, not deleted:** five Nov 21 auth and database backups into `backups/sensitive/` (owner-only permissions).
- **Deleted:** the npm and pip caches, the cloned skill repos, three old emulator data folders and 28 old log files.
- **Space:** disk use went from 8.39 GB to 5.47 GB, so **2.92 GB freed**.
- **Untouched:** every code folder (alterwords-build, altarword-studio, alterwords-dev, aw-test-a/b/c), the Dec 27, Dec 30 and Dec 31 release backups, the tracker and the cleanup plan. Nothing in Studio or Vapi was opened for writing.''')

# ---------- AW-52: the deployment plan ----------
new('AW-52', 'Release', 'January release: deployment plan for main (a77ab4b) vs live', 'Release', 'High', 'Review', 'A', '''## Where things stand (confirmed Jan 1, read-only)
- **GitHub main:** `a77ab4b` (branch `tracker/linear-issues` is the same).
- **Live server (Firebase, ginjah-x):** the Dec 30 deploy was made from `06d3379`. Nothing under `functions/`, `firestore.rules`, `storage.rules`, `firestore.indexes.json` or `firebase.json` changed after that, so **the live server already matches main.**
- **Live site (Vercel, alterwords-news):** still the Dec 27 CLI deploy `alterwords-news-qf00oyvi0` (`dpl_8R3Rs1dwxE4eg5n9iyr5KESNgRWA`), built from `9fa7015`. 10 site files have changed since then (Back links, pack pages, guide and MCP setup wording).

## So what "deploy everything" means this time
1. **Vercel production deploy** of the site. This is the real change.
2. **Firebase:** no functions redeploy needed unless a Batch 0 fix touches `functions/`. If it does, deploy only the changed functions with `--only functions:alterwords-functions:<name>`. Never a bare `firebase deploy` (shared project with Studio, AW-47 / ALT-25).
3. **Rules and indexes:** unchanged since Dec 27, so skipped.
4. **GitHub:** main already has everything; the Batch 0 fixes go up with normal pushes.

## Batch 0 fixes before the deploy
- AW-44: the home page "Owner dashboard" link (and clean addresses) — blocker.
- AW-31: first "Works with" logo faded — small, ships with it.
- AW-26 and AW-30: stale test settings, so the one full preflight run is clean.

The full step-by-step plan, with rollback for each part, is on the January deployment plan page and in `docs/DEPLOY_PLAN_2027-01.md`.

## Needs the owner's yes
- The deploy itself (Vercel production, and any named function).
- Delete protection on the databases (AW-48 / ALT-26).
- Replacing the OpenRouter and Gemini keys (AW-10 / ALT-29) — only you can make new keys.''',
    [('Reread runbook, build checklist, RELEASE_STEPS and rollback notes', True), ('Compare main with live server and live site', True), ('Write the plan (page + docs/DEPLOY_PLAN_2027-01.md)', True), ('Owner approves the plan', False), ('Batch 0 fixes + one quiet full test run', False), ('Preview checks signed in and out, phone and desktop, light and dark', False), ('Owner yes for the deploy', False), ('Deploy Vercel (and any named function)', False), ('Live checks with screenshots', False), ('Tracker + runbook record', False)],
    links=['docs/DEPLOY_PLAN_2027-01.md', 'docs/RELEASE_STEPS.md'], labels=['deploy', 'needs you'])
say('AW-52', 'Plan written Jan 1. It follows the original release order from the runbook: backup, key scan, quiet tests, preview on the real database with [TEST] data removed, targeted deploys, live checks, record. Nothing was deployed and no live setting was changed.')

# ---------- Order A: release blockers ----------
move('AW-44', order='A', prio='High', add_labels=['release blocker'])
say('AW-44', '''**Now a release blocker for the January deploy (Batch 0).** Re-checked Jan 1: `https://altarword.com/dashboard` still returns 404 and `/dashboard.html` returns 200.
Proposed fix, smallest first: point the home link at `/dashboard.html`, and add rewrites for `/dashboard`, `/agents` and `/tutorials` in both `vercel.json` and `firebase.json`, so old links work too. Check on the preview signed in and out before the deploy.''')
move('AW-47', order='A', add_labels=['release process'])
say('AW-47', 'The January plan uses only named targets: `--only functions:alterwords-functions:<name>` and, when rules change, `--only firestore:rules` for the (default) database. No bare `firebase deploy`. Studio-side guard rails stay with ALT-25.')
move('AW-43', order='A', add_labels=['release process'])
say('AW-43', 'Part of the January preflight: every preview and live check runs signed out and signed in, and each screenshot says which.')
move('AW-48', order='A', add_labels=['needs you'])
say('AW-48', 'Recommended before the January deploy: turn on delete protection for the (default) database first. It is a live setting, so it waits for your yes. Point-in-time recovery adds storage cost; decide separately. Studio databases are Studio\'s call (ALT-26).')
move('AW-10', order='A')
say('AW-10', 'Still Backlog as you set it, but listed with the release blockers because it is the one security step only you can do. It does not block the site deploy. When you have new keys, I update the Firebase secret and redeploy only `packsWorker` and `packsApi`.')

# ---------- Order B: ships with / verified by the next deploy ----------
move('AW-12', order='B')
say('AW-12', 'The Back links are in the 10 site files waiting for the Vercel deploy. After the deploy: open a signed-out Packs page on live and tap Back, on phone and desktop.')
move('AW-11', order='B')
say('AW-11', 'The side-view check is already live (Dec 30 server). Still untested on live: after the deploy, make one turnaround on altarword.com with the test account (about $0.07), then delete it.')
move('AW-31', order='B')
say('AW-31', 'Folded into Batch 0: a small CSS change so the strip only fades the edge that has more to scroll.')
move('AW-26', order='B')
say('AW-26', 'Folded into Batch 0 so the one full preflight run starts from a checked-in test settings file.')
move('AW-30', order='B')
say('AW-30', 'Folded into Batch 0: make the test set its own notice date, so it passes on any date.')
move('AW-25', order='B')
say('AW-25', 'Fixed on main (wake tests 2 of 2 on Dec 30). It closes after the January full run shows the wake tests green.')
move('AW-8', order='B')
say('AW-8', 'Do this on your iPhone right after the January deploy, on altarword.com itself, signed in.')
move('AW-24', order='B')
say('AW-24', 'Useful for the post-deploy checks, so scripted likes stop showing a false failure. Optional for this release: a real browser like is the fallback.')
move('AW-49', order='B')
say('AW-49', 'Decision for this release: keep deploying the site by CLI from a clean copy of main, and keep Vercel unlinked from GitHub. Linking it would make every push go live, which your release rules do not want. The Vapi repo question stays open.')

# ---------- Order D: later / V2 ----------
for x in ['AW-13', 'AW-14', 'AW-15', 'AW-16', 'AW-17', 'AW-18', 'AW-19', 'AW-20', 'AW-21', 'AW-22', 'AW-39', 'AW-40', 'AW-50', 'AW-51', 'AW-29']:
    move(x, order='D')
say('AW-29', 'Dated item: on or after Feb 1, 2027. The old field already stops by itself then; this is only removing dead code.')
say('AW-51', 'Not a release blocker: the tracker page is a local tool and is not part of the site. Fix in a quiet batch later.')
say('AW-50', 'Later, with Studio: needs a decision on whether the two apps keep one shared user pool.')

# ---------- Duplicates merged ----------
move('AW-9', 'Done', 'Merged into AW-19 (same work: likeness with consent and deletion controls)', order='D', add_labels=['merged'])
say('AW-9', 'Merged into **AW-19**. Both covered likeness packs with consent recording and deletion controls, as part of the full character work in V2. Nothing was lost: this write-up stays here and AW-19 now points to it.')
say('AW-19', 'AW-9 (likeness packs: consent recording, test, switch on) is merged into this issue. Read AW-9 for the earlier write-up.')
move('AW-23', 'Done', 'Merged into AW-39 (3D route is one of its options)', order='D', add_labels=['merged'])
say('AW-23', 'Merged into **AW-39**, which already covers the 3D model route (Trellis) next to the pose guide.')
say('AW-39', 'AW-23 (turnarounds from a 3D model) is merged here. This issue now holds every "by design" turnaround route: pose guide first, 3D later.')

# ---------- Order C: Social v1 ----------
i = issue(d, 'AW-37')
i['type'] = 'Feature'
i['area'] = 'Site'
move('AW-37', 'To do', '', prio='High', order='C', title='Social v1: users connect TikTok (then others) and post from AltarWord', add_labels=['social', 'epic'])
i['body'] = '''## Goal
Users connect their own social accounts to AltarWord with the network's sign-in (OAuth) and post from AltarWord. TikTok first, built so Instagram, YouTube and others plug in later. Agents can prepare posts through MCP; the owner approves before anything goes out.

## What TikTok's Content Posting API needs (confirmed from TikTok's docs, Jan 1, 2027)
- **Two ways to post:** Direct Post (`video.publish` scope: the user sets caption, privacy and interactions in our app and it posts without opening TikTok) or Upload as a Draft (`video.upload` scope: it lands in the user's TikTok inbox and they finish it in TikTok).
- **Audit:** until TikTok audits the app, every direct post is private (SELF_ONLY), at most 5 users can post in 24 hours, and their accounts must be private. After the audit, a per-creator cap still applies (about 15 posts a day).
- **Drafts:** at most 5 unposted drafts per user in 24 hours.
- **Required screens:** read `creator_info` first; only offer the privacy options it returns; respect `max_video_post_duration_sec`; a commercial-content disclosure; the consent line "By posting, you agree to TikTok's Music Usage Confirmation" before the post button; no watermarks or brand logos added to the content.
- **Not allowed:** a tool that copies content from other platforms, or a tool only for your own team's accounts. It must be for a wide audience.
- **Media:** video by file upload (upload link valid 1 hour) or pulled from a URL on a domain we verify; photos only from a verified URL, up to 35.
- **Tokens:** access token lasts 2 hours, refresh token 180 days, and every refresh returns a new refresh token that must replace the old one. Token calls run on our server only; the client secret never reaches the browser.

## Design in short
- `social_connections` (server-only collection, one per user per network): encrypted access and refresh tokens, open_id, scopes, expiry times. Never readable by the client or by agents.
- `social_posts`: draft, awaiting approval, sending, posted, failed; with the network's publish id and status.
- Server functions: start OAuth (with state), callback, refresh before expiry, revoke on disconnect, post, status (webhook or polling).
- A network adapter layer so Instagram and YouTube reuse the same tables and screens.

## Batches (suited to overnight builds, no live deploy without the owner)
- AW-53: TikTok developer app, domain verification, privacy and terms pages, audit (owner steps).
- AW-54: connections backend (OAuth, encrypted tokens, refresh, revoke) with tests.
- AW-55: post composer and TikTok posting (drafts first, then direct post), status tracking.
- AW-56: MCP tools so agents prepare posts, with owner approval.
- AW-57: second network (Instagram or YouTube) through the same adapter.

## Open questions for the owner
1. What gets posted first: videos, photos, or both? From where (uploads, pack sheets, agent dispatches)?
2. Drafts first (works sooner, user finishes in TikTok) or Direct Post (needs the audit to be public)?
3. Can agents post for their owner, and does every post need the owner's tap?
4. Do you already have a TikTok developer account, and which legal name will the app use?
5. Which network comes second: Instagram, YouTube, or another?
6. Should Studio share this later, or is it AltarWord only?
'''
i['checklist'] = [{'text': t, 'done': False} for t in ['Owner answers the open questions', 'AW-53 TikTok app and audit started', 'AW-54 connections backend', 'AW-55 composer and posting', 'AW-56 MCP tools with approval', 'AW-57 second network']]
i['links'] = ['https://developers.tiktok.com/doc/content-posting-api-get-started', 'https://developers.tiktok.com/doc/content-posting-api-get-started-upload-content', 'https://developers.tiktok.com/doc/content-sharing-guidelines', 'https://developers.tiktok.com/doc/oauth-user-access-token-management']
say('AW-37', 'Reshaped into the Social v1 epic and set as the next build phase (order C), after the January release. Facts about TikTok are now from TikTok\'s own docs, read Jan 1, 2027; the earlier "unconfirmed" notes are replaced. Split into AW-53 to AW-57.')

new('AW-53', 'Task', 'Social: TikTok developer app, verified domain, terms and privacy, audit', 'Security', 'High', 'To do', 'C', '''## Why first
Nothing can post publicly until TikTok audits the app, and the audit needs a working app to show. Starting the paperwork early saves weeks.

## Steps (owner, with my help)
1. Register the app on TikTok for Developers; add Login Kit and the Content Posting API.
2. Request the scopes we need (`user.info.basic`, `video.upload`, and `video.publish` if we do Direct Post).
3. Verify the domain or URL prefix the videos come from (for pull-from-URL).
4. Publish terms and privacy pages on altarword.com that cover social posting and token storage.
5. Build and test with private accounts (unaudited limits: private viewing, 5 users a day).
6. Record the demo and apply for the audit.

## Open
The app's legal owner name; whether the audit reviewer needs a test login. **Unconfirmed:** how long TikTok's audit takes.''',
    [('Developer app created', False), ('Scopes requested', False), ('Domain verified', False), ('Terms and privacy pages live', False), ('Private test passed', False), ('Audit submitted', False)],
    links=['https://developers.tiktok.com/doc/content-posting-api-get-started'], labels=['social', 'needs you'])
new('AW-54', 'Feature', 'Social: connections backend (OAuth, encrypted tokens, refresh, revoke)', 'Security', 'High', 'To do', 'C', '''## Scope
- OAuth start and callback functions with a signed state value; the client secret stays in Firebase secrets.
- `social_connections` stored server-only, tokens encrypted; rules deny all client reads.
- Refresh before the 2-hour access token expires; always save the new refresh token (TikTok rotates it).
- Disconnect revokes the token at TikTok and deletes ours.
- Audit log entry for connect, refresh failure and disconnect.

## Done when
Emulator tests cover connect, refresh (with rotation), expired refresh, disconnect and a denied client read; no token ever appears in a client response or a log.''',
    [('Data model + rules', False), ('OAuth functions', False), ('Refresh + rotation', False), ('Revoke', False), ('Tests', False)], labels=['social', 'overnight batch 1'])
new('AW-55', 'Feature', 'Social: post composer and TikTok posting (drafts first, then Direct Post)', 'Site', 'High', 'To do', 'C', '''## Scope
- Settings page: connect and disconnect TikTok, showing the account name and avatar.
- Composer: pick media, caption, privacy from `creator_info`, interaction switches, commercial disclosure, the Music Usage consent line, then Post.
- Send as a draft (`video.upload`) first; Direct Post behind a switch until the audit passes.
- Track status (polling or TikTok's webhook) and show posted, in TikTok inbox, or failed with the reason.
- Limits shown clearly: 5 drafts a day, the per-creator cap.

## Done when
On the preview with a private test account: a draft reaches the TikTok inbox and a private direct post completes; screenshots on phone and desktop, light and dark.''',
    [('Connect screen', False), ('Composer', False), ('Draft upload', False), ('Direct Post (private)', False), ('Status tracking', False), ('Preview screenshots', False)], labels=['social', 'overnight batch 2'])
new('AW-56', 'Feature', 'Social: MCP tools so agents prepare posts, owner approves', 'MCP', 'Medium', 'To do', 'C', '''## Scope
MCP tools: list connected networks, create a post draft, check status. An agent never sees tokens. A post an agent prepares waits for the owner's approval in the dashboard (same pattern as other owner approvals), unless the owner turns on auto-post for that agent.

## Done when
Key tests show an agent can draft but not send without approval, and the same actions work in the interface and through MCP.''',
    [('Tools + schemas', False), ('Approval flow', False), ('Tests', False), ('Guide and setup page updated', False)], labels=['social', 'overnight batch 3'])
new('AW-57', 'Feature', 'Social: second network through the same adapter (Instagram or YouTube)', 'Site', 'Medium', 'Backlog', 'C', '''## Options (confirmed from each platform's docs, Jan 1, 2027)
- **Instagram:** only professional (business or creator) accounts; permission `instagram_business_content_publish`; media containers then publish; JPEG only for images; 100 API posts per account per 24 hours.
- **YouTube:** scope `youtube.upload`; `videos.insert` uses a Video Uploads quota of 100 uploads a day per project by default.
- **Not researched yet:** X, LinkedIn, Facebook Pages.

## Open
Which one the owner wants second. Each needs its own developer app and review.''',
    [('Owner picks the network', False), ('Developer app + review', False), ('Adapter', False), ('Tests', False)],
    links=['https://developers.facebook.com/docs/instagram-platform/content-publishing/', 'https://developers.google.com/youtube/v3/docs/videos/insert'], labels=['social'])

d['updated'] = AT
save(d, at=AT)
print('ok', len(d['issues']))
