import { describe, expect, it } from "vitest";

import { passwordStrength } from "./password";

describe("passwordStrength", () => {
  it("rates passwords from empty to strong", () => {
    expect(passwordStrength("").score).toBe(0);
    expect(passwordStrength("short").label).toBe("Too short");
    expect(passwordStrength("password").label).toBe("Weak");
    expect(passwordStrength("aaaaaaaaaaaa").label).toBe("Weak");
    expect(passwordStrength("correcthorse1").label).toBe("Fair");
    expect(passwordStrength("Correcthorse9").label).toBe("Good");
    expect(passwordStrength("Correct-horse-battery-9").label).toBe("Strong");
  });
});
