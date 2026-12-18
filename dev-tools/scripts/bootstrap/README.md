> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# Desktop prerequisite setup

Run `npm run dev:desktop` with Node 24 and npm. The launcher verifies the lockfile
versions of required npm packages throughout the installed tree and of the
Electron distribution before starting Forge. It approves optional packages for
reuse when the installed versions match the lockfile. It loads the Vite and
esbuild toolchain to check that this host has its native bindings. The approved
installers are `npm ci` with lifecycle scripts disabled and the locked Electron
package's installer with bundled checksums.

Desktop reuses a verified Python installation. If a compatible interpreter is
present but its worker dependencies are incomplete, setup creates a checkout
virtual environment and installs the repository's fixed worker requirements.
Initial package installation can take several minutes on a fresh Windows
checkout. The development launcher gives those package commands a separate
installation time limit from the app's local startup check.
If no compatible interpreter is installed on Windows x64, setup downloads the
portable Python Software Foundation package pinned in
[`desktop-python-artifact.json`](desktop-python-artifact.json). It verifies the
byte count and SHA-512 from the official NuGet catalog before extraction and
checks the installed interpreter binaries. The extraction and virtual
environment live under `.local-codex/desktop-prerequisites`.
Other platforms need a compatible Python with `venv` and `pip` already installed.

The prerequisite owner holds one operating-system lock per local checkout. If
its launching console closes during setup, the original owner finishes in the
background. A retry reports that setup is still running while that owner can
write. Run `npm run dev:desktop` again after setup finishes. Forge starts only
from the foreground launcher that received a completed setup result. Each
installer keeps its existing timeout. At that limit, setup requests a hard stop
of the original installer command and preserves any uncertainty about its children.

The regular `setup.lock` file is part of this mechanism. It remains after a
successful setup. Its presence alone does not prevent startup. If the setup
owner itself stops during an installer and cannot record its completion, the
launcher reports that the installer status is uncertain and preserves its staged
files. After confirming
that all setup and installer processes for the checkout have exited, remove only
the `setup.installing` marker, then retry. Keep the regular `setup.lock` file. If an older version left a `setup.lock` directory, confirm all setup and
installer processes have exited and remove only that empty directory. Keep the
worker environment and other setup files in place. Setup publishes a worker
only after its installed dependencies pass the check. The recovery guarantee covers
interruption of a running process on a local filesystem.

To return to an older launcher, first verify that all original setup and
installer processes for this checkout have exited. Resolve any pending
`setup.installing` marker using the procedure above. Confirm that the remaining
`setup.lock` is a regular, empty file at the exact setup location before
removing it for the older launcher. Keep any unrecognized setup files for
inspection. Ordinary retries keep the lock file in place.

The Desktop host checks the selected worker script and its Python environment
before opening the application shell.
Its failure screen identifies the required Python component and gives recovery
instructions without exposing child output or file locations. Optional runtimes
use their existing feature setup workflows.

Run `python dev-tools/helpers/run_focused_checks.py --profile desktop-prerequisite-bootstrap`
for the setup policy, runtime probe, and failure fixtures.
