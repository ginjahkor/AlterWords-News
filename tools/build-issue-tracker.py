#!/usr/bin/env python3
"""Build docs/issue-tracker.html from docs/ISSUES.json. Run after every change to the issue list.
Usage: python3 tools/build-issue-tracker.py [extra output path]"""
import json, os, sys, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
data = json.load(open(os.path.join(ROOT, 'docs', 'ISSUES.json')))
tpl = open(os.path.join(ROOT, 'tools', 'issue-tracker.template.html')).read()
when = datetime.datetime.fromisoformat(data['updated'])
saved = when.strftime('%b %-d, %Y, %-I:%M') + when.strftime('%p').lower()
open_count = sum(1 for i in data['issues'] if i['status'] != 'Done')
blob = json.dumps(data, ensure_ascii=False).replace('</', '<\\/')
html = tpl.replace('__SAVED__', saved).replace('__OPEN__', str(open_count)).replace('__DATA__', blob)
outs = [os.path.join(ROOT, 'docs', 'issue-tracker.html')] + sys.argv[1:]
for o in outs:
    open(o, 'w').write(html)
    print('wrote', o, len(html), 'bytes,', len(data['issues']), 'issues,', open_count, 'open')
