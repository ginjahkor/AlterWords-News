# AltarWord January release: deployment plan

Written Jan 1, 2027 (tracker AW-52). Follows the original order in `alterwords-release-runbook.md`, `alterwords-build-checklist.md` and `docs/RELEASE_STEPS.md`. **Nothing here has been run yet. Every live step waits for the owner's yes.**

## 1. Where things stand (confirmed, read-only)

| Part | Live now | Main (a77ab4b) | Gap |
|---|---|---|---|
| Firebase functions (ginjah-x, codebase `alterwords-functions`) | Dec 30 deploy, 11 functions, from `06d3379` | no `functions/` change after `06d3379` | none |
| Firestore / Storage rules, indexes | Dec 27 | unchanged since | none |
| Vercel site `alterwords-news` | Dec 27 CLI deploy `alterwords-news-qf00oyvi0` from `9fa7015` | 10 `app/` files changed | **site deploy needed** |
| GitHub | main = branch = `a77ab4b` | | none |

Vercel is not linked to GitHub (AW-49): a push never goes live. The site goes live only by CLI.

## 2. What changed since the live site (13 commits, 9fa7015..a77ab4b)

Site files (go live with the Vercel deploy):
- `app/packs.html`, `app/js/packs/{packs-page,editor,mine,review,share-keys}.js`: Back link on every "Sign in first", "Can't edit this pack", "Packs is switched off" and load-failure screen; sign-in on that screen opens the wanted page without reload (AW-12). Review page shows "Needs a Redo" with the reason from the side-view check (AW-11).
- `app/guide.html`, `app/mcp-setup.html`, `app/AGENT_MCP_GUIDE.md`, `app/AGENT_TOOLS.md`: keys stay valid when tools change (AW-28).

Server files (already live since Dec 30): `functions/src/lib/keys.js`, `mcp/{instructions,tools-write,unknown-fields,tools-packs}.js`, `packs/{gen,models,orient,prompts,files}.js`, `functions/.env.ginjah-x` (preview origin).

Tests and tools (never deployed): ports from `firebase.json` (AW-25), links test fix (AW-38), preview build and cleanup scripts, tracker tools, release notes.

## 3. Batch 0: fix before the deploy

1. **AW-44 (blocker):** home "Owner dashboard" link goes to `/dashboard` (404 on live, re-checked Jan 1). Point it at `/dashboard.html` and add rewrites for `/dashboard`, `/agents`, `/tutorials` in `vercel.json` and `firebase.json`.
2. **AW-31:** first "Works with" logo faded (CSS only).
3. **AW-26, AW-30:** stale test settings, so the single full run is clean.

The 7 outdated test expectations from Dec 30 are already fixed (29 of 29 on Dec 30). AW-51 (tracker page checker) is not part of the site and does not block.

## 4. Preflight (in this order)

1. Stop competing processes: old previews, tunnels, emulators, test servers.
2. Backup to `release-backup-2027MMDD-january/`: git bundle + worktree tar, Firestore export of `(default)` (count records, compare with 7,204 on Dec 30), function versions (`firebase functions:list`), rules, current Vercel deployment id, env file, auth domain list.
3. Key scan of every commit since `a77ab4b` and of the build output: no `.env` values, `.openrouter.key`, service-account files or tokens.
4. One quiet full test run with emulators (`tests/run-with-emulators.sh`): packs, products, messaging, security, functions, skills, wake. Fix, then rerun only the files that failed.
5. Build the preview (`tools/build-packs-preview.sh`), test on the real database with the test account: every record starts with [TEST]; like, comment, pack page, Back links, `/dashboard`. Then run `tools/packs-preview-cleanup.py`, count again, prove zero [TEST] records.
6. Screenshots: phone and desktop, light and dark, signed out and signed in (AW-43).
7. Owner review: commits, changed files, test numbers, screenshots. **Owner says yes.**

## 5. Deploy (only after the yes)

Firebase, only if Batch 0 touched `functions/`:
```
firebase deploy --project ginjah-x --only functions:alterwords-functions:<name>[,functions:alterwords-functions:<name2>]
```
Rules only if changed: `--only firestore:rules` (default database), `--only storage`. **Never a bare `firebase deploy`** (shared with Studio, AW-47 / ALT-25). If `firebase.json` rewrites change, the preview channel picks them up; the live Firebase Hosting site is not used by altarword.com.

Vercel, from a clean export of main at the approved commit:
```
vercel deploy --prod   (project alterwords-news)
```
GitHub: push the Batch 0 commits with normal pushes, then tag `release-2027-01`.

## 6. Live checks (after the deploy)

- altarword.com home, `/dashboard`, `/packs`, a public pack, guide, MCP setup: phone and desktop, light and dark, signed out and signed in, no page errors, no sideways scroll.
- Signed-out Packs page shows Back and it works.
- A like and a [TEST] comment on live, then delete them and restore counts (or owner does it on iPhone, AW-8).
- One turnaround with the test account (about $0.07) to see the side-view check live (AW-11), then delete it.
- MCP: an old-style key still lists the tools.
- Record in the runbook, tracker (AW-52) and release notes.

## 7. Rollback

- **Vercel:** `vercel rollback` or promote the Dec 27 deployment `alterwords-news-qf00oyvi0` (`dpl_8R3Rs1dwxE4eg5n9iyr5KESNgRWA`). About one minute.
- **Functions:** redeploy the previous commit with the same `--only` targets; the Dec 30 versions are listed in `docs/ROLLBACK-2026-12-30.md`.
- **Rules:** redeploy the backed-up rules file with `--only firestore:rules`.
- **Data:** import the Firestore export only for the affected collections, with owner yes.
- **GitHub:** `git revert` the new commits and push normally. No force push without owner yes.

## 8. Decisions for the owner

1. Approve this plan and Batch 0.
2. Yes for the deploy itself (after the preview review).
3. Delete protection on the `(default)` database (AW-48 / ALT-26), recommended before the deploy. Point-in-time recovery separately (it adds cost).
4. New OpenRouter and Gemini keys (AW-10 / ALT-29): only the owner can make them.
5. Social v1 open questions (AW-37).
