import path from "node:path";

export const BOUNDED_TRAINING_TEMP_PREFIX = "bt-";
/** Existing generated fixture only. Importing its pins never registers a test,
 * loads a model or starts Python. These are not model-quality thresholds. */
export const GENERATED_TINY_MODEL_INPUT_FILES: Readonly<Record<string, readonly [number, string]>> = Object.freeze({
  "config.json": Object.freeze([709, "765462b5e836b625df446296362da03c198aed7d48e78348c52f5ae774201759"] as const),
  "generation_config.json": Object.freeze([139, "4990c5a029c760527166fd23b4a271b708f4103e65f8d72c7fd82c3e473478db"] as const),
  "model.safetensors": Object.freeze([20296, "7456621de2dc70bc6d15842f06fb4979fdf6f69883d5c8b32b36ca417ca0a8f0"] as const),
  "special_tokens_map.json": Object.freeze([105, "24a2eb7fafa590e021f00c12ba04ce24c08cf42708f302ed2d75651eabd1e1f9"] as const),
  "tokenizer.json": Object.freeze([2322, "09d6a42fb7d65f00830f96a7b196eb3632de4254cf188df91689cd32307aaed1"] as const),
  "tokenizer_config.json": Object.freeze([669, "c21328e6f6657edc1445c8fe0a8816cd98f8f6af9aa913df01b75f6e76ca5f04"] as const),
});
export const QUALIFIED_TRAINING_PYTHON_SHA256 = "1c4e9fbd9259294528031a567cef76b0a45254b66d612cf58de267928d1defbb";
/** Fixed child-only qualification policy. No product device defaults or ambient
 * process settings change. Transformers/Accelerate explicitly selects CPU. */
export const BOUNDED_TRAINING_CPU_ENVIRONMENT = Object.freeze({
  ACCELERATE_USE_CPU: "true", CUDA_VISIBLE_DEVICES: "-1", HIP_VISIBLE_DEVICES: "-1",
  OMP_NUM_THREADS: "1", MKL_NUM_THREADS: "1",
});
/** Windows Datasets cache locks repeat the cache path in their filename. Keep
 * this qualification root short without disabling locks or changing limits.
 * The caller must still verify every parent component and own the new root. */
export function boundedTrainingTempParent(localAppData: unknown): string {
  const unavailable = () => new Error("A short local Windows temporary folder is required for bounded training qualification.");
  if (typeof localAppData !== "string" || !/^[A-Za-z]:\\/.test(localAppData) ||
      /[\x00-\x1f\x7f]/.test(localAppData) || localAppData.slice(2).includes(":") || localAppData !== path.win32.normalize(localAppData)) throw unavailable();
  const parent = path.win32.join(localAppData, "Temp");
  // mkdtemp appends six characters; include its separator and fixed prefix.
  if (parent.length + 1 + BOUNDED_TRAINING_TEMP_PREFIX.length + 6 > 60) throw unavailable();
  return parent;
}
