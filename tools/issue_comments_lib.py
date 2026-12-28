"""Shared helpers for docs/ISSUES.json comments. Used by add-issue-comment.py and merge-issue-comments.py."""
import json, os, re, datetime, secrets

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.environ.get('AW_ISSUES_PATH') or os.path.join(ROOT, 'docs', 'ISSUES.json')
AUTHORS = ('Charlie', 'GinJah')


def now_iso():
    return datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=1))).replace(microsecond=0).isoformat()


def load(path=PATH):
    with open(path) as f:
        return json.load(f)


def save(d, at=None, path=PATH):
    d['updated'] = at or now_iso()
    with open(path, 'w') as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
        f.write('\n')


def issue(d, iid):
    for i in d['issues']:
        if i['id'].lower() == iid.lower():
            return i
    raise SystemExit('no issue ' + iid)


def new_id(author):
    return 'c-' + ('g' if author == 'GinJah' else 'c') + '-' + datetime.datetime.utcnow().strftime('%Y%m%d%H%M%S') + '-' + secrets.token_hex(2)


def add_comment(d, iid, body, author='Charlie', at=None, cid=None, touch=True):
    if author not in AUTHORS:
        raise SystemExit('author must be one of ' + ', '.join(AUTHORS))
    body = body.strip()
    if not body:
        raise SystemExit('empty comment')
    i = issue(d, iid)
    at = at or now_iso()
    c = {'id': cid or new_id(author), 'author': author, 'createdAt': at, 'body': body}
    i.setdefault('comments', []).append(c)
    if touch:
        i['updated'] = at
    return c


def extract_json(text):
    """Accept a raw JSON file or the pasted text from the tracker's 'Send my comments' box."""
    text = text.strip()
    try:
        return json.loads(text)
    except ValueError:
        pass
    m = re.search(r'-----BEGIN ALTARWORD COMMENTS-----\s*(\{.*\})\s*-----END ALTARWORD COMMENTS-----', text, re.S)
    if not m:
        raise SystemExit('could not find the comments JSON (between the BEGIN/END lines) in that file')
    return json.loads(m.group(1))
