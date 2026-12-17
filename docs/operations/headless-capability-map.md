# Headless capability map

The [capability map](headless-capability-map.json) records what the Desktop and
server-based apps offer in each configured channel. Each capability has a stable
ID and names an app area. Its interaction is `read`, `plan`, `approved-effect`,
`reveal`, or `user-only`.

Each host has at least one entry. Start with the action you need, then read
the host's mode and requirements. Desktop MCP uses a paired local client.
Managed MCP uses a configured client bound to its current organization and
workspace. The built-in assistant uses the signed-in app's current workspace,
available providers, and original feature permissions.

The server-based built-in assistant needs a Windows host with the app's
original sign-in, workspace data, and assistant services configured. The
Managed Workspace actions also need the server to check the current browser
session and save changes with its original storage safeguards. If the app
reports that an action is unavailable, use its current status to choose a
supported action or ask the server administrator.

- `available` means the usual checks for that channel and mode apply.
- `conditional` means the action needs the setup, permission, or exact
  resource shown in its entry.
- `unavailable` explains why this channel cannot perform the action.
- `user-only` points to an existing app control. The person takes the action.

A plan may open an approval request. An approved effect still needs the
original authority and any exact action approval. Stop and release require
current ownership of the original task or lease. A reveal requires a current
presentation lease or the person's selection of an existing app control.
On the server-based app, Security shows connection status. Ask the server or
identity-provider administrator to change accounts or access. Set up the
assistant API key in the app's AI assistant Settings when authorized.

A selector gives the tool, optional profile, and JSON Pointer into its
`inputSchema`. A selector variant gives the exact discriminator field and
value, such as an operation in the plan's `steps` list. The public [portable
reference](../../skills/control-ai-system-builder/references/mcp-tools.json)
contains the base and configured plan schemas. Managed read, authoring,
conversation, browser consent, and presentation use their actual adapter
discovery. Built-in selectors are checked against the shared in-app catalog.
The evidence ID points to an original source owner and focused test in the
map's `evidence` section.

The map covers all 14 product areas and every published tool. Its coverage
describes the supported operations. The roadmap records the separate test
results for actual installed hosts and environments.

Validate the repository map from the repository root.

```text
node --import tsx dev-tools/scripts/qualification/check-headless-capability-map.mjs
```
