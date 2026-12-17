import { useState } from "react";

import { CollapsiblePanel } from "../components/ui/CollapsiblePanel";
import { SettingsPanel, SoftwareStatusSection } from "../features/settings";
import { PageDashboardHeader } from "../../../../../modules/ui/shared";
import { useAssistantSettingsFocus, type AssistantSettingsFocusRequest } from "../../../../../modules/ui/shared/settings/useAssistantSettingsFocus";
import { DesktopPageDashboard } from "../features/page-dashboard/DesktopPageDashboard";
import { HeadlessClientSettings } from "../features/settings/components/HeadlessClientSettings";

export function SettingsPage({assistantSettingsFocus}: {readonly assistantSettingsFocus?: AssistantSettingsFocusRequest} = {}) {
  const assistantSettings = useAssistantSettingsFocus<HTMLDivElement>(assistantSettingsFocus);
  const [runtimeExpanded, setRuntimeExpanded] = useState(false);
  const [datasetExpanded, setDatasetExpanded] = useState(false);
  const [publishingExpanded, setPublishingExpanded] = useState(false);
  const [softwareStatusExpanded, setSoftwareStatusExpanded] = useState(false);
  const [headlessExpanded, setHeadlessExpanded] = useState(false);

  return (
    <section className="settings-page ui-stack ui-stack--sm">
      <PageDashboardHeader
        title="Settings"
        description="Manage global desktop defaults and inspect operational software status."
        dashboard={<DesktopPageDashboard kind="settings" />}
      />
      <SettingsPanel title="Hugging Face" category="huggingface" />
      <div id="assistant-settings" ref={assistantSettings} role="region" aria-label="AI assistant settings" tabIndex={-1}>
        <SettingsPanel title="AI assistant" category="assistant" />
      </div>
      <SettingsPanel title="Models" category="models" />
      <CollapsiblePanel title="Local chat clients" isExpanded={headlessExpanded}
        onToggle={() => setHeadlessExpanded((expanded) => !expanded)}>
        {headlessExpanded ? <HeadlessClientSettings /> : <p>Manage read-only access for local chat clients.</p>}
      </CollapsiblePanel>
      <CollapsiblePanel
        title="Runtime settings"
        isExpanded={runtimeExpanded}
        onToggle={() => setRuntimeExpanded((expanded) => !expanded)}
      >
        {runtimeExpanded ? <SettingsPanel title="Runtime" category="runtime" /> : <p>Open this section to load runtime defaults.</p>}
      </CollapsiblePanel>
      <CollapsiblePanel
        title="Dataset preparation settings"
        isExpanded={datasetExpanded}
        onToggle={() => setDatasetExpanded((expanded) => !expanded)}
      >
        {datasetExpanded ? <SettingsPanel title="Dataset Preparation" category="datasetPreparation" /> : <p>Open this section to load dataset preparation defaults.</p>}
      </CollapsiblePanel>
      <CollapsiblePanel
        title="Publishing settings"
        isExpanded={publishingExpanded}
        onToggle={() => setPublishingExpanded((expanded) => !expanded)}
      >
        {publishingExpanded ? <SettingsPanel title="Publishing" category="publishing" /> : <p>Open this section to load publishing defaults.</p>}
      </CollapsiblePanel>
      <CollapsiblePanel
        title="Software status"
        isExpanded={softwareStatusExpanded}
        onToggle={() => setSoftwareStatusExpanded((expanded) => !expanded)}
      >
        {softwareStatusExpanded ? <SoftwareStatusSection /> : <p>Open this section to inspect the desktop builder, host features, and local runtimes.</p>}
      </CollapsiblePanel>
    </section>
  );
}
