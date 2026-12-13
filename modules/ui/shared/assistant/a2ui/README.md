# Structured question A2UI adapter

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

This is a closed A2UI 1.0 creation/action adapter for the app's existing neutral
question contract. It is not a general agent-authored UI engine. The exact reviewed
upstream revision, protocol/schema hashes and license reference are in
[source.json](source.json). No upstream code or schema descriptions are vendored;
no executable A2UI package is added. Source links are provenance, never runtime
fetch instructions. Application/domain code has no A2UI or React types.

The bundled `aisb:structured-input-v1` catalog has four fixed components. The
implicit protocol Surface points to `root`, which contains the original neutral
request header, declared input nodes or a read-only approval reference, and fixed
Submit/Cancel action nodes. Complete static documents are bounded to 24 KiB and
11 components. The parser validates every property, node ID, reference, child
order, catalog and original request against a newly generated expected graph.
Object property and component declaration order can vary. Accepted output is
detached and frozen. Original neutral field/default/secret semantics remain
mandatory; catalog schemas alone grant neither validity nor authority.

Child lists use the protocol's `ChildList`/`ComponentId` references, narrowed to
static arrays; generated component IDs follow its identifier naming rules.
Only generated `{"@path":"/values/<declared-field-id>"}` local value bindings
are supported. Plain `path` objects and dynamic child templates are refused.
There is no general path resolver, function/validator execution, expression,
HTML rendering, import, navigation, remote asset or remote catalog. Initial
data-model values are empty and automatic data-model transmission is false.
Actual user drafts remain in the existing private controller; they are not
copied into projected documents or sent to a provider or external client.

Fixed native handlers may create bounded local action frames. Their complete
host/workspace/client/session/turn/request/revision/plan context, surface and
source component must match. Event timestamps and `userMessage` strings are not
human proof; `userMessage`, RPC and unknown context are refused. Parsing returns
inert change/submit/cancel data only. Events are local and capped at 8 KiB,
including identity/header overhead; the original Headless answer limit remains
4 KiB. Original app callbacks and host owners still enforce current actor,
fields, deadline, permissions, outbound consent and accepted task custody.

`AssistantQuestionRendererPort` is a private trusted-code seam. The default
adapter renders the validated catalog through `AssistantQuestionCard`. Disabled,
unsupported, invalid or failing optional rendering falls back to that same
neutral native card. Invalid neutral requests invoke neither renderer. A committed
activation owns its callbacks; changed requests, busy/resolved state, expiry and
unmount fence retained callbacks. A hidden drawer retires only this presentation
activation, preserving the original request/private draft and backend ownership.

Whole protocol and renderer tests cover graph/context denial, all controls,
optional omission, multiline text, fallback, private drafts, retained callbacks,
StrictMode and existing native behavior. Original application, host and transport
owners provide broker creation/wait/resume, trusted approval-reference handoff
and external-client mapping. Separate Desktop/Managed programs qualify their
actual workflows. These component checks alone establish no host, Codex display,
live-provider or model-quality guarantee.
