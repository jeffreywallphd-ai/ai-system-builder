import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import path from "node:path";
import {startAdmittedTrainingPortfolio, fixedTrainingPackageDigest} from "../headless-model-hosts/training-portfolio-admission.mjs";
import {ordinary} from "../../../helpers/native-qualification/provided-data/package-tree.mjs";
import {assertAssetSystemSourceIdentity} from "../asset-system-source-identity.mjs";
import {createVisualComposerHostLaunchPlan} from "./visual-composer-host-lifecycle.mjs";
import {resolveVisualComposerQualificationEnvironment} from "./visual-composer-qualification-environment.mjs";

export default async function trainingPortfolioGlobalSetup(config) {
  assert.equal(config.projects.length, 1);
  assert.equal(config.projects[0].name, "packaged-desktop");
  const {root, admitted} = await startAdmittedTrainingPortfolio("desktop");
  const plan = createVisualComposerHostLaunchPlan({repoRoot: root, runId: admitted.run_id, electronNodeExecutablePath: process.execPath});
  await ordinary(plan.desktop.executablePath);
  await ordinary(plan.desktop.seed.command);
  let directory = root;
  for (const part of ["artifacts", "qualification", "visual-composer", "d"]) {
    directory = path.join(directory, part);
    try {await mkdir(directory);} catch (error) {if (error.code !== "EEXIST") throw error;}
    await ordinary(directory, true);
  }
  const isolated = path.dirname(plan.paths.desktopDataRoot);
  assert.equal(path.dirname(isolated), directory);
  await mkdir(isolated);
  await mkdir(plan.paths.desktopDataRoot);
  await ordinary(plan.paths.desktopDataRoot, true);
  Object.assign(process.env, resolveVisualComposerQualificationEnvironment(plan, admitted.source_revision), {
    VISUAL_COMPOSER_HEADLESS_TRAINING_PORTFOLIO: "1", AISB_QUALIFICATION_ALLOW_TRAINING_FOCUS: "1",
    VISUAL_COMPOSER_MODEL_WINDOW_NODE_SEED: "1",
  });
  // The focused spec seeds its own unique profile. It does not package the app
  // again, start a second host, or open an interactive window from setup.
  return async () => {
    await assertAssetSystemSourceIdentity(root, admitted.source_revision);
    assert.equal(await fixedTrainingPackageDigest(root), admitted.package_digest);
  };
}
