# Headless capability map

The [capability map](headless-capability-map.json) records what the Desktop and
server-based apps offer in each configured channel. Each capability has a stable
ID and names an app area. Its interaction is `read`, `plan`, `approved-effect`,
`reveal`, or `user-only`.

Each host has at least one entry. An entry names the channel, mode and applicable
permissions or setup. `available` means the normal checks for that mode still
apply. `conditional` identifies an additional setup requirement. `unavailable`
records the reason without a selector. Link to a denial test when one exists.
User-only actions have an app control and no assistant selector.

A public tool selector names a mode, an optional configured profile and a JSON
Pointer into the tool's `inputSchema` in the [portable reference](../../skills/control-ai-system-builder/references/mcp-tools.json).
A built-in selector names its tool and input. The validator checks its exact
field against the reviewed examples. Each selector must match its reviewed
interaction, even if the input exists in the public schema. A supported entry
also links to the original source and a focused test. Authorization and
installed-host qualification still use their original workflows.

The `initial` coverage value identifies the verified example records. `complete`
requires records for every area and the separate coverage review. Validate the
fixed repository map with `node dev-tools/scripts/qualification/check-headless-capability-map.mjs`.
