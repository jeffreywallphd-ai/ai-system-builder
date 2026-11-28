import { execFile } from "node:child_process";
import { join } from "node:path";

// Fixed code only. Secret bytes travel over pipes, never command arguments or files.
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Security
  $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
  $bytes = [Convert]::FromBase64String($request.bytes)
  $entropy = [Convert]::FromBase64String($request.entropy)
  if ($bytes.Length -gt 4096 -or $entropy.Length -gt 512) { exit 1 }
  $scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser
  if ($request.operation -eq 'protect') {
    $result = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $entropy, $scope)
  } elseif ($request.operation -eq 'unprotect') {
    $result = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $entropy, $scope)
  } else { exit 1 }
  [Console]::Out.Write([Convert]::ToBase64String($result))
} catch { exit 1 }
`;
const ENCODED_SCRIPT = Buffer.from(SCRIPT, "utf16le").toString("base64");

/** Windows account protection, not isolation from other processes of that account. */
export async function windowsCurrentUserSecretProtection(
  operation: "protect" | "unprotect", bytes: Buffer, entropy: Buffer,
): Promise<Buffer> {
  const unavailable = () => new Error("Private message key protection is unavailable.");
  if (process.platform !== "win32" || bytes.length > 4096 || entropy.length > 512) throw unavailable();
  const executable = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return new Promise((resolve, reject) => {
    const child = execFile(executable, ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", ENCODED_SCRIPT], {
      encoding: "utf8", windowsHide: true, timeout: 10_000, maxBuffer: 8192,
    }, (error, stdout) => {
      if (error || stdout.length > 8192 || !/^[A-Za-z0-9+/]+={0,2}$/.test(stdout)) return reject(unavailable());
      const result = Buffer.from(stdout, "base64");
      if (result.length > 4096 || result.toString("base64") !== stdout) return reject(unavailable());
      resolve(result);
    });
    child.stdin?.on("error", () => { /* The original child's fixed failure is handled above. */ });
    child.stdin?.end(JSON.stringify({ operation, bytes: bytes.toString("base64"), entropy: entropy.toString("base64") }));
  });
}
