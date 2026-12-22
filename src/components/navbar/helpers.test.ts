import { describe, expect, it } from "vitest";
import { getInitials } from "./helpers";

describe("getInitials", () => {
  it.each([
    ["Ada Lovelace", "AL"],
    ["  ada king   lovelace ", "AL"],
    ["Ada", "A"],
    ["ada@example.com", "A"],
    ["   ", ""],
  ])("%s -> %s", (input, expected) => {
    expect(getInitials(input)).toBe(expected);
  });
});
