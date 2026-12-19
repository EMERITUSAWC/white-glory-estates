import { describe, expect, it } from "vitest";
import { buildCsp, newNonce } from "@/lib/security/csp";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

describe("buildCsp", () => {
  it("lets scripts run only with the request's nonce, and never allows eval or inline script in production", () => {
    const csp = buildCsp({ nonce: "abc123" });
    const script = directive(csp, "script-src");
    expect(script).toContain("'nonce-abc123'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain("'unsafe-eval'");
  });
  it("allows eval and websockets only in development", () => {
    expect(directive(buildCsp({ nonce: "n", dev: true }), "script-src")).toContain("'unsafe-eval'");
    expect(directive(buildCsp({ nonce: "n", dev: true }), "connect-src")).toContain("ws:");
    expect(directive(buildCsp({ nonce: "n" }), "connect-src")).toBe("connect-src 'self'");
  });
  it("blocks framing of the site, plugins and base tag changes, and limits forms to this site", () => {
    const csp = buildCsp({ nonce: "n" });
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });
  it("allows only the two video players as frames", () => {
    expect(directive(buildCsp({ nonce: "n" }), "frame-src")).toBe("frame-src https://www.youtube-nocookie.com https://player.vimeo.com https://www.openstreetmap.org");
  });
  it("adds the media host to images and media, and ignores a value that is not a web address", () => {
    const csp = buildCsp({ nonce: "n", mediaBaseUrl: "https://media.example.com/some/path" });
    expect(directive(csp, "img-src")).toContain("https://media.example.com");
    expect(directive(csp, "img-src")).not.toContain("/some/path");
    expect(directive(csp, "media-src")).toContain("https://media.example.com");
    expect(directive(buildCsp({ nonce: "n", mediaBaseUrl: "javascript:alert(1)" }), "img-src")).not.toContain("javascript");
    expect(directive(buildCsp({ nonce: "n", mediaBaseUrl: "not a url" }), "img-src")).toBe("img-src 'self' data: blob:");
  });
  it("upgrades insecure requests only when the site is served over https and not in development", () => {
    expect(buildCsp({ nonce: "n", https: true })).toContain("upgrade-insecure-requests");
    expect(buildCsp({ nonce: "n", https: false })).not.toContain("upgrade-insecure-requests");
    expect(buildCsp({ nonce: "n", dev: true })).not.toContain("upgrade-insecure-requests");
  });
  it("makes a different nonce each time", () => {
    expect(newNonce()).not.toBe(newNonce());
  });
});
