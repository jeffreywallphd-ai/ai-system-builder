/** Explicit real installed-input / backend lifecycle case. No inference. */
import {qualifyManagedSystemWorkflow} from "./managed-headless-system-workflow";

if (require.main === module) void qualifyManagedSystemWorkflow("pretrained-model").then(() => {
  process.stdout.write('{"status":"passed","feature":"managed-pretrained-system-workflow"}\n');
}).catch(() => {
  process.stderr.write('{"status":"failed","code":"managed-pretrained-system-workflow.unqualified"}\n');
  process.exitCode = 1;
});
