> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# Shared application components

`InterfaceVersionControl` shows the current version in both app headers. The
shared dialog changes the presentation immediately, restores keyboard focus
on close and leaves navigation and drafts in their existing owners. While
automation holds the window the control explains how to resume.

The renderer owns two independent local display preferences. During rollout,
`ai-system-builder.ui.version` accepts `classic` or `redesigned` and falls back
to Classic. In Redesigned, `ai-system-builder.ui.appearance` accepts `light` or
`dark` and falls back to Dark. Returning to Classic retains the appearance
for next time. Each reset removes only its own key.

Both shells expose the selected version to their mounted page through
`InterfaceVersionContext`. Read it only for presentation. Keep page identity,
feature state, workspace data and command authority independent of the choice.
Isolated surfaces default to Classic without reading storage.

A failed read uses the fallback. Failed writes and resets keep the chosen
value for the current session and explain that it may not persist. Never
copy raw values into markup or messages. Keep both preferences independent
of feature requests, authored forms and workspace settings.

Code-native presentation primitives used by both React surfaces belong here. `ApplicationIcon` provides the shared accessible line-icon vocabulary for shell navigation and common actions without external font or image dependencies. `PanelHeading` combines that vocabulary with a consistent feature-header treatment. App-local shells and features select icons for their own page definitions and actions; the shared components do not decide route availability, navigation behavior, or command semantics.

`SidebarNavigationGroup` provides the accessible disclosure control for wide-screen navigation sections. `TypeBadge` derives a short, colored visual designator from an artifact media type or extension. It supplements the visible file name and media type; it never replaces either as the source of truth.

`WorkflowSequence` and `WorkflowStep` provide the shared numbered-card and connecting-rail treatment for guided, multi-step tasks. The sequence is exposed as a named list and each step as a list item. Features own their fields, validation, state transitions, and commands; the workflow components supply only accessible grouping and consistent presentation.

`ModalDialog` owns the shared modal interaction contract as well as the existing modal surface classes: visible accessible naming, initial focus, contained Tab and Shift+Tab movement, topmost-only Escape handling for stacked dialogs, a visible close control, and focus restoration. Callers own open state and task-specific confirmation rules; backdrop close stays opt-in.
Only a press on the backdrop of the topmost dismissible dialog cancels the
browser's default focus change. This keeps the opener focused after dismissal.
Clicks inside the dialog keep their normal focus behavior.

`LoadingSpinner` provides the shared, host-neutral loading wheel. Callers supply a concise accessible label and keep task-specific loading copy beside the indicator.

`TabbedPanel` owns the shared attached tab-and-card presentation, tab/tabpanel relationships, roving focus, and horizontal arrow/Home/End activation. Desktop and thin-client compatibility modules may re-export it, but must not fork its behavior.

Shared visual-state hooks may coordinate presentation that must remain consistent across hosts. `useSidebarCollapseState` and `useNavigationGroupCollapseState` own only user interface preferences and their local persistence; they do not alter route availability, permissions, page data, or feature behavior.

## Assistant shell control

`ApplicationIcon` includes the assistant chat symbol. Both app shells place the
shared assistant control before the existing notification bell and Settings.
The assistant reuses `ModalDialog` and the existing plan approval controls;
presentation code cannot grant backend authority or turn model text into buttons.
