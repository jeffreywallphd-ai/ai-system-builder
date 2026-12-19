import { createContext, useEffect, useState } from "react";
import { ApplicationIcon } from "./ApplicationIcon";
import { ModalDialog } from "./ModalDialog";

type Status = "ready" | "invalid" | "session" | "reset";
type DisplayKey = "ai-system-builder.ui.version" | "ai-system-builder.ui.appearance";
const versions = ["classic", "redesigned"] as const;
const appearances = ["light", "dark"] as const;
const labels = { classic: "Classic", redesigned: "Redesigned", light: "Light", dark: "Dark" } as const;

// Read the current shell's choice without subscribing to storage or owning a new preference.
export const InterfaceVersionContext = createContext<(typeof versions)[number]>("classic");

function useDisplayChoice<T extends string>(
  key: DisplayKey,
  allowed: readonly T[],
  initial: T,
  fallback: T,
) {
  const [preference, setPreference] = useState<{ value: T; status: Status }>(() => {
    if (typeof window === "undefined") return { value: initial, status: "ready" };
    try {
      const stored = window.localStorage.getItem(key);
      if (stored === null) return { value: initial, status: "ready" };
      const value = allowed.find(option => option === stored);
      if (value !== undefined) return { value, status: "ready" };
      return { value: fallback, status: "invalid" };
    } catch {
      return { value: fallback, status: "session" };
    }
  });

  function choose(choice: T | null) {
    const value = choice ?? initial;
    try {
      if (choice === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, choice);
      setPreference({ value, status: choice === null ? "reset" : "ready" });
    } catch {
      setPreference({ value, status: "session" });
    }
  }

  return { ...preference, choose };
}

export function useInterfaceVersion() {
  const version = useDisplayChoice("ai-system-builder.ui.version", versions, "classic", "classic");
  const appearance = useDisplayChoice("ai-system-builder.ui.appearance", appearances, "dark", "dark");
  return {
    version: version.value,
    status: version.status,
    choose: version.choose,
    appearance,
    theme: version.value === "redesigned" ? appearance.value : undefined,
  };
}

export function InterfaceVersionControl({
  preference,
  locked,
}: {
  readonly preference: ReturnType<typeof useInterfaceVersion>;
  readonly locked: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { version, status, choose, appearance, theme } = preference;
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
          dialogClassName={theme ? `ui-version-dialog ui-version-dialog--${theme}` : "ui-version-dialog"}
          bodyClassName="ui-version-dialog__body"
        >
          <div className="ui-version-dialog__choices" role="group" aria-label="Choose UI version">
            {versions.map((value) => (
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
          {theme && (
            <div className="ui-version-dialog__appearance">
              <div className="ui-version-dialog__row">
                <strong>Appearance</strong>
                <button
                  type="button"
                  className="ui-version-dialog__reset"
                  aria-label="Reset appearance"
                  onClick={() => appearance.choose(null)}
                >
                  Reset
                </button>
              </div>
              <div className="ui-version-dialog__choices" role="group" aria-label="Appearance">
                {appearances.map(value => (
                  <button
                    key={value}
                    type="button"
                    className="ui-button ui-button--outline"
                    aria-pressed={theme === value}
                    onClick={() => appearance.choose(value)}
                  >
                    <span className={`ui-version-dialog__swatch ui-version-dialog__swatch--${value}`} aria-hidden />
                    {labels[value]}
                  </button>
                ))}
              </div>
              <p role="status">
                {appearance.status === "session" ? "This appearance may not be saved on this device."
                  : appearance.status === "invalid" ? "The saved appearance was unavailable. Dark is active."
                  : appearance.status === "reset" ? "The default Dark appearance is restored."
                  : "Applies to the redesigned navigation and this dialog."}
              </p>
            </div>
          )}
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
