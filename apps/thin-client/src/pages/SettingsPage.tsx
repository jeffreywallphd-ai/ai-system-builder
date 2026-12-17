import {useMemo} from "react";
import {PageDashboardHeader,TransientNotificationPublisher} from "../../../../modules/ui/shared";
import {SettingField} from "../../../../modules/ui/shared/settings";
import {useAssistantSettingsFocus, type AssistantSettingsFocusRequest} from "../../../../modules/ui/shared/settings/useAssistantSettingsFocus";
import {HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient} from "../../../../modules/ui/shared/headless/HeadlessPlanApprovalDialog";
import type {WorkspaceId} from "../../../../modules/contracts/workspace";
import {createApiApplicationSettingsClient} from "../features/settings/api/apiApplicationSettingsClient";
import {useThinClientSettings} from "../features/settings/hooks/useThinClientSettings";
import {ThinClientPageDashboard} from "../features/page-dashboard/ThinClientPageDashboard";

type SettingsProps = {readonly assistantSettingsFocus?: AssistantSettingsFocusRequest; readonly planApprovals?: {
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
  readonly documentId: string;
  readonly client: HeadlessPlanApprovalClient;
  readonly chatClient?: HeadlessPlanApprovalClient;
}};

export function SettingsPage({planApprovals,assistantSettingsFocus}:SettingsProps = {}) {
  const client=useMemo(()=>createApiApplicationSettingsClient(),[]),settings=useThinClientSettings(client);
  const assistantSettings = useAssistantSettingsFocus<HTMLElement>(assistantSettingsFocus);
  const busy=settings.busy!==undefined,disabled=settings.loading||busy||!settings.ready;
  const renderSetting=(definition:typeof settings.definitions[number])=><section key={definition.key} className="settings-field ui-stack ui-stack--sm" aria-label={definition.label}>
    {definition.description?<p className="ui-text-muted">{definition.description}</p>:null}
    <SettingField definition={definition} value={settings.valuesByKey.get(definition.key)} disabled={disabled}
      onSave={value=>settings.updateSetting(definition.key,value)} onClear={()=>settings.clearSetting(definition.key)}/>
  </section>;
  return <section className="ui-panel ui-stack ui-stack--md settings-page">
    <PageDashboardHeader title="Settings" description="Manage server defaults and your organization's assistant settings." dashboard={<ThinClientPageDashboard kind="settings"/>}/>
    <button className="ui-button" type="button" disabled={settings.loading||busy} onClick={()=>void settings.refresh()}>Refresh settings</button>
    {settings.loading?<p role="status" className="ui-text-muted">Loading settings...</p>:null}
    {busy?<p role="status" className="ui-text-muted">{settings.busy==="restart"?"Requesting server restart...":"Saving settings..."}</p>:null}
    {!settings.loading&&!busy&&!settings.ready?<p className="ui-text-muted">Refresh settings before making another change.</p>:null}
    <TransientNotificationPublisher message={settings.successMessage} title="Settings updated" tone="success" source="Settings"/>
    <TransientNotificationPublisher message={settings.errorMessage} title="Settings need attention" tone="error" source="Settings"/>
    <div className="ui-stack ui-stack--md">
      {planApprovals ? <section className="settings-field ui-stack ui-stack--sm" aria-label="Automation plans">
        <HeadlessPlanApprovalDialog key={planApprovals.documentId} workspaceId={planApprovals.workspaceId}
          workspaceName={planApprovals.workspaceName} client={planApprovals.client}/>
        {planApprovals.chatClient ? <HeadlessPlanApprovalDialog key={planApprovals.documentId + "-chat"} surface="chat"
          workspaceId={planApprovals.workspaceId} workspaceName={planApprovals.workspaceName} client={planApprovals.chatClient}/> : null}
      </section> : null}
      <section className="settings-field ui-stack ui-stack--sm" aria-label="Server">
        <header className="ui-stack ui-stack--sm"><h3>Server</h3><p className="ui-text-muted">Restart the server process after changing settings that are applied at startup.</p></header>
        <button className="ui-button" type="button" disabled={disabled} onClick={()=>void settings.restartServer()}>{settings.busy==="restart"?"Restarting...":"Restart server"}</button>
      </section>
      {settings.definitions.some(definition=>definition.category==="assistant")?<section id="assistant-settings" ref={assistantSettings} tabIndex={-1} className="ui-stack ui-stack--sm" aria-labelledby="assistant-settings-title">
        <header><h3 id="assistant-settings-title">AI assistant</h3><p className="ui-text-muted">These keys and the default assistant model apply only to your organization. Saving them sends no provider request.</p></header>
        {settings.definitions.filter(definition=>definition.category==="assistant").map(renderSetting)}
      </section>:null}
      {settings.definitions.filter(definition=>definition.category!=="assistant").map(renderSetting)}
    </div>
  </section>;
}
