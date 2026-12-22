import { describe, it, expect } from "vitest";
import { selectPropagationTargets } from "./selectPropagationTargets";
import type { PropagationCandidate, UserCorrection } from "./types";

const correction = (o: Partial<UserCorrection> = {}): UserCorrection => ({
  id: "c1",
  merchantName: "Acme Coffee",
  name: "ACME COFFEE 123",
  amount: 5,
  date: "2026-12-03",
  category: "Food & Drink",
  ...o,
});

const candidate = (o: Partial<PropagationCandidate> = {}): PropagationCandidate => ({
  id: "r1",
  merchantName: "Acme Coffee",
  name: "ACME COFFEE 456",
  amount: 7,
  userCategoryOverride: "Groceries",
  ...o,
});

describe("selectPropagationTargets", () => {
  it("selects same-merchant same-flow rows with a different category", () => {
    const out = selectPropagationTargets(
      [correction()],
      [candidate({ id: "r1" }), candidate({ id: "r2", userCategoryOverride: null })],
    );
    expect(out.get("Food & Drink")).toEqual(["r1", "r2"]);
  });

  it("skips rows already in the corrected category", () => {
    const out = selectPropagationTargets(
      [correction()],
      [candidate({ userCategoryOverride: "Food & Drink" })],
    );
    expect(out.size).toBe(0);
  });

  it("does not cross flow direction", () => {
    const out = selectPropagationTargets([correction()], [candidate({ amount: -7 })]);
    expect(out.size).toBe(0);
  });

  it("does not touch other merchants", () => {
    const out = selectPropagationTargets(
      [correction()],
      [candidate({ merchantName: "Other Place", name: "OTHER" })],
    );
    expect(out.size).toBe(0);
  });

  it("skips generic or empty merchants", () => {
    const generic = correction({ merchantName: "SQ *CAFE", name: "SQ *CAFE" });
    expect(
      selectPropagationTargets([generic], [candidate({ merchantName: "SQ *CAFE" })]).size,
    ).toBe(0);
    const empty = correction({ merchantName: null, name: "" });
    expect(
      selectPropagationTargets([empty], [candidate({ merchantName: null, name: "" })]).size,
    ).toBe(0);
  });

  it("never re-targets the corrected row itself", () => {
    const out = selectPropagationTargets([correction({ id: "r1" })], [candidate({ id: "r1" })]);
    expect(out.size).toBe(0);
  });
});
