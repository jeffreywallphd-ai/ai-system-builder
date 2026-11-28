# Shared Headless approval controls

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`HeadlessPlanApprovalDialog` renders both popup and chat approval surfaces using
the same existing controls and original view/selection/revision identity. Opening
a request does not approve it. Per-change and whole-plan decisions preserve their
existing permission and cancellation behavior.

Training previews list all requested settings. Resource-bearing version 15 plans
also show exact RAM, model-copy, result, free-disk reserve and time limits. Explain
that ceilings do not reserve RAM at startup. To change them, the user opens
Settings, then Runtime, restarts the app and requests a new plan. Display data
grants no resource admission, model quality, Save or runtime authority. Trained
Model Save remains a separately reviewed and approved action.

The Node/JSDOM interaction tests exercise both surfaces and decision modes,
including exact policy display and original decision identity. They do not call
models, providers or a physical worker. Host composition and actual runtime
qualification remain separate.
