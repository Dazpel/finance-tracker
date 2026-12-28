import { describe, it, expect } from "vitest";
import { categorizeBatch } from "./categorize";

// Exercises only the deterministic paths (lookup + signal) — no LLM call.
describe("categorizeBatch precedence (no LLM)", () => {
  it("correction map wins, tagged 'lookup'", async () => {
    const map = new Map([["stripe|in", "Revenue" as const]]);
    const { assignments: out } = await categorizeBatch(
      [
        {
          id: "1",
          name: "Stripe",
          merchantName: "Stripe",
          plaidCategory: ["Service"],
          amount: -500,
        },
      ],
      [],
      map,
    );
    expect(out.get("1")).toEqual({ category: "Revenue", source: "lookup" });
  });

  it("falls back to deterministic signal, tagged 'signal'", async () => {
    const { assignments: out } = await categorizeBatch(
      [
        {
          id: "2",
          name: "Shell",
          merchantName: "Shell",
          plaidCategory: ["Travel", "Gas Stations"],
          amount: 40,
        },
      ],
      [],
      new Map(),
    );
    expect(out.get("2")).toEqual({ category: "Car", source: "signal" });
  });

  it("refund from a corrected merchant reuses the outflow correction", async () => {
    const map = new Map([["local bike shop|out", "Shopping" as const]]);
    const { assignments: out } = await categorizeBatch(
      [
        {
          id: "3",
          name: "LOCAL BIKE SHOP REFUND",
          merchantName: "Local Bike Shop",
          plaidCategory: ["Shops", "Refund"],
          amount: -45,
        },
      ],
      [],
      map,
    );
    expect(out.get("3")).toEqual({ category: "Shopping", source: "lookup" });
  });

  it("a non-refund inflow does not borrow the outflow correction", async () => {
    const map = new Map([["acme|out", "Shopping" as const]]);
    const { assignments: out } = await categorizeBatch(
      [
        {
          id: "4",
          name: "ACME PAYROLL",
          merchantName: "Acme",
          plaidCategory: ["Transfer", "Payroll"],
          amount: -2000,
        },
      ],
      [],
      map,
    );
    expect(out.get("4")).toEqual({ category: "Revenue", source: "signal" });
  });
});
