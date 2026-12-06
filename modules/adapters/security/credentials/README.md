# Private credential adapters

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

Provider credentials retain their existing organization-scoped adapter and policy.
Do not reuse a provider token as a chat message replay key.

## Assistant API keys

`createProtectedAssistantSecretsAdapter` implements the existing application
secret port. Desktop selects its existing app-data root (or the explicitly
configured file-only settings directory) and a fixed scope.
The current implementation requires Windows account protection through the
existing hidden DPAPI helper; unsupported protection refuses without plaintext
or memory-only storage. Scope, provider, purpose and a fresh generation are
inside each protected record. The key never becomes a filename or command
argument. Other processes of the same Windows account remain trusted.

Records are bounded to 8 KiB, private payloads to 4 KiB, and input keys to 2,048
printable ASCII characters subject to that encoded-payload bound. Reads use
bounded buffers, full reads, exact schemas, canonical records and file identity.
Linked roots, nonregular or multiply linked key files, substituted providers,
damaged protection and oversized data are refused. The host protects ancestor
placement; this adapter is not a hostile same-account filesystem fence.

Save uses an exclusive fresh temporary file, flush and atomic replacement.
Only its own unpublished temporary file is removed. Clear writes a protected
disabled record and does not create a replacement key. The original Settings
use cases return constant masked status, never the key. Reading damaged records
does not repair or remove them. Native tests use synthetic keys and exact fresh
owned directories; actual provider authorization and requests remain separate.

## Organization assistant credentials

`createProtectedOrganizationAssistantCredentialStore` reuses the bounded Windows
protection and publication implementation behind `ProviderCredentialStorePort`.
It has a separate purpose from Desktop and replay keys. Each record binds the
validated organization, provider and canonical UTC update time inside protection.
Desktop purpose, paths and format stay compatible. Unsupported protection refuses;
the POSIX replay-key profile is not an API-key storage fallback.

The original organization credential service owns authorization, never this
adapter. Its Settings facade defaults to Hugging Face only. A host must explicitly
select the assistant providers when it composes a qualified protected backend.
The legacy filesystem adapter also remains Hugging Face-only even though the
shared provider contract now names all four providers. No assistant key is
migrated into that plaintext compatibility store.

The component's focused tests cover native organization/provider/Desktop-purpose
substitution, timestamps, persistent replacement/clear, unsupported protection,
the original service and both host compatibility paths with synthetic keys.
This private component does not activate server Settings or qualify organization
preferences, provider requests, UI journeys or the parent increment.

## Managed message replay keys

`createFilesystemHeadlessMessageKeyStore` implements the opaque application
fingerprint port. Its deployment-owned root is separate from ordinary settings.
The first use creates a random 256-bit default for that organization. A complete,
flushed temporary record is linked exclusively into place, so concurrent first
uses cannot overwrite each other's default. Replacement uses a flushed file and
atomic rename. A malformed existing record is refused, never silently recreated.
Only the exact newly created temporary file is removed. Historical turn records
are outside this adapter and are never read, rewritten or removed by it.

Windows records use built-in DPAPI with `CurrentUser` and organization/purpose
binding. The fixed PowerShell helper accepts bounded bytes through pipes, hides
its window and has a 10-second timeout and 8-KiB output limit. It does not use
secret command arguments, shell interpolation, provider credentials or plaintext
fallback. An unavailable Windows profile/protection mechanism refuses the key.
DPAPI permits other trusted processes of the same account to decrypt; it is not
the proposed separate protected storage service.

POSIX records use an owner-only directory and file (0700/0600). Existing insecure
permissions, another owner, symlinks, nonregular files, oversized records and
organization/protection substitution are refused. The deployment must protect
the root's parent path and the host account. Same-account processes, deployment
administrators and that root are trusted. POSIX storage does not claim encrypted
files or hostile same-account isolation. Windows `chmod` is not an owner ACL.

Settings receives only configured/masked status. The internal lease exposes
fingerprinting and a current-record check, never a raw key getter. Replacement
or clearing retires existing leases. Every publication has a fresh generation,
even if a custom key is unchanged; fingerprint stability is separate from lease
validity. A failed current-record check retires that lease permanently. Clearing writes a disabled record, so a
later read cannot quietly generate another default. Setting a new key can make
earlier message retries conflict; it never grants permission to dispatch again.
The conversation owner must still enforce the original durable reservation,
approval, current identity, session, workspace and task-lifetime boundaries.

Focused tests use synthetic values and fresh owned directories. Windows account
protection and local publication are tested on Windows; the POSIX permission
branch needs its supported-platform run. These adapter tests do not qualify
Managed conversation execution, deployment backups or the parent roadmap.

Primary references: [Microsoft DPAPI](https://learn.microsoft.com/en-us/dotnet/standard/security/how-to-use-data-protection)
and [Node.js 24 filesystem behavior](https://nodejs.org/docs/latest-v24.x/api/fs.html).
