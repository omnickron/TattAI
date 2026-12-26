import { describe, expect, it } from "vitest";
import { normalizeInstagram, parseProfile, slugProblem, suggestSlug } from "./profile";

const base = {
  slug: "kim",
  displayName: "Kim",
  headline: "",
  bio: "",
  styles: ["Fineline", "Fineline", "Blackwork"],
  accentColor: "#AA3300",
  theme: "DARK" as const,
  font: "CLASSIC" as const,
  instagram: "https://www.instagram.com/Kim.Tattoo/",
  studioName: "",
  studioAddress: "",
  studioWebsite: "",
  requestsEnabled: true,
  published: true,
};

describe("public profile settings", () => {
  it("suggests an address from the name", () => {
    expect(suggestSlug("Kim Novák")).toBe("kim-novak");
    expect(suggestSlug("Jörg Weiß")).toBe("jorg-weiss");
  });
  it("rejects bad and reserved addresses", () => {
    expect(slugProblem("ki")).toMatch(/3–30/);
    expect(slugProblem("Kim")).toMatch(/Kleinbuchstaben/);
    expect(slugProblem("-kim")).not.toBeNull();
    expect(slugProblem("calendar")).toMatch(/reserviert/);
    expect(slugProblem("kim-novak")).toBeNull();
  });
  it("normalizes Instagram names", () => {
    expect(normalizeInstagram("@kim.tattoo")).toBe("kim.tattoo");
    expect(normalizeInstagram("instagram.com/kim_ink?igsh=1")).toBe("kim_ink");
    expect(normalizeInstagram("kim tattoo")).toBeNull();
  });
  it("cleans the form data", () => {
    const r = parseProfile(base);
    expect(r.ok && r.data).toMatchObject({
      styles: ["Fineline", "Blackwork"],
      accentColor: "#aa3300",
      instagram: "kim.tattoo",
      headline: null,
      studioWebsite: null,
    });
    expect(parseProfile({ ...base, studioWebsite: "studio.de" })).toMatchObject({ ok: false });
    expect(parseProfile({ ...base, accentColor: "red" })).toMatchObject({ ok: false });
  });
});
