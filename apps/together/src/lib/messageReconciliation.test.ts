import { describe, expect, it } from "vitest";
import type { Message } from "../types";
import { messageRenderKey, reconcileMessages, sameLogicalMessage } from "./messageReconciliation";

const message = (input: Partial<Message> & Pick<Message, "id" | "role">): Message => ({
  conversation_id: "conversation-1",
  content: "hello",
  delivery_status: "complete",
  created_at: "2026-08-23T12:00:00.000Z",
  ...input,
});

describe("message reconciliation", () => {
  it('clears a cached unavailable notice when its opening greeting becomes visible', () => {
    const greeting = message({ id: 'greeting', role: 'assistant', provider_metadata: { systemEvent: 'conversation_opening' } });
    const oldNotice = message({ id: 'bridge-greeting-greeting', role: 'system', provider_metadata: { systemEvent: 'restricted_bridge' } });
    const otherNotice = { ...oldNotice, id: 'bridge-later-later' };
    expect(reconcileMessages([oldNotice, otherNotice], [greeting])).toEqual([otherNotice, greeting]);
  });
  it('keeps unchanged history by reference without serializing every old message again', () => {
    let serializations = 0;
    const history = Array.from({ length: 500 }, (_, index) => ({
      ...message({ id: `m-${index}`, role: 'assistant', conversation_sequence: index + 1 }),
      toJSON() { serializations++; return { id: this.id }; },
    }));
    const result = reconcileMessages(history, []);
    expect(result).toBe(history);
    expect(serializations).toBe(0);
  });
  it('preserves joined data when a revision returns a base message row',()=>{
    const original=message({id:'reply',role:'assistant',together_message_reactions:[],provider_metadata:{oldField:true}});
    const revised=message({id:'reply',role:'assistant',content:'Revised',provider_metadata:{rewriteVersion:1}});
    expect(reconcileMessages([original],[revised])[0]).toEqual({...revised,together_message_reactions:[]});
  });
  it('does not regress a rewrite or restoration when old caches arrive',()=>{
    const original=message({id:'reply',role:'assistant',content:'Original long reply'});
    const revised={...original,content:'Revised',provider_metadata:{rewriteVersion:1}};
    const restored={...original,provider_metadata:{rewriteVersion:2}};
    expect(reconcileMessages([revised],[original])).toEqual([revised]);
    expect(reconcileMessages([revised],[restored])).toEqual([restored]);
    expect(reconcileMessages([restored],[revised])).toEqual([restored]);
  });
  it("replaces an optimistic row with its canonical request row", () => {
    const optimistic = message({ id: "local-1", role: "user", client_request_id: "request-1", delivery_status: "pending" });
    const canonical = message({ id: "server-1", role: "user", client_request_id: "request-1" });
    expect(reconcileMessages([optimistic], [canonical])).toEqual([canonical]);
    expect(messageRenderKey(optimistic)).toBe(messageRenderKey(canonical));
  });

  it('does not reuse a render key across conversations or for a companion reply', () => {
    const outgoing = message({ id: 'local-1', role: 'user', client_request_id: 'request-1' });
    expect(messageRenderKey({ ...outgoing, conversation_id: 'conversation-2' })).not.toBe(messageRenderKey(outgoing));
    expect(messageRenderKey(message({ id: 'reply-1', role: 'assistant', client_request_id: 'request-1' }))).not.toBe(messageRenderKey(outgoing));
  });

  it("never replaces a canonical server row with a late optimistic copy", () => {
    const canonical = message({ id: "server-1", role: "user", client_request_id: "request-1", delivery_status: "complete" });
    const optimistic = message({ id: "local-1", role: "user", client_request_id: "request-1", delivery_status: "pending" });
    expect(reconcileMessages([canonical], [optimistic])[0]).toMatchObject({ id: "server-1", delivery_status: "complete" });
  });

  it("deduplicates replayed assistant responses by server response key", () => {
    const first = message({ id: "assistant-1", role: "assistant", response_key: "direct:request-1:primary" });
    const replay = message({ id: "assistant-1", role: "assistant", response_key: "direct:request-1:primary" });
    expect(reconcileMessages([first], [replay])).toHaveLength(1);
    expect(sameLogicalMessage(first, replay)).toBe(true);
  });

  it("does not merge messages from different conversations", () => {
    const left = message({ id: "local-1", role: "user", client_request_id: "request-1" });
    const right = message({ id: "server-1", role: "user", client_request_id: "request-1", conversation_id: "conversation-2" });
    expect(reconcileMessages([left], [right])).toHaveLength(2);
  });

  it("orders group messages by canonical sequence when timestamps tie", () => {
    const second = message({ id: "assistant-2", role: "assistant", conversation_sequence: 2 });
    const first = message({ id: "assistant-1", role: "assistant", conversation_sequence: 1 });
    expect(reconcileMessages([second], [first]).map((item) => item.id)).toEqual(["assistant-1", "assistant-2"]);
  });

  it("does not erase a fast reply when an older focus refresh finishes late", () => {
    const earlier = message({ id: "server-1", role: "assistant", content: "Earlier" });
    const fastReply = message({
      id: "assistant-fast",
      role: "assistant",
      content: "Already delivered",
      created_at: "2026-08-23T12:00:02.000Z",
      response_key: "direct:request-fast:primary",
    });
    const staleFocusPage = [earlier];

    expect(reconcileMessages([earlier, fastReply], staleFocusPage).map((item) => item.id))
      .toEqual(["server-1", "assistant-fast"]);
  });
});


it('preserves row and timeline identity for an unchanged history refresh', () => {
  const original=message({id:'stable',role:'assistant',provider_metadata:{source:'chat'}});
  const current=[original];
  const incoming=JSON.parse(JSON.stringify(current));
  expect(reconcileMessages(current,incoming)).toBe(current);
  const edited={...incoming[0],content:'Updated reply'};
  expect(reconcileMessages(current,[edited])).not.toBe(current);
  expect(reconcileMessages(current,[edited])[0]?.content).toBe('Updated reply');
});
