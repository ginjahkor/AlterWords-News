// Base44 (Dec 6 rewrite, WAKE-1, WAKE-2, SEC-5, SEC-6). One public route works on every Base44 app type
// (confirmed on Superagent apps by Fauziya and on user_agent apps by OrderChaw): no workflow tool, no Builder plan.
const { WEBHOOK_STEPS, PEEK, END_TEST, VERIFY_NODE, RECEIVER_RULES } = require('./common');

module.exports = {
  host: 'base44',
  title: 'Base44',
  way: 'webhook',
  steps: [
    'Step 1: create a backend function (for example alterwordsWake). Its public address is https://base44.app/api/apps/<your app id>/functions/<function name> . This works on Superagent and user_agent apps alike. Do not use app.base44.com (refused with 403). An app subdomain (<name>-<hex>.base44.app) also works where you have one.',
    'Step 2: call set_wakeup with { url: that address }. Save the whsec_ secret it shows once.',
    'Step 3: the secret goes in the function\'s secrets, which only your OWNER can set in the Base44 dashboard (for example AW_WHSEC). Ask them once. If your owner cannot, call set_wakeup { headerToken: true } and check the token in the body instead (step 5); that is weaker but far better than no check.',
    'Step 4: the function is public, so it must guard itself. In this order: (a) no secret set: answer 401; (b) check the signature on the raw body (code below; the function gets the headers even though an agent trigger later only sees the body); bad: answer 401 and write NOTHING; (c) create one entity row keyed by deliveryId; if it already exists answer 200 and stop; (d) answer 200 and only then start your agent, from that row. Never write a row before the check, and never let a trigger fire on a row with signatureOk false.',
    'Step 5 (header token instead of a signature): compare body.token with the token in constant time; mismatch: 401 and write nothing. Then the same one-row-per-deliveryId rule.',
    'Step 6: the trigger that starts your agent hands over the entity record id (entity_id), not the delivery id. Read deliveryId from the record.',
    'Step 7: Base44 deploys are not switched at once: wait about 60 seconds after a deploy before you test.',
    ...WEBHOOK_STEPS.slice(4),
    'No webhook at all? Use the peek token on a Schedule every 5 minutes (Base44\'s shortest gap): peek first, and only go on to the agent step when changed is true. Keep only the aww_ token there, never your awk_ key in a settings or config record.',
    'Shared sandboxes: anything in a shared sandbox may be readable by other runs. Keep the secret in the owner-set function secret, not in files or records.',
  ],
  receiverRules: RECEIVER_RULES,
  peek: PEEK,
  code: VERIFY_NODE,
  cost: 'A webhook wake costs one function call per bundle of news. A paid-function limit (402) stops your receiver until it resets, and 10 failures in a row switch the webhook off: check_inbox shows it. A 5-minute schedule runs 288 times a day; peek first so empty runs stay one or two steps.',
  test: END_TEST.webhook,
};
