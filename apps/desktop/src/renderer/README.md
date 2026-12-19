> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# Desktop renderer startup

The Assets browser uses the shared keyboard tabs for Definitions and Resource
views. The selected view still owns its existing reads and filters. Each
Customize button points to the visible asset name and version and opens the
same definition. Each filter caption labels its own select. The adjacent
help button can open and close without changing that selection. Keep the
read-only saved window independent.

Desktop takeover combines all mounted manual draft guards, including Studio and
customization. Closing a nested editor leaves its parent registered. Busy work
and unsaved newer edits deny consent/reveal; Save-and-accept invokes the original
Save owner and requires a confirmed clean result. Readonly saved presentations
do not register. Native Asset display suspends manual dialogs without losing
their fields or trapping focus over the saved view. Retirement restores the same
manual editor and dialog. Installed-host Asset qualification remains separate.

Native Asset takeover reads the exact delivered position through the finite
preload bridge only after the host enables qualified native delivery. The host
option is default-off in reusable owners; Root explicitly enables its dedicated
original reader. Installed-host journeys remain separate. After admission, the renderer
matches the reply's workspace and saved target before staging.
The original saved native contents must be connected before synchronous reveal
and acknowledgement. The manual page stays mounted under a lazy shared surface.
Revocation, visibility loss, workspace replacement and host retirement clear
private views; a late read cannot show or acknowledge them. Other resource views
clear an older Asset surface before appearing. Manual state/focus checks and all
seven native targets run in the focused renderer file. These synthetic feature
checks do not qualify the installed Desktop journey or Managed browser wiring.

The desktop first loads `index.html`, its local `styles/startup.css` and the small
`startup.ts` controller. The document supplies the loading screen before the
larger React graph starts. It uses the existing logo, dark theme and local fonts.

The main process keeps the window hidden until its document has loaded and
Electron reports its first paint. Both `maximize` and `show` run after that gate;
`maximize` itself can show a hidden window. The gate has a 60-second bound for an
unpainted native window. A failed load, preload or renderer, or an expired gate,
shows fixed native failure text. Closing the window does not show that error.
This bound does not change model or app execution budgets.

After the native window is shown, a fixed local DOM attribute/event supplies a
presentation cue. It contains no data and grants no host authority. Later menu
reloads replay it, including while minimized. After two frame opportunities, the
controller keeps the loading screen for at least 1.5 seconds of visible time.
The app loads behind it. Hidden time does not count toward the minimum.
Restoring a hidden window requires fresh frame opportunities before the remaining
time counts. A failed cue for a live document shows fixed native recovery text;
closing or superseded documents use the next load cue. Reload retires old timers
and ignores late results from the previous document.

Actual steps report the document opening, module loading and shell commit. Four
feature tips rotate every 6.5 seconds. Next, Pause and Resume controls are
available. Reduced motion disables animation and automatic tips. Hidden pages
pause timers. A 20-second notice says loading is taking longer; it does not mark
startup failed or cancel it. Successful shell commit dismisses the screen after
the minimum. Focus moves to the app only when a loading control owned it.

A startup module failure or uncaught React error restores a fixed failure screen with an
explicit Reload action. Exceptions, paths and provider data are not displayed.
Reload uses the same document URL. There is no automatic reload loop. Preload,
context isolation, Node integration and trusted IPC rules are unchanged.

A failed Desktop page import keeps the shell and its current workspace selection
mounted. Retry loads only that page module after an explicit request. Repeated
failure can mean that the browser has cached the failed import. Offer Reload app
with a warning about unsaved changes. Neither action runs automatically or
during automation control. Exceptions from successfully loaded pages still
use the existing uncaught-error boundary. Keep rejection details out of
both UI text and the optional page-load diagnostics.

The main process checks required Python software before registering application
IPC or opening persistence. On failure it opens this document without the
application preload. A closed failure category selects fixed recovery text;
the controller keeps the root inert and skips the React entry. Follow the
setup guidance and reopen the app to repeat the host check.

Focused controller and native-event tests are in
`tests/app-lazy-pages.ui.test.tsx` and
`../../tests/forge-packaging-boundaries.unit.test.ts`. Run the fixed
`desktop-startup-ui` contributor profile. Synthetic DOM/native-event and bounded
Vite checks qualify this feature; they do not qualify a complete real host,
provider, model, OCR or the deferred combined roadmap suite.

# Model search

Use explicit labels for Query, Task and Results per page. Their glossary
buttons have separate names and must never intercept a click on the caption.

Build > Models opens Model Management for the selected workspace. Find Models,
Manage Models and Train Model keep their existing tabs. Each search result uses
its visible model ID as the accessible description for Save and Download so the
same actions can be distinguished across repeated model names. An explicit
action still uses the original result and workspace.

In Manage Models, Details and Delete Record use the inventory record ID as
their accessible description. The ID distinguishes entries that share the
same display name and model ID. Opening Details does not open a folder.
Pair the four filters, repository and confirmation with their own visible
labels. Glossary buttons stay separate from the associated fields.

In Manage Models each delete confirmation identifies its record and starts
with local file removal unchecked. Dismissing the dialog clears the choice.
If an action is refused or unconfirmed, the open dialog keeps the current
selection for an explicit retry. The existing host response must still
acknowledge the exact record and file choice.

# Training field labels

The Training datasets group lists available Parquet, JSONL, JSON and CSV
artifacts. The existing file type checks and exact checkbox values still
control selection. The Training task help follows the chosen task profile.
Base model options show the current name and provider ID when available.
The option falls back to the existing inventory record ID when the name
and provider ID are missing. Duplicate captions also include the record ID
so the choices remain distinct. Options never include local file paths.

After a training result becomes available for review, the Save and Discard
commands form a named group. The current run must be resolved before a new
start. The presentation does not save or discard the result on its own.

The method list reflects the same guard that controls Start Training. The five
text tasks allow LoRA, QLoRA and full fine-tuning. Vision tasks allow LoRA and
full fine-tuning. Diffusion allows LoRA. The selected method remains when
compatible, and the existing effect selects LoRA after an incompatible change.

Training inputs use stable per-form IDs and explicit native labels. Glossary
help buttons sit beside each label. A help click does not select a different
control or submit training. Normal, advanced and publication fields keep their
existing values, events and layout.

The mounted `features/models/tests/model-training-observation.unit.test.tsx`
checks all 25 field associations, multiple form instances, help behavior and the
existing training requests, review and Save actions. The Operational UI profile
explicitly covers the exact component when selected; borrowed component changes
alone and unknown impact retain generic verification. Test membership is unchanged.
These synthetic checks start no app or model. A real rebuilt Desktop training
journey, worker retirement and the deferred combined campaign remain separate.

# Runtime status and notification checks

Settings reads Python runtime status only when its runtime controls are open.
Opening or closing the controls does not start or stop a worker. Status reads
retain the ten-second log refresh and five-second resource refresh. These reads
share one pending request within a committed client scope. Start, Stop, Restart
and Clear log remain explicit actions; one action is admitted at a time. An
explicit Refresh joins a pending background read and takes foreground ownership,
including its log result. Its synchronous admission guard prevents controls from
starting before the pending state renders. Background polling alone does not
disable an explicit control.

A committed view owns each read and action result. Replacing the client, disabling
the view or unmounting it retires that ownership. An older read cannot overwrite
a later control result. Its physical request still retires before a new status
read begins in that view. An explicit Refresh can wait for that retirement and
request fresh status. Retiring the renderer does not cancel or undo an action
that the host already accepted.

The controls show a pending response and fixed recovery text. Raw exceptions and
host error messages are not displayed. The client copies known status, model and
log fields. Resource percentages remain finite display values; they do not grant
model admission or change memory limits. Existing generation-capacity validation
and backend authorization remain in place. Activity log content still follows
the host's diagnostic contract; these checks do not qualify arbitrary host logs
as public data or prove native process cleanup.

Run the fixed `operational-ui` contributor profile for the exact runtime,
notification, task-family, shell, dashboard and readiness regressions. It selects
Node or Vitest from the test imports. Its synthetic UI/client evidence does not
start an actual app, worker or model and does not qualify physical runtime,
provider, native offload, actual-host accessibility or the deferred full suite.

# Image form navigation drafts

When FaceID is enabled, its toggle and reference controls share guidance.
The first reference is required and the other two are optional.
The default ComfyUI workflow uses the first reference as its starting image
only if the user leaves the latent source empty. See
`modules/adapters/runtime/comfyui/comfyUiImageGenerationWorkflowMapper.ts`.
Model availability, runtime checks and repair retain their existing owners.

Leaving Image Generation and returning to the same workspace restores the form
within the current renderer session. The draft belongs to the image, model and
artifact client context. Another workspace or client has a separate draft;
retired callbacks cannot replace it. The cache retains at most eight workspaces
and 128 KiB of serialized known form fields per draft. It copies each snapshot
and never caches task success, errors or preview URLs.

Results use the already supplied object URL for the current and previous
images. When the browser cannot display an image, only that preview becomes
unavailable. The existing artifact metadata and task state remain accessible.
The shared dialog displays the selected image without another service request.
Closing it by button, backdrop or Escape returns focus to the preview button.

The cache adds no prompt to browser or disk storage. Full reload retains the
existing opaque task-ID recovery, which reads the actual task again. Unsent form
text is not preserved after a process reload. The focused image-hook remount
regression and `image-generation-draft-state.unit.test.ts` cover this feature
without starting ComfyUI. Run the finite `operational-ui` contributor profile
for related checks. Real generation, native cleanup and full testing remain
separate qualification.
