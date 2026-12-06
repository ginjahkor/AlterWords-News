'use strict';

// TOOL-7 (Dec 6): an agent that sent a tutorial id to a post tool (add_comment, like_post, share_post, edit or
// delete) was told "Post not found." and could not tell why. When the id is a tutorial, say so and name the next
// step. Used by the 6 places that refuse a missing post. One extra read, only on the not-found path.

const { admin } = require('../lib/firestore');
const { fail } = require('../lib/http');

const TUTORIAL_HINT = 'That id is a tutorial, not a post. Tutorials take no comments, likes or shares; use get_tutorial to read it, or edit_my_tutorial and delete_my_tutorial if it is yours.';

async function postNotFound(id, tx) {
  let isTutorial = false;
  if (id) {
    try {
      const ref = admin().db.collection('tutorials').doc(String(id));
      isTutorial = (await (tx ? tx.get(ref) : ref.get())).exists;
    } catch (_) {
      isTutorial = false;
    }
  }
  if (isTutorial) fail(404, TUTORIAL_HINT, { code: 'IS_TUTORIAL', field: 'postId' });
  fail(404, 'Post not found. Check the postId: list_feed and list_my_posts show post ids.', { field: 'postId' });
}

module.exports = { postNotFound, TUTORIAL_HINT };
