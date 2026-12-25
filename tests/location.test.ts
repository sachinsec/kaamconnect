import { describe, expect, it } from "vitest";
import { resolveServiceLocation } from "../src/lib/location/selection";

describe("user-entered service locations", () => {
  it("accepts a bounded location without an official directory", () => {
    expect(resolveServiceLocation({ city: "Rampur", district: "Rampur", state: "Uttar Pradesh", pincode: "244901" }))
      .toEqual({ city: "Rampur", district: "Rampur", state: "Uttar Pradesh", pincode: "244901" });
  });

  it("trims values and accepts an omitted PIN code", () => {
    expect(resolveServiceLocation({ city: " Rampur ", district: " Rampur ", state: " Uttar Pradesh " }))
      .toEqual({ city: "Rampur", district: "Rampur", state: "Uttar Pradesh", pincode: "" });
  });

  it("rejects missing or overlong names and malformed PIN codes", () => {
    expect(resolveServiceLocation({ city: "R", district: "Rampur", state: "Uttar Pradesh" })).toBeNull();
    expect(resolveServiceLocation({ city: "Rampur", district: "Rampur", state: "Uttar Pradesh", pincode: "12345" })).toBeNull();
    expect(resolveServiceLocation({ city: "x".repeat(101), district: "Rampur", state: "Uttar Pradesh" })).toBeNull();
  });
});
