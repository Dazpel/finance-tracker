import { describe, it, expect } from "vitest";
import { detectStrongSignal } from "./categorize";

// Stored convention: revenue/deposits NEGATIVE, expenses POSITIVE.
describe("detectStrongSignal revenue gate", () => {
  it("payroll DEPOSIT (negative amount) is Revenue", () => {
    expect(
      detectStrongSignal({
        name: "ACME Payroll",
        plaidCategory: ["Transfer", "Payroll"],
        amount: -2000,
        merchantName: null,
      }),
    ).toBe("Revenue");
  });

  it("vendor expense named payroll (positive amount) is NOT Revenue", () => {
    expect(
      detectStrongSignal({
        name: "Gusto Subscription",
        plaidCategory: ["Service", "Subscription"],
        amount: 40,
        merchantName: "Gusto",
      }),
    ).not.toBe("Revenue");
  });

  it("transfer-root inflow without an income leaf is NOT forced to Revenue", () => {
    expect(
      detectStrongSignal({
        name: "Zelle From X",
        plaidCategory: ["Transfer"],
        amount: -150,
        merchantName: null,
      }),
    ).toBeNull();
    expect(
      detectStrongSignal({
        name: "Online Transfer from Savings",
        plaidCategory: ["Transfer", "Internal Account Transfer"],
        amount: -500,
        merchantName: null,
      }),
    ).toBeNull();
  });

  it("transfer deposit / interest leaves (negative) are Revenue", () => {
    expect(
      detectStrongSignal({
        name: "Mobile Deposit",
        plaidCategory: ["Transfer", "Deposit"],
        amount: -300,
        merchantName: null,
      }),
    ).toBe("Revenue");
    expect(
      detectStrongSignal({
        name: "Interest Paid",
        plaidCategory: ["Interest", "Interest Earned"],
        amount: -2,
        merchantName: null,
      }),
    ).toBe("Revenue");
  });

  it("deterministic outflow leaves are unaffected by the sign fix", () => {
    expect(
      detectStrongSignal({
        name: "Shell",
        plaidCategory: ["Travel", "Gas Stations"],
        amount: 40,
        merchantName: "Shell",
      }),
    ).toBe("Car");
  });
});

describe("detectStrongSignal refunds", () => {
  const refund = (merchantName: string | null) =>
    detectStrongSignal({
      name: "Refund",
      plaidCategory: ["Shops", "Refund"],
      amount: -20,
      merchantName,
    });

  it("refund with no or generic merchant is Revenue", () => {
    expect(refund(null)).toBe("Revenue");
    expect(refund("  ")).toBe("Revenue");
    expect(refund("SQ *CAFE")).toBe("Revenue");
    expect(refund("Refund Dept")).toBe("Revenue");
  });

  it("refund from any real merchant defers (no brand allowlist)", () => {
    expect(refund("Amazon")).toBeNull();
    expect(refund("Local Bike Shop")).toBeNull();
    expect(refund("Squarespace")).toBeNull();
  });
});

describe("detectStrongSignal abbreviated interest", () => {
  const intrst = (amount: number) =>
    detectStrongSignal({
      name: "INTRST PYMNT",
      plaidCategory: ["Transfer", "Credit"],
      amount,
      merchantName: null,
    });

  it("is Revenue only when money comes in", () => {
    expect(intrst(-4.22)).toBe("Revenue");
    expect(intrst(4.22)).toBeNull();
  });
});
