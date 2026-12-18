import { ImageGenerationFeature } from "../features/image-generation";
import { PageDashboardHeader } from "../../../../../modules/ui/shared";
import { DesktopPageDashboard } from "../features/page-dashboard/DesktopPageDashboard";

export interface WorkspaceScopedPageProps {
  workspaceId: string;
  workspaceName: string;
}

export function ImageGenerationPage({ workspaceId }: WorkspaceScopedPageProps) {
  return (
    <section className="image-generation-page ui-stack ui-stack--sm">
      <PageDashboardHeader
        title="Image Generation"
        description="Choose a model, describe an image and review the results in this workspace."
        dashboard={
          <DesktopPageDashboard
            kind="image-generation"
            workspaceId={workspaceId}
          />
        }
      />
      <ImageGenerationFeature key={workspaceId} workspaceId={workspaceId} />
    </section>
  );
}
