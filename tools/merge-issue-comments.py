#!/usr/bin/env python3
"""Merge the owner's comments back into docs/ISSUES.json.

Input: the file or pasted text from the tracker's "Send my comments" button (JSON, or the text with the
BEGIN/END ALTARWORD COMMENTS lines), or a full ISSUES.json exported from the page.

  python3 tools/merge-issue-comments.py comments.txt            show what would change
  python3 tools/merge-issue-comments.py comments.txt --yes      write it and rebuild the page
  python3 tools/merge-issue-comments.py comments.txt --yes --apply-edits   also apply the owner's field edits

Comments are de-duplicated by id: an existing comment is replaced only when the incoming copy was edited later.
Only GinJah comments come in from an export (Charlie's live here already). Deletions only remove GinJah comments.
Field edits (status, title, checklist ...) are listed, and applied only with --apply-edits. Read every comment
and act on it: change the issue, then answer with a Charlie comment (tools/add-issue-comment.py)."""
import argparse, datetime, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from issue_comments_lib import load, save, extract_json, now_iso, ROOT

p = argparse.ArgumentParser()
p.add_argument('file')
p.add_argument('--yes', action='store_true')
p.add_argument('--apply-edits', action='store_true')
p.add_argument('--no-build', action='store_true')
a = p.parse_args()

src = extract_json(open(a.file).read())
d = load()
by = {i['id']: i for i in d['issues']}
incoming, deleted, edits = [], [], []
if src.get('kind') == 'altarword-issue-comments':
    incoming = src.get('comments', [])
    deleted = src.get('deleted', [])
    edits = src.get('issueEdits', [])
elif isinstance(src.get('issues'), list):
    for i in src['issues']:
        for c in i.get('comments', []):
            incoming.append(dict(c, issueId=i['id']))
else:
    sys.exit('not a comments export or an issue list')

added = replaced = removed = skipped = 0
for c in incoming:
    if c.get('author') != 'GinJah':
        continue
    i = by.get(c.get('issueId'))
    if not i:
        print('  skip: issue', c.get('issueId'), 'not in ISSUES.json (comment', c.get('id'), ')')
        skipped += 1
        continue
    clean = {k: c[k] for k in ('id', 'author', 'createdAt', 'body', 'editedAt') if c.get(k)}
    lst = i.setdefault('comments', [])
    old = next((x for x in lst if x['id'] == c['id']), None)
    if old is None:
        lst.append(clean); added += 1
        print(f"  + {i['id']} {c['id']}: {c['body'][:90]!r}")
    elif datetime.datetime.fromisoformat(clean.get('editedAt') or clean['createdAt']) > datetime.datetime.fromisoformat(old.get('editedAt') or old['createdAt']) and old['body'] != clean['body']:
        lst[lst.index(old)] = clean; replaced += 1
        print(f"  ~ {i['id']} {c['id']}: {c['body'][:90]!r}")
    lst.sort(key=lambda x: datetime.datetime.fromisoformat(x['createdAt']))
for cid in deleted:
    for i in d['issues']:
        lst = i.get('comments', [])
        for x in list(lst):
            if x['id'] == cid and x.get('author') == 'GinJah':
                lst.remove(x); removed += 1
                print(f"  - {i['id']} {cid}")
for e in edits:
    print(f"  edit {e.get('issueId')} {e.get('title','')!r}: " + ', '.join(f"{k}: {v.get('from')!r} -> {v.get('to')!r}" for k, v in (e.get('changes') or {}).items()))
    if a.apply_edits and e.get('issueId') in by:
        i = by[e['issueId']]
        for k, v in (e.get('changes') or {}).items():
            if k == 'status' and v.get('to') != i.get('status'):
                i.setdefault('history', []).append({'at': now_iso(), 'to': v['to'], 'note': 'Changed by GinJah in the tracker'})
            i[k] = v.get('to')
        i['updated'] = now_iso()
    elif a.apply_edits and e.get('new') and e.get('issue'):
        d['issues'].append(e['issue'])
print(f'comments: {added} new, {replaced} edited, {removed} deleted, {skipped} skipped; {len(edits)} field edits' + (' (applied)' if a.apply_edits else ' (listed only)'))
if a.yes and (added or replaced or removed or (a.apply_edits and edits)):
    save(d)
    if not a.no_build: subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'build-issue-tracker.py'), '/home/sprite/altarword-issue-tracker.html'], check=True)
elif not a.yes:
    print('dry run: nothing written (add --yes)')
