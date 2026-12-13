import {types} from "node:util";

/** Node ingress only. Apply to question fields, never ordinary 32 KiB chat.
 * Pure contracts subsequently validate their complete closed data schemas. */
export function isPassiveHeadlessQuestionData(value: unknown): boolean {
  let nodes = 0;
  const seen = new Set<object>();
  const visit = (v: unknown, depth: number): boolean => {
    if (++nodes > 4096 || depth > 12 || types.isProxy(v)) return false;
    if (v === null || typeof v === "boolean") return true;
    if (typeof v === "number") return Number.isFinite(v);
    if (typeof v === "string") return v.length <= 2048;
    if (!v || typeof v !== "object" || seen.has(v)) return false;
    seen.add(v);
    try {
      const array = Array.isArray(v), prototype = Object.getPrototypeOf(v), keys = Reflect.ownKeys(v);
      if (array ? prototype !== Array.prototype || v.length > 128 || keys.length !== v.length + 1 :
          prototype !== Object.prototype && prototype !== null || keys.length > 128) return false;
      return keys.every(key => {
        if (array && key === "length") return true;
        if (typeof key !== "string" || ["__proto__", "prototype", "constructor"].includes(key)) return false;
        const field = Object.getOwnPropertyDescriptor(v, key);
        return !!field && "value" in field && field.enumerable && visit(field.value, depth + 1);
      });
    } finally {seen.delete(v);}
  };
  try {return visit(value, 0);} catch {return false;}
}
function field(value: unknown, key: string): {value: unknown; present: boolean} | undefined {
  if (!value || typeof value !== "object" || types.isProxy(value)) return;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor) return {value: undefined, present: false};
  return "value" in descriptor && descriptor.enumerable ? {value: descriptor.value, present: true} : undefined;
}
export function hasPassiveQuestionRequest(raw: unknown): boolean {
  try {
    const payload = field(raw, "payload"); if (!payload?.present) return false;
    const answer = field(payload.value, "answer");
    return !!answer && (!answer.present || isPassiveHeadlessQuestionData(answer.value));
  } catch {return false;}
}
export function hasPassiveQuestionResponse(raw: unknown): boolean {
  try {
    const value = field(raw, "value"); if (!value) return false;
    if (!value.present) return true; // The complete codec checks failure envelopes.
    const question = field(value.value, "question"), receipt = field(value.value, "questionReceipt");
    return !!question && !!receipt && (!question.present || isPassiveHeadlessQuestionData(question.value)) && (!receipt.present || isPassiveHeadlessQuestionData(receipt.value));
  } catch {return false;}
}
