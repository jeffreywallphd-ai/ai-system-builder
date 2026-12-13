# App-defined questions

Use this guide when the assistant needs a bounded choice or form answer.
Install it with `SKILL.md` and the generated `mcp-tools.json` from the same
repository revision. A guide does not enable a tool or grant permission.

## Check current support

Use `aisb_request_user_input` only when the current host advertises it and the
requested template is available. The standard external MCP catalog does not yet
advertise this optional internal component. External client mapping and the
original asynchronous continuation require separate qualification.

The closed input is `templateId`. The fixed kinds are `workspace`, `sources`,
`data-licenses`, `training-settings` and `system-details`. A host can supply a
subset. It supplies the question, labels, fields, current saved-resource choices,
defaults and limits. Do not invent another template, change the schema or send
fields, actor IDs, deadlines, executors, approvals or permission flags.

If a template is unavailable, report the missing support. Ask a short nonsecret
question through the supported chat channel if appropriate. Do not ask the
person to type a structured payload. Credentials belong in secure Settings;
never request them through a form, chat, tool result or log.

## Keep the original request

Pending metadata identifies the original question. It contains no answer values
or permission. Use the app's original question controls. Do not start another
automation or model call while that request is pending. Keep the original
workspace, session, turn, request, revision and remaining deadline.

Repeated requests can describe the same pending question; they cannot replace
it, adopt a different question or extend its deadline. An uncertain original
dispatch requires its original reconciliation and settlement. Do not select a
fresh request to bypass it. Closing a question does not prove background work
stopped or grant permission to retry that work.

## Keep answers separate from permission

An answer can prepare a draft. It cannot approve data collection, publication,
execution, paid work, external transfer or larger runtime limits. Use the
existing exact plan, each-change and outbound approval controls when needed.
Approval references belong to those original controls, not ordinary form fields.
Before an answer can be sent to a model, the original outbound consent and
current actor checks still apply. This component alone proves no continuation,
human action, real-provider compatibility or final roadmap qualification.
