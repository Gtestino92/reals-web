import type { Outgoing } from './deliveryQueue';
export { confirmsOutgoing, type Outgoing } from './deliveryQueue';
export function messageRequest(chatId: string, o: Outgoing): { path: string; body: unknown } {
  if (o.kind === 'audio') {
    if (!o.file) throw new Error('Audio intent is still being prepared');
    const body = new FormData(); body.append('file', o.file, 'recording.m4a'); body.append('clientMessageId', o.clientMessageId);
    if (o.replyTo) { body.append('replyToType', o.replyTo.type); body.append('replyToTargetId', o.replyTo.targetId); }
    return { path: `/chats/${chatId}/audio-messages`, body };
  }
  return { path: `/chats/${chatId}/messages`, body: { content: o.content, clientMessageId: o.clientMessageId, ...(o.replyTo ? { replyTo: o.replyTo } : {}) } };
}
