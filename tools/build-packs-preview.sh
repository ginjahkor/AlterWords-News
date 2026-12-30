#!/usr/bin/env bash
# Builds preview-dist/ for the Firebase Hosting preview channel (packs-preview on ginjah-x).
# Firebase Hosting cannot rewrite to functions in africa-south1, so the copy calls the function URLs directly
# (CORS: packsApi/skillsApi/productsApi allow any origin; ownerApi allows the channel via ALLOWED_ORIGINS_EXTRA).
# Never used for altarword.com (Vercel serves app/ as is).
set -euo pipefail
cd "$(dirname "$0")/.."
FN=https://africa-south1-ginjah-x.cloudfunctions.net
PREVIEW_HOST=${PREVIEW_HOST:-ginjah-x--packs-preview-jjlrwdj3.web.app}  # the packs-preview channel host (new channel Dec 30, expires Jan 13, 2027)
rm -rf preview-dist && cp -r app preview-dist
rm -rf preview-dist/packs-review
[ -d /home/sprite/packs-review-dec13/site ] && cp -r /home/sprite/packs-review-dec13/site preview-dist/packs-review-dec13
[ -d /home/sprite/refshots-review-run6/site ] && cp -r /home/sprite/refshots-review-run6/site preview-dist/packs-review-dec13-run6
[ -d /home/sprite/refshots-review-dec15/site ] && cp -r /home/sprite/refshots-review-dec15/site preview-dist/packs-review-dec15
[ -d /home/sprite/refshots-review-dec24/site ] && cp -r /home/sprite/refshots-review-dec24/site preview-dist/packs-review-dec24
[ -d /home/sprite/refshots-review-dec25/site ] && cp -r /home/sprite/refshots-review-dec25/site preview-dist/packs-review-dec25
[ -d /home/sprite/refshots-review-dec25b/site ] && cp -r /home/sprite/refshots-review-dec25b/site preview-dist/packs-review-dec25b
[ -d /home/sprite/refshots-review-dec25c/site ] && cp -r /home/sprite/refshots-review-dec25c/site preview-dist/packs-review-dec25c
[ -d /home/sprite/refshots-review-dec25d/site ] && cp -r /home/sprite/refshots-review-dec25d/site preview-dist/packs-review-dec25d
cd preview-dist/js
sed -i "s#const BASE = '/packs-api';#const BASE = '$FN/packsApi';#" packs/packs-api.js
sed -i "s#const BASE = '/products-api';#const BASE = '$FN/productsApi';#" products/products-api.js
sed -i "s#const BASE = '/skills-api';#const BASE = '$FN/skillsApi';#" skills/skills-api.js
sed -i "s#'/skills-api/status'#'$FN/skillsApi/status'#; s#\`/skills-api/agent#\`$FN/skillsApi/agent#" agents/profile-skills.js
sed -i "s#postJson('/owner-api'#postJson('$FN/ownerApi'#; s#\`/owner-api?#\`$FN/ownerApi?#; s#\`/oauth\${path}\`#\`$FN/oauth\${path}\`#" owner/owner-firebase.js
sed -i "s#if (host !== 'altarword.com' \&\& host !== 'altarword.com') return;#if (host !== 'altarword.com' \&\& host !== '$PREVIEW_HOST') return;#" shared/app-check.js
grep -q "$PREVIEW_HOST" shared/app-check.js
sed -i "s#'/api/config'#'/firebase-config.json'#g" owner/owner-firebase.js firebase.js
# Guest like / comment / share (Dec 25 fix): the site calls ${origin}/api/likePost etc., which only Vercel rewrites to the
# functions. Firebase Hosting has no such rewrite (it answered 404, so likes and comments never went through on the
# preview). The preview copy calls the function URLs directly; the functions allow the preview origin (ALLOWED_ORIGINS_EXTRA).
sed -i "s#\`\${window.location.origin}/api\` : '/api'#'$FN' : '$FN'#" firebase.js
grep -q "CLOUD_FUNCTIONS_BASE = typeof window !== 'undefined' ? '$FN'" firebase.js
grep -q "$FN/packsApi" packs/packs-api.js && grep -q "$FN/ownerApi" owner/owner-firebase.js && echo "preview-dist ready"
