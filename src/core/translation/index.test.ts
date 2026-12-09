import { describe, expect, it } from "vitest";

import * as core from "../index.js";
import { invalidateFetchLocalizationCache } from "./fetch-localization.js";

describe("lingop/core translation exports", () => {
  it("exports invalidateFetchLocalizationCache so apps can offer a manual retry", () => {
    expect(core.invalidateFetchLocalizationCache).toBe(invalidateFetchLocalizationCache);
  });
});
