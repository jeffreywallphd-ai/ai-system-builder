// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { SoftwareStatusSection } from "../../../../apps/desktop/src/renderer/features/settings/components/SoftwareStatusSection";
import { SecurityPage } from "../../../../apps/thin-client/src/pages/SecurityPage";
import { NotificationProvider } from "../../../../modules/ui/shared/notifications/NotificationProvider";
import { SavedWindowSurface } from "../../../../modules/ui/shared/takeover/SavedWindowSurface";

const security = vi.hoisted(() => ({
  getSecurityStatus: vi.fn(),
  completePairing: vi.fn(),
  setDevSecurityMode: vi.fn(),
}));
vi.mock("../../../../apps/thin-client/src/security/securityApiClient", () => ({
  createSecurityApiClient: () => security,
}));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  localStorage.clear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  localStorage.clear();
});

async function render(page: ReactNode, appearance?: "dark" | "light") {
  await act(async () => root.render(
    <NotificationProvider>
      <main className="ui-shell" data-ui-theme={appearance}>
        <SavedWindowSurface>{page}</SavedWindowSurface>
      </main>
    </NotificationProvider>,
  ));
}

function button(text: string) {
  return Array.from(host.querySelectorAll("button")).find(item => item.textContent?.includes(text))!;
}

test("Software status opens only the requested reads, keeps failures private and preserves deliberate retry", async () => {
  const api = {
    memoryDiagnosticsEnabled: true,
    readFeatureLifecycleState: vi.fn()
      .mockRejectedValueOnce(new Error("private diagnostics"))
      .mockResolvedValue({ ok: true, value: { entries: [] } }),
    readComfyUiInstallStatus: vi.fn()
      .mockResolvedValueOnce({ ok: false, error: { message: "private install details" } })
      .mockResolvedValue({ ok: true, value: { status: "missing" } }),
    readPythonRuntimeStatus: vi.fn().mockResolvedValue({ ok: true, value: {
      supervisorStatus: "stopped", healthy: false, capabilities: [], logs: [],
    } }),
    controlPythonRuntime: vi.fn(),
    disposeIdleFeatures: vi.fn(),
    repairComfyUiInstall: vi.fn(),
  };
  vi.stubGlobal("desktopApi", api);
  const page = <div className="settings-page"><SoftwareStatusSection /></div>;
  await render(page, "light");
  expect(api.readFeatureLifecycleState).not.toHaveBeenCalled();
  expect(api.readComfyUiInstallStatus).not.toHaveBeenCalled();
  expect(api.readPythonRuntimeStatus).not.toHaveBeenCalled();

  await act(async () => button("Feature lifecycle diagnostics").click());
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Could not load feature diagnostics.");
  expect(host.textContent).not.toContain("private diagnostics");
  await act(async () => button("Retry").click());
  expect(api.readFeatureLifecycleState).toHaveBeenCalledTimes(2);
  expect(button("Dispose idle disposable features")).toBeDefined();
  const table = host.querySelector('[role="region"][aria-label="Feature lifecycle diagnostics table"]');
  expect(table?.getAttribute("tabindex")).toBe("0");
  expect(table?.querySelectorAll("th")).toHaveLength(5);

  await act(async () => button("ComfyUI install status").click());
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Could not load ComfyUI install status.");
  expect(host.textContent).not.toContain("private install details");
  const retry = button("Retry");
  await render(page, "dark");
  expect(button("Retry")).toBe(retry);
  expect(api.readComfyUiInstallStatus).toHaveBeenCalledTimes(1);
  await act(async () => retry.click());
  expect(api.readComfyUiInstallStatus).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain("ComfyUI install status: missing");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(api.readPythonRuntimeStatus).not.toHaveBeenCalled();

  await act(async () => button("Python runtime controls").click());
  expect(api.readPythonRuntimeStatus).toHaveBeenCalledTimes(1);
  const runtime = host.querySelector("footer")!;
  expect(runtime.textContent).toContain("Status: stopped");
  await render(page);
  expect(host.querySelector("footer")).toBe(runtime);
  expect(api.controlPythonRuntime).not.toHaveBeenCalled();
  expect(api.disposeIdleFeatures).not.toHaveBeenCalled();
  expect(api.repairComfyUiInstall).not.toHaveBeenCalled();
});

test("Managed status retains denied guidance and the certificate warning without new controls", async () => {
  security.getSecurityStatus
    .mockRejectedValueOnce({ status: 403, code: "security.forbidden", message: "private refusal" })
    .mockResolvedValue({
      mode: "lan-https-token", httpsEnabled: true, httpsRequired: true,
      tls: { mode: "auto-local-ca", source: "generated", hosts: ["<b>Example</b>"],
        localCa: { available: true, downloadUrl: "/api/security/tls/local-ca.pem" } },
    });
  await render(<SecurityPage />, "dark");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("does not have permission");
  expect(host.textContent).not.toContain("private refusal");
  expect(host.textContent).not.toContain("HTTP only");
  const refresh = button("Refresh status");
  await render(<SecurityPage />, "light");
  expect(button("Refresh status")).toBe(refresh);
  expect(security.getSecurityStatus).toHaveBeenCalledTimes(1);
  await act(async () => refresh.click());
  expect(security.getSecurityStatus).toHaveBeenCalledTimes(2);
  expect(host.querySelectorAll("button")).toHaveLength(1);
  expect(host.textContent).toContain("Current listener: HTTPS enabled");
  expect(host.textContent).toContain("No automatic trust-store installation is performed.");
  expect(host.textContent).toContain("<b>Example</b>");
  expect(host.querySelector("b")).toBeNull();
  expect(host.querySelector("a")?.getAttribute("href")).toBe("/api/security/tls/local-ca.pem");
  expect(host.querySelector("a")?.getAttribute("rel")).toBe("noreferrer");
  expect(security.completePairing).not.toHaveBeenCalled();
  expect(security.setDevSecurityMode).not.toHaveBeenCalled();
});
