import { useCallback } from "react";

export interface AssistantSettingsFocusRequest {
  readonly isCurrent: () => boolean;
  readonly finish: () => void;
}

/** Complete a user-requested handoff when the original section is mounted. */
export function useAssistantSettingsFocus<T extends HTMLElement>(request?: AssistantSettingsFocusRequest) {
  return useCallback((section: T | null) => {
    if (!section || !request) return;
    const modal = section.ownerDocument.activeElement?.closest('[aria-modal="true"]');
    if (request.isCurrent() && !modal) {
      section.focus({preventScroll: true});
      if (request.isCurrent()) section.scrollIntoView?.({block: "nearest"});
    }
    request.finish();
  }, [request]);
}
