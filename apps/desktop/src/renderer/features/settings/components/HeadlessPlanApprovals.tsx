import type { WorkspaceId } from "../../../../../../../modules/contracts/workspace";
import { HeadlessPlanApprovalDialog, type HeadlessPlanApprovalClient, type HeadlessPlanApprovalReference } from "../../../../../../../modules/ui/shared/headless/HeadlessPlanApprovalDialog";
import { getDesktopApi } from "../../../lib/desktopApi";

const client: HeadlessPlanApprovalClient = {
  list: workspaceId => getDesktopApi().listHeadlessPlanApprovals?.(workspaceId),
  open: selection => getDesktopApi().openHeadlessPlanApproval?.(selection),
  decide: decision => getDesktopApi().decideHeadlessPlanApproval?.(decision),
  dismiss: viewId => getDesktopApi().dismissHeadlessPlanApproval?.(viewId),
};
const chatClient: HeadlessPlanApprovalClient = {
  list: client.list,
  open: selection => getDesktopApi().openHeadlessPlanChat?.(selection),
  decide: decision => getDesktopApi().decideHeadlessPlanChat?.(decision),
  dismiss: viewId => getDesktopApi().dismissHeadlessPlanChat?.(viewId),
};

export function HeadlessPlanApprovals({ workspaceId, workspaceName, reference }: {
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
  readonly reference?: HeadlessPlanApprovalReference;
}) {
  return <>
    <HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName={workspaceName} client={client} reference={reference}/>
    {getDesktopApi().openHeadlessPlanChat ? <HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName={workspaceName}
      client={chatClient} surface="chat" reference={reference}/> : null}
  </>;
}
