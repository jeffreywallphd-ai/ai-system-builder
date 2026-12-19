> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# Shared application styles

Desktop and Managed keep one mounted header with the same workspace selector,
version chooser and page actions across appearances. In Redesigned the brand
and current workspace form a separate header above the wide navigation.
Align the workspace selector and explicit Change button in one row, including
with long names. Reserve space for workspace errors before the first menu item.
The independent page toolbar identifies the visible route only where there is
one. Keep the version, assistant, notifications and Settings reachable. The
compact layout stacks the groups and keeps the keyboard-operated menu.
The collapsed sidebar retains its own control and accessible application title.

The `data-ui-theme` attribute is present on the shell only for Redesigned.
Scope its Light and Dark tokens to navigation, the chooser portal,
the workspace gate, Home, Data Management, Context, Models, Settings, Managed Security, the Desktop runtime
footer, notifications, the assistant, plan and takeover consent portals, the revoke control and read-only saved summaries. Label the active workspace while another choice is pending.
The gate pairs its original selection and creation areas at wide widths and
stacks them when space is limited. Keep the same provider, authorization
checks, Foundation assets option and current error messages. Keep
identical geometry in both appearances. Preserve Classic, authored forms and
the document palette. The decorative layered mark uses shared CSS with the
original brand image as a fallback, including in forced colors. The logo
continues to open Home.

Home retains both clients' existing workspace controls and counts. Keep the
six illustrated destination cards decorative, with distinct text and actual
buttons underneath. Managed also keeps its own Security destination. Use
container width for the layout so expanded, collapsed and compact navigation
can share the same grid. Forced colors retain each original text action.
Never use an illustration as dashboard data or as an extra navigation target.

Data Management uses `components/data-workspace.css` in both hosts. Keep the
page palette, dashboard and primary tabs on the persistent page so changing
tabs leaves their layout steady. Keep the shared source list and file input
in their keyboard order. At wide widths the third step can sit alongside
the first two. At narrow widths stack the steps and wrap the four tabs
into two rows in their existing order. Retain the system palette and native focus cues.

Keep remote access, repository names and license details in the same
guided panel. Long names and file paths wrap inside each control. Keep
the keyboard focus outline around Advanced settings. The picker owns the
current loading, denial and selection states in both appearances.

Artifact Browser uses `components/artifact-workspace.css` for the existing
Desktop cards and Managed selections. Link each action to the visible item
and preserve the separate inline and dialog detail views. Restrict modal
tokens to the existing detail and typed confirmation portals. Long names
can wrap. Keep the original preview bounds, focus order, confirmation and
workspace retirement behavior.

Models shares the persistent page and dashboard treatment in
`components/data-workspace.css`. Desktop retains its tabbed layout while
Managed keeps browse results, inventory and diagnostics together. Apply
`components/model-workspace.css` to the existing filters and result cards.
Keep record IDs with inventory actions. Both hosts use a shared details dialog
style. Match the existing Desktop typed confirmation with the same palette.
The Managed browser confirmation keeps its original native appearance.
Keep result identifiers adjacent to their associated commands. Long model
names and inert provider text wrap within the current panel.

Context uses the same persistent dashboard and tab styling as Data Management.
The shared studio remains the only workflow owner on both hosts. Scope its
palette to the direct page container and its existing review portal. Leave
all three tabs mounted with their original visibility and focus rules.
Saved Context details and typed delete confirmations share the artifact
dialog surfaces. Limit Context-specific styling to the matching cards,
citation lists, retrieval fields and actions. Leave the modal stack,
source links, retrieval settings and deletion decisions with their owners.

Dataset Review uses a named scrollable table and the shared review dialog.
Keep all row actions available on narrow pages in the redesigned view.
The table scrolls within its own region. The reading area and controls remain
reachable when long content, magnification or limited height require scrolling.
Apply dialog colors only to this portal and honor system contrast settings.

Image Generation uses the same dashboard, numbered steps and manual themes.
When a model select is narrow, show its existing caption on a wrapping line.
The native field keeps its label and value. Never display the underlying value.
Both hosts retain their own prompt, sampler, reference, validation and action
controls. Use `components/image-workspace.css` for the image form and existing
result area. Keep readiness, server inventory and resource status distinct.
Allow Desktop's existing enlarged preview to use up to 80rem. Apply its palette
to the shared dialog under the document body. Keep the gallery scrollable and
avoid cropping. A decoding failure belongs only to the affected preview.

Dataset Preparation keeps the four current stages in their original reading
order. Share its numbered steps,
focus styling and field geometry with the Desktop training workflow.
`components/preparation-workspace.css` owns the shared sequence, while the
Desktop renderer owns its model-specific fields and review presentation. Let grouped
files, local saved settings, optional tuning and the output shape editor
wrap with the width of the Data Management page. Preserve native inputs,
current task help, pending and disabled states and the separate review and
approval actions.

Settings uses the same manual page palette in both applications. Keep the
current summary, sections, help and disabled controls visible. Pair labels
and controls when space permits. Let long guidance and help text wrap in
the form. The original setting owners keep readback, retries and masking.
Preserve the password fields and clear drafts only under the existing rules.
Keep Desktop folder selection, local software controls and Managed server
requests with their original clients.

Managed Security and the Desktop runtime footer share the approved palette.
Keep the host-specific layout in each renderer. Show only the listener and
certificate information returned by the current security read. Retain the
original trust guidance and the explicit refresh action. The Desktop
runtime footer keeps its original status, logs and action controls.

`application.css` is the canonical visual entrypoint for the desktop and thin-client React surfaces. It owns the cross-surface corporate palette, reset, typography, layout primitives, application shell, controls, badges, surfaces, tabs, home presentation, and reusable feature-surface rules.

Keep the import order token-first. Add a rule here only when both application surfaces use the pattern or when it is an intentionally shared `ui-*` primitive. Keep desktop-only runtime, dataset-preparation, and settings extensions in the desktop renderer style tree.

Do not recreate app-local copies of a shared stylesheet. Both app entrypoints should import `application.css`, and changes to shared rules should be verified in both builds and viewport shapes.

System Builder, its asset picker and composition preview suppress cosmetic
animations/transitions when reduced motion is requested, including shared controls
inside those surfaces. Status meaning remains available as text. The real-host
browse qualification checks computed motion, contrast, semantics and narrow reflow
on both desktop and thin client.
The main reading surface is opaque, so decorative backgrounds cannot obscure
text contrast or make its automated measurement indeterminate.

Page headers and the Home workspace card use the shared `page-dashboard`
surface instead of decorative artwork. Keep metric cards responsive,
text-labeled, and based on authoritative scoped reads. Page dashboards stay in
the right header column, including Home beside its workspace controls. Metric
cards use one fixed width based on the longest label rather than stretching to
fill the column, and Home keeps its four metrics in an explicit two-by-two
grid. Do not reintroduce
The summaries are hidden at small-screen widths so primary page controls retain
the viewport. Do not reintroduce shell-level or Home hero images as a substitute
for current workspace state.

Home workspace controls stay within the copy column: selector/change controls
wrap, and workspace creation uses the following row. Long names and active
workspace controls must not overflow beneath the summary cards or block pointer
access. Verify the real Home-to-create journey with an existing workspace.

Unselected tabs retain a visible border so the complete tab set reads as interactive. Wide-screen navigation groups use semantic disclosure controls, and collapsing the global sidebar must allow the content container to use the reclaimed width. Colored type badges and action icons are shared primitives: use them alongside text, not as unlabeled substitutes.

Guided multi-step tasks use the shared `WorkflowSequence` and `WorkflowStep` components with the `ui-workflow` visual layer. Reuse that sequence for ordered conceptual stages, connecting rails, active-step emphasis, responsive field grids, and review/action surfaces. Feature components continue to own their fields, validation, state, and side effects; the shared workflow primitive owns presentation and accessible section structure only.

Form controls must use the shared primary blue-and-dark visual language.
`controls.css` removes browser-native fieldset, radio, checkbox, and file-button
chrome so operating-system colors cannot leak into product forms. Use
`ui-choice-group`, `ui-choice-list`, and `ui-choice` for selectable options,
`ui-file-input` for file selection, and an explicit `ui-button` class for
actions. Semantic warning colors remain reserved for warning state; they are
not a form-control theme.


Page dashboard details live inside the metric description so assistive technology
can associate them with its term. Keep their normal wrapping, small text and
normal weight explicit rather than inheriting the large numeric value styling.


Reduced-motion preference suppresses cosmetic transitions/animations throughout
shared shell descendants and their pseudo-elements; loading and status text
remain visible. At narrow viewport widths the header scrolls normally, so a
multirow workspace header cannot cover controls at native zoom. Wide headers
retain their sticky position.


Shell, metric, panel, tab-body and numbered workflow reading surfaces use opaque
solid dark backgrounds. Keep decorative rails, borders and shadows separate from
text backdrops so real contrast stays deterministic on both host renderers.

Selected navigation, tiny type badges and empty-state text also use solid dark
backings. Badge foreground and border retain the type color. Primary-button hover
uses a darker mix of the primary blue so white normal-size text retains contrast;
outline/destructive control semantics and shared focus rings remain distinct.

Glossary help buttons set an explicit unit line height: inherited body line
height can place their small glyph outside the button's opaque background.

The custom file chooser retains an opaque, correctly spaced label backing and
shows a focus ring when its native input receives keyboard focus. A named set of
customization target buttons uses an explicit group role.

Workflow numbers use outlined pills over opaque step cards. The dashed connector
paints behind those cards, preserving the steps' existing stacking order and
keeping it out of numeral backdrops. Text numbers retain normal-text contrast;
real host checks sample first, active and default number interiors in device pixels.

The nested Asset Library tabs share the keyboard and panel behavior of the
other tabs. Leave the existing card grid in its original unpadded list area.

Assets keeps a persistent page header and one tab list through all five
sections. In Browse, keep filter order, card identity, source cues and
version links. Scope detail and confirmation rules to the two manual
dialogs mounted under the body. Preserve the separate saved window.
In Import Assets, keep the starter, package inspection, evidence, exact
capability review and installed records readable at narrow widths. Use
the current decision as text independently of the issue colors.

Keep the nine manual Studio sections in order. Use flexible editor columns
and preserve access to the original fields. At wide widths the Saved cards
align as rows, with explicit identity, revision and Open in Studio. Keep
preloaded saved-window content outside the manual styling scope.

Customizations uses the same ordered manual sections. Keep the searchable
base options distinct from editable copies. Make read-only source focusable,
keep the chosen version visible, and identify the exact proposed asset in
each confirmation. The manual dialogs use the shell palette in their portal.

Systems keeps its primary tabs and the manual page palette across Manage,
Compose and Publish. Keep the three Compose entries in document order and
let the Manage list respond to the available panel width, including the open
sidebar. Keep each column label visible on compact rows and apply the same
manual palette to the existing preview, Duplicate and Delete dialogs.
The redesigned Canvas follows the selected visual layer. Keep the full
hierarchy in Layers, mark the active path in the breadcrumb and show keyboard
focus inside the visible branch. Preserve the responsive and collapsed panel
states. Classic retains its original full view and focus command.
Give the Layers destination enough room to wrap, including an exact caption
for a repeated parent or region name. Apply the same manual palette to the
existing Add element and removal dialogs. Keep the picker and its actions
within the current viewport.

Asset card/detail headers wrap their title and source badge when space is tight.
Badges keep intrinsic width; long titles can break within the available width.
Actual wide,320px and native-zoom checks reject title/badge overlap or overflow.

## System high-contrast colors

`forced-colors.css` follows the user's system palette when forced colors are active.
Each app imports it after its local styles. Desktop startup also imports it after
shared controls. Keep ordinary color, layout and interaction rules unchanged.
The normal custom form theme has one deliberate exception: high-contrast mode uses
native checkbox and radio controls. Preserve labels, checked and disabled state,
workflow numbers, status text, notification severity and visible keyboard focus.
Use system foreground/background pairs. Do not opt out of forced colors or weaken
the accessibility audit. Source and selector tests check structure and state
contracts; real host checks must still verify native painting, contrast and focus.

## Automation consent and saved views

Keep the existing consent dialog above other dialogs. Allow keyboard scrolling
through the full permissions and keep Decline in initial focus. For a dirty
draft, return focus to Cancel before offering the explicit save decision.
Leave the current presentation owner in control of the saved view, its hidden
staging wrapper and manual draft. Keep revoke reachable. Scope the saved
System palette to its read-only summary and keep editor styles independent.

## Assistant drawer styles

`components/assistant-drawer.css` styles the shared fixed portal below the shell
header. It does not resize or remount Canvas/manual contents. The drawer owns
its scroll regions and resize handle. Narrow windows use the available width.
The drawer and its sharing and plan review dialogs inherit the current
shell appearance across the portal boundary. Keep the nonmodal drawer separate
from the explicit modal review of permissions or plans.
Use the existing palette, spacing, focus and modal layers. Permission dialogs
retain their original portal/focus behavior. Component checks and builds do not
replace actual-host viewport and keyboard qualification.

## Notification styles

The notification panel and toast stack own their appearance independently of
the active route. Keep long messages, activity progress, timestamps and
dismissal controls reachable in compact windows. Preserve live announcements
when the panel already displays the message. The existing notification owner
filters records by workspace and retains running work. Cancellation and retry
stay with the owning feature.
