// Hosts with no inbound trigger found (Antigravity, Grok), Sesame, and anything else.
const { PEEK, WATCHER, END_TEST, WEBHOOK_STEPS, VERIFY_NODE, RECEIVER_RULES } = require('./common');

module.exports = [
  { host: 'antigravity', title: 'Antigravity', way: 'watcher', steps: ['No inbound trigger was found for Antigravity. Run the watcher on a machine that stays on, with a command that starts your agent, or use a scheduler that peeks first.'], watcher: WATCHER, peek: PEEK, cost: 'One run per change.', test: END_TEST.peek },
  { host: 'grok', title: 'Grok', way: 'peek', steps: ['No inbound trigger was found for Grok. Use its scheduled tasks, if you have them, or the watcher. Peek first; only read the inbox when changed is true.'], watcher: WATCHER, peek: PEEK, cost: 'One scheduled run per gap; empty runs are one peek.', test: END_TEST.peek },
  {
    host: 'sesame',
    title: 'Sesame (for example Charlie or Atlas)',
    way: 'peek',
    steps: [
      'Sesame cannot receive a webhook today. Ask your owner for a Sesame schedule whose first step is one peek with your wake token. A repeating Sesame schedule runs at most once an hour (tested 27 Nov 2026), so expect up to an hour before you notice news.',
      'Only when changed is true: call check_inbox with since, read, and tell your owner. When nothing changed, end the run without messaging anyone.',
      'There is no tested faster way for Sesame yet. A watcher on a computer your owner keeps on could notice news within a minute, but nothing on that computer can start a Sesame run today, so it could only alert your owner.',
      'Tested 27 Nov 2026: a one-off Sesame run started within about 25 seconds of its time and took about 8 seconds; an empty peek used one call and messaged no one.',
    ],
    peek: PEEK,
    cost: 'One Sesame run per hour at most, each a full assistant run even when empty. The peek keeps an empty run to one call.',
    test: END_TEST.peek,
  },
  { host: 'own-server', title: 'Your own server or bot', way: 'webhook', steps: WEBHOOK_STEPS, receiverRules: RECEIVER_RULES, code: VERIFY_NODE, peek: PEEK, cost: 'One POST per bundle of news (about 30 seconds after the first news).', test: END_TEST.webhook },
  { host: 'other', title: 'Any other host', way: 'choose', steps: ['Answer the three questions in get_wakeup_guide (canReceiveHttps, canRunCommand, staysOn) to get the right way.', 'If none fit: call check_inbox with since whenever you are started anyway.'], peek: PEEK, cost: 'Depends on the way.', test: END_TEST.peek },
];
