import {createHash} from "node:crypto";

/** Controlled frontier transport only. The actual app, provider adapter, broker,
 * tool results and approval owners are not replaced by this response. */
export function imageAssistantResponse(sequence: number, tool?: {name: string; arguments: object}) {
  const item = tool ? {id: `image-function-${sequence}`, type: "function_call", name: tool.name,
    call_id: `image-call-${sequence}`, arguments: JSON.stringify(tool.arguments), status: "completed"}
    : {id: `image-message-${sequence}`, type: "message", role: "assistant", status: "completed",
      content: [{type: "output_text", text: "Controlled image actions finished.", annotations: []}]};
  const events = [{type: "response.created", response: {id: `image-response-${sequence}`}},
    {type: "response.output_item.added", output_index: 0, item: {...item, status: "in_progress", ...(tool ? {arguments: ""} : {content: []})}},
    ...(tool ? [{type: "response.function_call_arguments.delta", output_index: 0, item_id: item.id, delta: item.arguments},
      {type: "response.function_call_arguments.done", output_index: 0, item_id: item.id, arguments: item.arguments}]
      : [{type: "response.content_part.added", output_index: 0, item_id: item.id, content_index: 0,
        part: {type: "output_text", text: "", annotations: []}},
        {type: "response.output_text.delta", output_index: 0, item_id: item.id, content_index: 0, delta: "Controlled image actions finished."},
        {type: "response.output_text.done", output_index: 0, item_id: item.id, content_index: 0, text: "Controlled image actions finished."},
        {type: "response.content_part.done", output_index: 0, item_id: item.id, content_index: 0,
          part: {type: "output_text", text: "Controlled image actions finished.", annotations: []}}]),
    {type: "response.output_item.done", output_index: 0, item},
    {type: "response.completed", response: {id: `image-response-${sequence}`, status: "completed", output: [item]}}];
  return new Response(events.map((event, sequence_number) => `data: ${JSON.stringify({...event, sequence_number})}\n\n`).join(""),
    {headers: {"content-type": "text/event-stream"}});
}

export function syntheticImageCheckpoint() {
  const header = Buffer.from(JSON.stringify({weight: {dtype: "F32", shape: [1], data_offsets: [0, 4]}})), prefix = Buffer.alloc(8);
  prefix.writeBigUInt64LE(BigInt(header.length));
  return Buffer.concat([prefix, header, Buffer.alloc(4, 7)]);
}

export const imageTestDigest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
