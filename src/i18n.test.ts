import { describe, expect, it } from "vitest";
import { gameName, itemModText, language, modText, t } from "./i18n";

describe("i18n (English-only)", () => {
  it("returns English text and fills placeholders", () => {
    expect(language.value).toBe("en");
    expect(t("Options")).toBe("Options");
    expect(t("Note {n}", { n: 3 })).toBe("Note 3");
    expect(t("Missing {x}", {})).toBe("Missing {x}");
  });

  it("returns game names and mod text unchanged", () => {
    expect(gameName("Chaos Orb")).toBe("Chaos Orb");
    expect(modText("+(10-20) to maximum Life")).toBe("+(10-20) to maximum Life");
    expect(itemModText("+(10-20) to maximum Life")).toBe("+(10-20) to maximum Life");
  });
});
