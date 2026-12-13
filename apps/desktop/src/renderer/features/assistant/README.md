# Desktop assistant client

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The renderer binds the existing `executeAssistant` preload method once and
normalizes both directions through the Frontier Assistant contract. Replaced
bridges, methods, mismatched replies and private exceptions are withheld.
No key, provider SDK or filesystem access enters the renderer. Root composes
the shared drawer beside the original shell, reuses the existing Settings plan
approval component and sends configuration navigation through its existing
takeover guard. Local client disposal retires presentation, never backend work.
Eight local waits and a 14-second acknowledgment deadline keep the view
responsive. Late host results remain observed. Expiry or disposal does not send
Stop, replay a call or prove that original work ended.
Focused tests are separate from actual Desktop and live-provider qualification.

The Root's existing native plan-control slot can render an optional exact
permission reference. It reuses `HeadlessPlanApprovals` and the same original
preload methods for popup and chat; no new IPC or authority is exposed. The
reference/currentness callback stays in private UI composition and is never
serialized to a model or transport. Native list/open and final authorization
remain authoritative. Ordinary controls continue without a reference.

## Questions from an external assistant

`desktopQuestionClient` discovers the current host through original preload
methods, then reads/answers only in the selected workspace. It captures bridge
methods, pins the host and fences late replies after scope changes. No internal
provider key or focus grant is required. Local timeouts/disposal end delivery
waits, not backend work. Missing support invokes no alternate API.
