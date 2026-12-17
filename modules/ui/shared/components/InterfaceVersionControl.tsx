import { useEffect, useState } from "react";
import { ApplicationIcon } from "./ApplicationIcon";
import { ModalDialog } from "./ModalDialog";

type Version = "classic" | "redesigned";
type Preference = {
  readonly version: Version;
  readonly status: "ready" | "invalid" | "session" | "reset";
};

const storageKey = "ai-system-builder.ui.version";
const rolloutDefault: Version = "classic";
const labels = { classic: "Classic", redesigned: "Redesigned" } as const;

function readPreference(): Preference {
  if (typeof window === "undefined") {
    return { version: rolloutDefault, status: "ready" };
  }
  try {
    const version = window.localStorage.getItem(storageKey);
    if (version === null) return { version: rolloutDefault, status: "ready" };
    if (version === "classic" || version === "redesigned") {
      return { version, status: "ready" };
    }
    return { version: "classic", status: "invalid" };
  } catch {
    return { version: "classic", status: "session" };
  }
}

export function useInterfaceVersion() {
  const [preference, setPreference] = useState(readPreference);

  function choose(version: Version | null) {
    const next = version ?? rolloutDefault;
    try {
      if (version === null) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, version);
      setPreference({ version: next, status: version === null ? "reset" : "ready" });
    } catch {
      setPreference({ version: next, status: "session" });
    }
  }

  return { ...preference, choose };
}

export function InterfaceVersionControl({
  preference,
  locked,
}: {
  readonly preference: ReturnType<typeof useInterfaceVersion>;
  readonly locked: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { version, status, choose } = preference;
  const label = labels[version];
  const pause = "Finish or revoke automation to change the interface.";
  useEffect(() => {
    if (locked) setOpen(false);
  }, [locked]);

  return (
    <>
      <button
        type="button"
        className="ui-shell__version"
        title={locked ? pause : "Change UI version"}
        aria-label={`UI version, ${label}${locked ? ". " + pause : ""}`}
        aria-haspopup="dialog"
        disabled={locked}
        onClick={() => setOpen(true)}
      >
        <ApplicationIcon name="switch" />
        {label}
      </button>
      {open && !locked && (
        <ModalDialog
          open
          title="UI version"
          closeLabel="Close UI version"
          onClose={() => setOpen(false)}
          closeOnBackdrop
          dialogClassName="ui-version-dialog"
          bodyClassName="ui-version-dialog__body"
        >
          <div className="ui-version-dialog__choices" role="group" aria-label="Choose UI version">
            {(["classic", "redesigned"] as const).map((value) => (
              <button
                key={value}
                type="button"
                className="ui-button ui-button--outline"
                data-modal-initial-focus={value === version ? "" : undefined}
                aria-pressed={version === value}
                onClick={() => choose(value)}
              >
                {labels[value]}
              </button>
            ))}
          </div>
          <p role="status">
            {status === "session" ? "This choice works here, but may not be saved on this device."
              : status === "invalid" ? "The saved version was unavailable. Classic is active."
              : status === "reset" ? "The default version is restored."
              : "Changes apply immediately on this device. Your current work stays open."}
          </p>
          <div className="ui-version-dialog__actions">
            <button type="button" className="ui-button ui-button--outline" onClick={() => choose(null)}>
              Reset version
            </button>
            <button type="button" className="ui-button" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </ModalDialog>
      )}
    </>
  );
}
