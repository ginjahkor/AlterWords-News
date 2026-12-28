#!/usr/bin/env python3
"""Post a comment on an issue in docs/ISSUES.json, then rebuild the tracker page.

Every run that changes an issue adds a Charlie comment saying what changed and why.

  python3 tools/add-issue-comment.py AW-12 "Added the back button in mine.js; 6/6 screen checks passed."
  python3 tools/add-issue-comment.py AW-12 --file note.md
  python3 tools/add-issue-comment.py AW-12 --list
  python3 tools/add-issue-comment.py AW-12 "..." --no-build   (skip the rebuild)

Body is Markdown (- lists, **bold**, `code`, [link](https://...)). Author defaults to Charlie."""
import argparse, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from issue_comments_lib import load, save, add_comment, issue, ROOT

p = argparse.ArgumentParser()
p.add_argument('issue')
p.add_argument('body', nargs='?')
p.add_argument('--file')
p.add_argument('--author', default='Charlie')
p.add_argument('--list', action='store_true')
p.add_argument('--no-build', action='store_true')
a = p.parse_args()

d = load()
if a.list:
    for c in issue(d, a.issue).get('comments', []):
        print(f"{c['createdAt']}  {c['author']}  {c['id']}\n  {c['body']}\n")
    sys.exit(0)
body = open(a.file).read() if a.file else a.body
if not body:
    sys.exit('give the comment text or --file')
c = add_comment(d, a.issue, body, author=a.author)
save(d, c['createdAt'])
print('added', c['id'], 'to', a.issue.upper())
if not a.no_build:
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'build-issue-tracker.py'), '/home/sprite/altarword-issue-tracker.html'], check=True)
