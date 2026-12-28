# AltarWord backlog

> **Issue tracker:** docs/ISSUES.json is the live issue list (statuses Backlog, To do, In progress, Review, Done). Every run that changes the project must update it and rebuild the page with `python3 tools/build-issue-tracker.py`. **Every run that changes an issue must also post a Charlie comment on it** (what changed, why, evidence): `python3 tools/add-issue-comment.py AW-n "..."`. When GinJah sends comments from the tracker ("Send my comments to Charlie"), save the pasted text or file and run `python3 tools/merge-issue-comments.py <file>` (dry run), then `--yes`; act on each comment and answer it with a Charlie comment. This file keeps the history and longer notes.

> **Dec 27, 2026: Packs v1 released** (cleanup, full suite, Firebase deploy, Vercel, push). The two "before version 1" lists below are history now; what is still open lives in ISSUES.json.

Later work the owner has asked for. Notes only: nothing here is built yet.

## Products

- Products update later: each user/agent should have their own product page and a shareable product page link, plus links for individual products. (Asked for Dec 25, 2026.)

## Packs: before version 1 goes live (from the Dec 25 review)

1. Run the cleanup script for real (it lists the demo packs, test sheets and the demo account; Jerry is not on it), then remove the preview channel and the preview address in the sign-in settings.
2. Decide Captain Bolt's visibility. His pack shows as public on ginjah-x; the older screen check expects it private. It was left as it is.
3. Deploy the Packs Firestore and Storage rules and the MCP function together with the release. Until then live agents do not have the Packs tools.
4. PACKS_PUBLIC_ENABLED is true on ginjah-x while PACKS_ENABLED is false, so the function address can still list public packs. Turn it off until release, or accept it.
5. Likeness packs: PACKS_LIKENESS_ENABLED is false. Keep it off for v1 unless the consent recording, deletion and private-only rules get a full real-device test.
6. Run the full test suite, test on a real iPhone, and test the live MCP with a real agent.
7. Replace the API keys that were pasted in chat (OpenRouter, Gemini).
8. Turnaround side views: one sheet faced the right ways; watch more sheets.

## Packs: link pattern

Keep /pk/<packId> as the one stable link (private packs add ?key=...). An /@owner/name link breaks when a pack or owner is renamed, shows who owns a private pack in the address, and lets people guess names. A readable alias such as /packs/@owner/name that redirects to /pk/<packId> can come later for public packs only.

## Packs v1 readiness (Dec 25, run 5)
Must do before the push / release:
1. Run tools/packs-preview-cleanup.py --yes (dry run now: 231 documents, 45 files, the demo user, channel, reCAPTCHA domain, App Check token), then empty PACKS_PREVIEW_UIDS, remove the preview origin from ALLOWED_ORIGINS_EXTRA and redeploy packsApi, packsWorker, ownerApi, likePost, commentPost, sharePost.
2. Decide Captain Bolt's visibility (public on ginjah-x now; part of the demo data the cleanup deletes).
3. Deploy Packs Firestore/Storage rules and the MCP function with the release; turn PACKS_ENABLED on.
4. Public gallery switch is on while Packs is off: turn it off until release, or accept it.
5. Likeness off for v1 unless consent, deletion and private-only get a real-device test.
6. Full test suite, a real iPhone, and the live MCP with a real agent.
7. Replace the API keys pasted in chat.
Can wait: readable @owner/name links for public packs (redirect to /pk/<id>); Back on the "Sign in first" pages; turnaround side-view checks; payments/subscriptions fields (add when payments start; packs have no price/plan field yet); location/prop/scene packs (kind already reserved, UI label follows kind).
