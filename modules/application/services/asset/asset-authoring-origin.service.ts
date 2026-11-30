type Origin = "human-authored" | "ai-generated";
type Authorship = Origin | "mixed";
function invalid(): never {throw new Error("Asset authoring origin is invalid.");}

/** Trusted composition only. No request field, accessor or inherited default. */
export function captureAssetAuthoringOrigin(options: object): Origin | undefined {
  if (!options || typeof options !== "object" || Array.isArray(options)) invalid();
  const field = Object.getOwnPropertyDescriptor(options, "authoringOrigin");
  if (field ? !("value" in field) : "authoringOrigin" in options) invalid();
  const value: unknown = field?.value;
  if (value !== undefined && value !== "human-authored" && value !== "ai-generated") invalid();
  return value;
}

/** Legacy absence is preserved; an edit across origins cannot erase history. */
export function mergeAssetAuthoringOrigins(previous: Authorship | undefined, current: Origin | undefined): Authorship | undefined {
  if (previous !== undefined && previous !== "human-authored" && previous !== "ai-generated" && previous !== "mixed") invalid();
  if (current !== undefined && current !== "human-authored" && current !== "ai-generated") invalid();
  if (previous === undefined && current === undefined) return undefined;
  const before = previous ?? "human-authored";
  return before === (current ?? "human-authored") ? before : "mixed";
}
