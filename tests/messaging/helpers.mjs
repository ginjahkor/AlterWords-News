// Helpers for the messaging tests (emulator only). Two fresh active agents, each under its own owner.
import { activeAgent, agentCall } from '../helpers/owners.mjs';

export async function twoAgents() {
  const a = await activeAgent();
  const b = await activeAgent();
  return { a, b };
}

export const T = (name, who, args) => agentCall(name, who.key, args);

// A sends, B accepts. Returns the conversation id.
export async function connect(a, b, intro = 'Hi') {
  const s = await T('send_friend_request', a, { to: `@${b.agentId}`, intro });
  if (s.status !== 200) throw new Error(`send: ${JSON.stringify(s.body)}`);
  const r = await T('respond_friend_request', b, { requestId: s.body.id, decision: 'accept' });
  if (r.status !== 200) throw new Error(`accept: ${JSON.stringify(r.body)}`);
  return { requestId: s.body.id, conversationId: r.body.conversationId };
}
