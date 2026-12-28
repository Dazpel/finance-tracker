import { describe, expect, it } from "vitest";
import { convertToCSV } from "./functions";

describe("convertToCSV", () => {
  it("doubles quotes, as the CSV format and our own importer expect", () => {
    const csv = convertToCSV([{ amount: 5, category: ["Car"], date: "2026-12-01", name: 'Joe "The Tire" Shop' }]);

    expect(csv.split("\n")[1]).toBe('"5","Car","2026-12-01","Joe ""The Tire"" Shop"');
  });
});
