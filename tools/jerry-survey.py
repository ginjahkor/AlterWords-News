#!/usr/bin/env python3
"""Dec 27: find everything on live ginjah-x tied to the leftover demo pack Jerry (pke99d49a8467eea7a) or the deleted demo uid.
Read-only unless --yes. With --yes it deletes exactly the documents and files it lists, nothing else."""
import json, subprocess, sys, urllib.request, urllib.parse
YES = '--yes' in sys.argv
PROJECT = 'ginjah-x'
JERRY = 'pke99d49a8467eea7a'
DEMO_UID = 'RjYBsHObapOsgOw1mOg6ghrCZDD2'
DEMO_EMAIL = 'demo@alterwords.test'
BUCKET = 'ginjah-x.firebasestorage.app'
BASE = f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents'
TOK = subprocess.check_output(['bash', '/home/sprite/alterwords-dev/tools/gtoken.sh']).decode().strip()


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
    out, tok = [], ''
    while True:
        j = call(parent + '?pageSize=300' + ('&pageToken=' + tok if tok else ''))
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


top = call(BASE + ':listCollectionIds', {'pageSize': 300}).get('collectionIds', [])
plan, packs_left, other_mentions = [], [], []
for c in top:
    for d in list_docs(BASE + '/' + c):
        s = json.dumps(d)
        short = d['name'].split('/documents/')[1]
        if c == 'packs':
            f = d.get('fields', {})
            packs_left.append((short, {k: list(v.values())[0] for k, v in f.items() if k in ('name', 'ownerUid', 'visibility', 'kind', 'createdAt', 'assetCount', 'ownerHandle')}))
        if JERRY in s or DEMO_UID in s or DEMO_EMAIL in s:
            if c.startswith('pack') or c == 'audit_log' or JERRY in s:
                walk(d['name'], plan)
            else:
                other_mentions.append(short)
objs, tok = [], ''
while True:
    j = call(f'https://storage.googleapis.com/storage/v1/b/{BUCKET}/o?prefix=pack-files/&maxResults=1000&fields=items(name),nextPageToken' + ('&pageToken=' + tok if tok else ''))
    objs += [i['name'] for i in j.get('items', [])]
    tok = j.get('nextPageToken')
    if not tok:
        break
user = call(f'https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}/accounts:lookup', {'localId': [DEMO_UID]})
print('Packs left on live:', json.dumps(packs_left, indent=1))
print('Demo auth user exists:', bool(user.get('users')))
print('Docs tied to Jerry/demo (to delete):', len(plan))
for n in plan:
    print('  ', n.split('/documents/')[1])
print('Docs outside Packs/audit that mention the demo uid (NOT deleted, review):', other_mentions)
print('pack-files objects:', len(objs), objs)
if not YES:
    print('\nDry run.')
    sys.exit(0)
for n in plan:
    call('https://firestore.googleapis.com/v1/' + n, method='DELETE')
for n in objs:
    if JERRY in n:
        call(f'https://storage.googleapis.com/storage/v1/b/{BUCKET}/o/' + urllib.parse.quote(n, safe=''), method='DELETE')
print('Deleted', len(plan), 'documents and', sum(1 for n in objs if JERRY in n), 'files.')
