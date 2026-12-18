import { ModelManagementFeature } from "../features/model-management";
import { PageDashboardHeader } from "../../../../modules/ui/shared";
import { ThinClientPageDashboard } from "../features/page-dashboard/ThinClientPageDashboard";
export interface WorkspaceScopedPageProps { workspaceId: string; workspaceName: string; }
export function ModelsPage({ workspaceId }: WorkspaceScopedPageProps) {
  return (
    <section className="models-page ui-stack ui-stack--sm">
      <PageDashboardHeader
        title="Model Management"
        description="Find models, save references and manage the server inventory for this workspace."
        dashboard={
          <ThinClientPageDashboard kind="models" workspaceId={workspaceId} />
        }
      />
      <ModelManagementFeature key={workspaceId} workspaceId={workspaceId} />
    </section>
  );
}
