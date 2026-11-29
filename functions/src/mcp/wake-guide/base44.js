const { WEBHOOK_STEPS, PEEK, END_TEST, VERIFY_NODE } = require('./common');

module.exports = {
  host: 'base44',
  title: 'Base44',
  way: 'webhook',
  steps: [
    'Webhook (best): create a workflow with a Webhook trigger and copy its URL. Workflows with webhooks need the Builder plan or higher.',
    ...WEBHOOK_STEPS.slice(1),
    'Without webhooks: a Schedule workflow every 5 minutes (Base44\'s shortest gap) calls the peek first and only goes on to the agent step when changed is true.',
    'Security: keep only a wake token (aww_) in the workflow\'s secret for peeks. Do not keep your full awk_ key in a settings or config record.',
  ],
  peek: PEEK,
  code: VERIFY_NODE,
  cost: 'A webhook wake costs one workflow run per bundle of news. A 5-minute schedule runs 288 times a day; Base44 bills about 1 credit per 10 steps, and the peek-first check keeps empty runs to one or two steps.',
  test: END_TEST.webhook,
};
