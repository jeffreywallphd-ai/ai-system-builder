import {useEffect, useId, useState} from "react";
import {ASSISTANT_PROVIDERS, ASSISTANT_PROVIDER_LABELS, normalizeAssistantModelSelection} from "../../../contracts/settings";
import type {ApplicationSettingPrimitiveValue} from "../../../contracts/settings";

export function AssistantModelSettingField(props: {value: unknown; disabled?: boolean;
  onSave: (value: ApplicationSettingPrimitiveValue) => Promise<boolean>}) {
  const id = useId();
  const initial = () => normalizeAssistantModelSelection(props.value) ?? {provider: "", modelId: ""};
  const [draft, setDraft] = useState<{provider: string; modelId: string}>(initial);
  useEffect(() => {setDraft(initial());}, [props.value]);
  const selection = normalizeAssistantModelSelection(draft);
  return <div className="ui-stack ui-stack--sm">
    <div className="ui-grid ui-grid--two">
      <div className="ui-stack ui-stack--sm">
        <label htmlFor={`${id}-provider`}>API provider</label>
        <select id={`${id}-provider`} className="ui-input" value={draft.provider} disabled={props.disabled}
          onChange={event => setDraft(current => ({...current, provider: event.target.value}))}>
          <option value="">Choose a provider</option>
          {ASSISTANT_PROVIDERS.map(provider => <option key={provider} value={provider}>{ASSISTANT_PROVIDER_LABELS[provider]}</option>)}
        </select>
      </div>
      <div className="ui-stack ui-stack--sm">
        <label htmlFor={`${id}-model`}>Model ID</label>
        <input id={`${id}-model`} className="ui-input" value={draft.modelId} disabled={props.disabled} maxLength={200}
          aria-describedby={`${id}-help`} autoComplete="off"
          onChange={event => setDraft(current => ({...current, modelId: event.target.value}))}/>
      </div>
    </div>
    <p id={`${id}-help`} className="ui-text-muted">Enter the exact model ID from your provider. The app does not choose another provider or model for you.</p>
    <button type="button" className="ui-button" disabled={props.disabled || !selection}
      onClick={() => {if (selection) void props.onSave(selection);}}>Save assistant default</button>
  </div>;
}
