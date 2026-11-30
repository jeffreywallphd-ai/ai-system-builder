/** Explicit controlled transfer only; no model execution or authentic supplier claim. */
import {registerPublicModelDownloadTests} from "./public-model-download-feature";
import {requireValidTinyDownloadExecution} from "./public-model-download-inputs";

if (require.main === module) {
  requireValidTinyDownloadExecution(process.env, process.argv);
  registerPublicModelDownloadTests("generated-tiny");
}
