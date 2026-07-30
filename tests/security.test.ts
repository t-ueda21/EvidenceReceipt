import { describe, expect, it } from "vitest";

import { isPrivateAddress, validateFetchUrl } from "../src/security.js";

describe("network safety", () => {
  it.each([
    "127.0.0.1",
    "10.0.0.1",
    "172.16.1.1",
    "192.168.1.1",
    "169.254.169.254",
    "::1",
    "fd00::1"
  ])("recognizes private or reserved address %s", (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it("allows a public IP address", () => {
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
  });

  it("blocks local URLs by default", async () => {
    await expect(
      validateFetchUrl("http://127.0.0.1/test", {
        allowPrivateNetworks: false
      })
    ).rejects.toThrow(/blocked/iu);
  });

  it("allows local URLs only when explicitly enabled", async () => {
    const result = await validateFetchUrl("http://127.0.0.1/test", {
      allowPrivateNetworks: true
    });
    expect(result.hostname).toBe("127.0.0.1");
  });

  it("rejects non-http protocols and credentials", async () => {
    await expect(
      validateFetchUrl("file:///tmp/secret", {
        allowPrivateNetworks: true
      })
    ).rejects.toThrow(/http and https/iu);
    await expect(
      validateFetchUrl("https://user:password@example.com", {
        allowPrivateNetworks: true
      })
    ).rejects.toThrow(/credentials/iu);
  });
});
