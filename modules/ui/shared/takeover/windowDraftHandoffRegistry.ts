import type {DraftHandoff} from "./windowTakeoverController";

/** Compose mounted manual editors without letting a nested editor replace its parent. */
export function createWindowDraftHandoffRegistry() {
  const readers = new Map<object, () => DraftHandoff>();
  let revision = 0, saving = false;
  const busy = {status: "busy"} as const;
  const clean = {status: "clean"} as const;
  function inspect(read: () => DraftHandoff): DraftHandoff {
    try {
      const value = read();
      if (value?.status === "clean" || value?.status === "busy" || value?.status === "dirty" && typeof value.save === "function") return value;
    } catch { /* An unavailable editor cannot grant takeover. */ }
    return busy;
  }
  return Object.freeze({
    register(read: () => DraftHandoff) {
      const key = {};
      readers.set(key, read); revision++;
      return () => {if (readers.delete(key)) revision++;};
    },
    read(missingIsBusy = false): DraftHandoff {
      if (saving || missingIsBusy && readers.size === 0) return busy;
      const generation = revision, selected = [...readers.values()];
      const states = selected.map(inspect);
      if (revision !== generation || states.some(value => value.status === "busy")) return busy;
      if (states.every(value => value.status === "clean")) return clean;
      return {status: "dirty", async save() {
        if (saving || revision !== generation) return false;
        saving = true;
        try {
          for (const read of selected) {
            if (revision !== generation) return false;
            const current = inspect(read);
            if (current.status === "busy" || current.status === "dirty" && await current.save() !== true) return false;
          }
          return revision === generation && selected.every(read => inspect(read).status === "clean") && revision === generation;
        } catch {return false;}
        finally {saving = false;}
      }};
    },
  });
}
