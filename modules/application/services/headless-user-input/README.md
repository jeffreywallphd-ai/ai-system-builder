# Pending original questions

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The private service retains at most eight original turn owners and one current
question per owner. It copies safe proposals through the neutral Headless codec,
mints request IDs, increments revisions and replaces only that original pending
question. Copied owners and different keys cannot alias an active original turn.
The original actor fields, plan coordinates and methods remain pinned.

Currentness and the original remaining deadline are checked before publication
and every read. Clock failure, backward time, changed identity, reentry, expiry
or withdrawal withholds data. Expired state is reclaimed on access or admission;
retention stays bounded even without further access. Retired keys cannot resume.
Accepted question data is detached and frozen. Node ingress rejects nested
proxies before descriptor reflection. The original host still authorizes before
entry and outward delivery; this service does not authenticate a human.

The same original owner records valid answer/cancel DTOs once. Required fields,
types, choices, exact context/revision and expiry use the neutral answer codec.
At most32 volatile reply records per original turn retain the original immutable
question and answer. Exact decoded JSON replay returns its original acknowledgement;
conflicts refuse. Superseded unanswered questions are stale. Historical retries
cannot replace a newer question. Full history refuses further publication rather
than evicting earlier replies; valid exact retries remain available. Public-style
question reads contain only question/status, while private result reads still
check the complete original target, currentness and deadline. Values carry no
permission and still need the original outbound consent before provider use.

Closing or withdrawing clears question and reply state only. It does not cancel,
stop, settle or release original backend work. There are no timers, providers,
general logs, storage writes or public host registration. The host must still
authenticate/authorize the actual submission channel. App transports, the drawer and A2UI are composed outside this owner.
Desktop and Managed hosts bind the original question tool and broker continuation
through shared composition. This owner does not register a transport or start
another provider turn. Original waiting is composed separately as described below.
See [the port](../../ports/headless-user-input/README.md) and the
[owning threat model](../../../../docs/security/headless-system-builder-threat-model.md).

## Host-defined question tool

`createHeadlessQuestionToolBroker` privately decorates the actual finite broker
and original question turn. Installed host code supplies copied neutral forms
for workspace, sources, data licenses, training settings or system details.
Their purpose must match that fixed template kind. The model selects only a
template ID; fields, labels, resource choices, defaults and limits come from
the host. Approval references and credential entry are excluded from templates.
The shared Node passive-data fence preserves the existing owner ingress checks.

The optional tool returns values-free pending metadata. Actual inputs remain
in the original owner and drawer. Repeated asks can read the same exact pending
question without replacing it; a different or independently created pending
question is not adopted. Pending input prevents further model-tool effects.
The facade serializes original calls, preserves their exact outcomes and fences
unknown dispatch without a reset, retry, Stop or settlement claim. Original
backend controls remain with their actual business owner.
After publication entry, an unavailable or incomplete acknowledgement can still
follow a saved pending question. It retains the uncertainty fence. Only the
original owner's exact capacity refusal proves publication did not occur.

Existing discovery metadata is copied without schema changes. The measured
largest original mode has 34 tools and 204602 serialized bytes. One extra card
fits the unchanged 256KiB limit; the application ceiling is 35. Larger, duplicate,
malformed or active catalogs remain unavailable. Source methods and current
callbacks stay pinned; expiry and private reply capacity remain owner checks.

Desktop and Managed Roots select this component through the shared current
template reader. Resource choices come from the currently authorized workspace.
Its component tests establish the private broker boundary; separate protocol and
actual host programs qualify the composed workflows. See the
[client guide](../../../../docs/diagnostics/headless-client-skill.md).
The adapter adds no standalone provider request, timer, external MCP registration
or persistence.

## Original local wait

The owner supplies one private, coalesced change listener per original turn.
Notifications contain no question or answer data. The separate
`createOriginalHeadlessUserInputWait` rereads the actual owner and exact original
target. It uses the captured native signal and the remaining original deadline,
one listener and one timer. It does not poll, call a provider or mint admission.
Already-recorded answers need no subscription. Supersession, expiry, withdrawal,
changed methods/context and invalid answers cannot resume the wait.

The wait removes its own observer, abort listener and timer. Unsupported source
returns or a lost registration/cleanup acknowledgement withhold local completion.
Its `isSettled` describes only that local frame, independently of old business
authority. It cannot settle any provider, native worker, other invocation or lease.
The host must register the actual frame before publication and retain every
other original completion participant. The composed private result carries
the exact validated recorded values for an answer, or cancellation without
values. The original bounded loop still applies its outbound projector and
current disclosure policy before provider continuation. Public acknowledgements
stay values-free. Form submission grants no transfer or action permission.

`headless-external-question-channel` retains at most eight volatile host-issued
locators with their original owner/deadline. It accepts fixed template names,
reauthorizes current callers, preserves exact replay and fences final delivery
and submission after callbacks. Expired locators cannot reconstruct owners.
The private host factory, not this bookkeeping service, proves native retirement.
Known empty preparation is busy; unavailable or malformed source data is not
reported as ordinary loading. App question access needs no model-provider key.

The finite `captureExternalQuestionPublication` helper protects the Node result
boundary before neutral decoding: exact own data fields, no proxy/accessor or
active nested value, detached result and captured strict synchronous publication
fence. It is neither authorization nor native cleanup evidence. Pure contracts
and the sandboxed preload remain Node-free.

The question broker also accepts a trusted private `resolveTemplate` instead of
static forms. An empty static array is required in that mode. It runs only for
one of the five fixed template IDs, under the original call's exclusivity,
deadline and currentness checks. Discovery reads no metadata. A resolved form is
copied and validated before publication; an unavailable source publishes nothing.
Unknown or modified Promise returns stay pending without invoking then hooks or
claiming original read completion. Ordinary answers still grant no permission.
