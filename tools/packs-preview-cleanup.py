#!/usr/bin/env python3
"""Delete ALL Packs live-preview test data from LIVE ginjah-x.

Run before any Vercel deploy or GitHub push of Packs:
  python3 tools/packs-preview-cleanup.py          # dry run: lists everything it would delete
  python3 tools/packs-preview-cleanup.py --yes    # deletes

What it removes (nothing else is touched):
  1. Firestore: every document (and subcollection) in the Packs collections (names start with 'pack').
     No live user had Packs before Dec 12, 2026, so all of it is test data. Since Dec 13 this also covers
     reference-shot data: sheets and runs under each pack, the site spend rows (pack_credits all_<day>) and their
     history, and pack_sheet_templates if any template was saved there for the test (the 11 built-in templates
     live in code, functions/src/packs/templates.js, and are never stored, so nothing real is lost).
     Dec 15: also the generation error log rows (pack_credit_events key 'log', kind 'gen_error').
  2. Firestore: documents in OTHER collections that mention the demo uid (owner profile, audit rows,
     usage/credit rows) and did not exist in the Dec 12 backup.
  3. Storage: every object under pack-files/.
  4. Auth: the demo user demo@alterwords.test.
  5. App Check: the automation debug token registered for the preview.
  6. Hosting: the packs-preview channel.
  7. reCAPTCHA key: removes the preview host from the allowed domains.
After it: empty PACKS_PREVIEW_UIDS and remove the preview origin from ALLOWED_ORIGINS_EXTRA in
functions/.env.ginjah-x, then redeploy packsApi, packsWorker and ownerApi, and also likePost, commentPost and sharePost
(redeployed Dec 25 so the preview origin could like and comment; see the runbook).
"""
import json, subprocess, sys, urllib.request, urllib.parse, os

YES = '--yes' in sys.argv
# Packs to keep untouched (with everything that mentions them). Pass with --keep=pkA,pkB.
# Dec 27 (late): Jerry (pke99d49a8467eea7a) was kept at first, then the owner confirmed it is not theirs: it was demo
# test data and is deleted (tools/jerry-survey.py --yes). Nothing is kept by default now.
KEEP_PACKS = []
for a in sys.argv:
    if a.startswith('--keep='):
        KEEP_PACKS += [x for x in a[7:].split(',') if x]


def kept(text):
    return any(p in text for p in KEEP_PACKS)
PROJECT = 'ginjah-x'
DEMO_EMAIL = 'demo@alterwords.test'
# AW-8 (Dec 30): the test account of a real-database preview run, e.g. --email=test+20261230@altarword.test
for a in sys.argv:
    if a.startswith('--email='):
        DEMO_EMAIL = a.split('=', 1)[1]
        assert DEMO_EMAIL.endswith('@altarword.test') or DEMO_EMAIL.endswith('@alterwords.test'), 'only a test account can be cleaned'
DEMO_UID = 'RjYBsHObapOsgOw1mOg6ghrCZDD2'  # the old demo account (deleted Dec 27); --email= looks the test account's uid up below
BUCKET = 'ginjah-x.firebasestorage.app'
CHANNEL = 'packs-preview'
PREVIEW_HOST = 'ginjah-x--packs-preview-jjlrwdj3.web.app'  # channel re-created Dec 30
RECAPTCHA_KEY = '6Le-Fi0uAAAAAACPqJzFIhPMxrkCxqcYB9j5uAHT'
BK = '/home/sprite/release-backup-20261212-packs-preview'
BASE = f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents'
TOK = subprocess.check_output(['bash', '/home/sprite/alterwords-dev/tools/gtoken.sh']).decode().strip()
if any(a.startswith('--email=') for a in sys.argv):
    # Dec 30: never fall back to the old demo uid for a named test account.
    _r = urllib.request.Request(f'https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}/accounts:lookup',
        data=json.dumps({'email': [DEMO_EMAIL]}).encode(), method='POST',
        headers={'Authorization': 'Bearer ' + TOK, 'Content-Type': 'application/json', 'x-goog-user-project': PROJECT})
    _u = json.load(urllib.request.urlopen(_r)).get('users', [])
    DEMO_UID = _u[0]['localId'] if _u else 'no-such-test-account'


def call(url, data=None, method=None):
    body = json.dumps(data).encode() if data is not None else None
    r = urllib.request.Request(url, data=body, method=method or ('POST' if data is not None else 'GET'), headers={
        'Authorization': 'Bearer ' + TOK, 'Content-Type': 'application/json', 'x-goog-user-project': PROJECT})
    try:
        raw = urllib.request.urlopen(r).read()
        return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return {'_404': True}
        raise RuntimeError(f'{e.code} {url}: {e.read()[:300]}')


def list_docs(parent):
    # showMissing: also list parent docs that have no fields but still hold subcollections (pack_reads/{packId}/log
    # rows survived the Dec 27 cleanup this way: 92 rows under 5 'missing' parents).
    out, tok = [], ''
    while True:
        j = call(parent + '?pageSize=300&showMissing=true' + ('&pageToken=' + tok if tok else ''))
        out += j.get('documents', [])
        tok = j.get('nextPageToken')
        if not tok:
            return out


def subcols(docname):
    return call('https://firestore.googleapis.com/v1/' + docname + ':listCollectionIds', {'pageSize': 100}).get('collectionIds', [])


def walk(docname, acc):
    for sc in subcols(docname):
        for d in list_docs('https://firestore.googleapis.com/v1/' + docname + '/' + sc):
            walk(d['name'], acc)
    acc.append(docname)


plan = []
top = call(BASE + ':listCollectionIds', {'pageSize': 300}).get('collectionIds', [])
before = json.load(open(os.path.join(BK, 'firestore-full-before.json')))
for c in top:
    docs = list_docs(BASE + '/' + c)
    if c.startswith('pack'):
        for d in docs:
            if kept(d['name']) or kept(json.dumps(d)):
                print('KEPT (pack on the keep list):', d['name'].split('/documents/')[1])
                continue
            walk(d['name'], plan)
    else:
        old = {d['name'] for d in before.get(c, [])}
        for d in docs:
            if d['name'] not in old and (DEMO_UID in json.dumps(d) or DEMO_EMAIL in json.dumps(d)):
                if kept(json.dumps(d)):
                    print('KEPT (mentions a kept pack):', d['name'].split('/documents/')[1])
                    continue
                walk(d['name'], plan)
            elif d['name'] in old and DEMO_UID in json.dumps(d):
                print('WARNING: a document that existed before the preview mentions the demo uid; NOT deleted:', d['name'])

objs, tok = [], ''
while True:
    j = call(f'https://storage.googleapis.com/storage/v1/b/{BUCKET}/o?prefix=pack-files/&maxResults=1000&fields=items(name),nextPageToken' + ('&pageToken=' + tok if tok else ''))
    objs += [i['name'] for i in j.get('items', []) if not kept(i['name'])]
    tok = j.get('nextPageToken')
    if not tok:
        break

print(f'Firestore documents to delete: {len(plan)}')
by = {}
for n in plan:
    c = n.split('/documents/')[1].split('/')[0]
    by[c] = by.get(c, 0) + 1
print('  by collection:', ', '.join(f'{c} {k}' for c, k in sorted(by.items())) or 'none')
for n in plan:
    print('  ', n.split('/documents/')[1])
print(f'Storage objects to delete: {len(objs)}')
for n in objs:
    print('  ', n)
print('Auth user:', DEMO_EMAIL, DEMO_UID)
print('Hosting channel:', CHANNEL, '| reCAPTCHA domain:', PREVIEW_HOST, '| App Check debug token')
if not YES:
    print('\nDry run. Run again with --yes to delete.')
    sys.exit(0)

for n in plan:
    call('https://firestore.googleapis.com/v1/' + n, method='DELETE')
for n in objs:
    call(f'https://storage.googleapis.com/storage/v1/b/{BUCKET}/o/' + urllib.parse.quote(n, safe=''), method='DELETE')
call(f'https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}/accounts:delete', {'localId': DEMO_UID})
try:
    name = open(os.path.join(BK, 'appcheck-debug-token-name.txt')).read().strip()
    if name.startswith('projects/'):
        call('https://firebaseappcheck.googleapis.com/v1/' + name, method='DELETE')
except FileNotFoundError:
    pass
k = call(f'https://recaptchaenterprise.googleapis.com/v1/projects/{PROJECT}/keys/{RECAPTCHA_KEY}')
doms = [d for d in k.get('webSettings', {}).get('allowedDomains', []) if d != PREVIEW_HOST]
call(f'https://recaptchaenterprise.googleapis.com/v1/projects/{PROJECT}/keys/{RECAPTCHA_KEY}?updateMask=webSettings.allowedDomains',
     {'webSettings': {'allowedDomains': doms}}, method='PATCH')
subprocess.run(['firebase', 'hosting:channel:delete', CHANNEL, '--site', PROJECT, '--project', PROJECT, '--force'], check=False)
print('Kept on purpose: the Firebase secrets GEMINI_API_KEY and OPENROUTER_API_KEY (needed for real reference shots after release; '
      'rotate them if you like, both were pasted in chat). Local real-test pictures in /home/sprite/packs-real-test are not on ginjah-x.')
print('\nDone. Now empty PACKS_PREVIEW_UIDS and ALLOWED_ORIGINS_EXTRA preview origin in functions/.env.ginjah-x and redeploy packsApi, packsWorker, ownerApi.')
