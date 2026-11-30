import {describe, expect, it} from "../../../../testing/node-test";
import {captureAssetAuthoringOrigin, mergeAssetAuthoringOrigins} from "..";

describe("trusted asset authoring origin", () => {
  it("captures only an own finite value without invoking accessors or inherited defaults", () => {
    const options = {authoringOrigin: "ai-generated"};
    const captured = captureAssetAuthoringOrigin(options);
    options.authoringOrigin = "human-authored";
    expect(captured).toBe("ai-generated");
    expect(captureAssetAuthoringOrigin({})).toBeUndefined();
    expect(captureAssetAuthoringOrigin({authoringOrigin: undefined})).toBeUndefined();
    let calls = 0;
    for (const value of [Object.defineProperty({}, "authoringOrigin", {get() {calls++; return "ai-generated";}}),
      Object.create({get authoringOrigin() {calls++; return "ai-generated";}}), {authoringOrigin: "trusted"}, null, []]) {
      expect(() => captureAssetAuthoringOrigin(value as object)).toThrow(/origin/i);
    }
    expect(calls).toBe(0);
  });
  it("preserves legacy and same-origin changes and retains mixed history", () => {
    expect(mergeAssetAuthoringOrigins(undefined, undefined)).toBeUndefined();
    expect(mergeAssetAuthoringOrigins(undefined, "human-authored")).toBe("human-authored");
    expect(mergeAssetAuthoringOrigins(undefined, "ai-generated")).toBe("mixed");
    for (const origin of ["human-authored", "ai-generated"] as const) {
      expect(mergeAssetAuthoringOrigins(origin, origin)).toBe(origin);
      expect(mergeAssetAuthoringOrigins("mixed", origin)).toBe("mixed");
    }
    expect(mergeAssetAuthoringOrigins("ai-generated", "human-authored")).toBe("mixed");
    expect(() => mergeAssetAuthoringOrigins("trusted" as never, "human-authored")).toThrow(/origin/i);
    expect(() => mergeAssetAuthoringOrigins("human-authored", "trusted" as never)).toThrow(/origin/i);
  });
});
