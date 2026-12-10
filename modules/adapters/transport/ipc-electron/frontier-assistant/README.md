# In-app assistant IPC

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

Register only in the trusted main process. The host supplies the original service and resolves the actual current main frame to a private caller. The adapter accepts finite shared commands and channels, bounds active requests, rejects active payloads, pins original handlers across waits and rechecks publication permission. Failures have fixed messages.

Closing the adapter fences delivery. It does not stop an accepted turn, release a lease or certify cleanup. Host shutdown owns original Stop and settlement. This component does not activate default Desktop chat. Original Root/window wiring needs separate qualification.
