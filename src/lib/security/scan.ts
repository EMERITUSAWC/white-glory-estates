import net from "node:net";

/**
 * Virus scanning for uploaded documents through ClamAV's clamd, using its INSTREAM command over TCP.
 * UPLOAD_SCAN: none (default), clamav (scan, but keep working if the scanner is down) or required (refuse files that could not be checked).
 */
export type ScanMode = "none" | "clamav" | "required";
export type ScanSettings = { mode: ScanMode; host: string; port: number; timeoutMs: number };
export type ScanResult = { status: "clean" } | { status: "infected"; signature: string } | { status: "error"; message: string } | { status: "skipped" };

export function scanSettings(env: NodeJS.ProcessEnv = process.env): ScanSettings {
  const m = env.UPLOAD_SCAN;
  return {
    mode: m === "clamav" || m === "required" ? m : "none",
    host: env.CLAMD_HOST || "127.0.0.1",
    port: Number(env.CLAMD_PORT) || 3310,
    timeoutMs: Number(env.CLAMD_TIMEOUT_MS) || 20_000,
  };
}

const CHUNK = 64 * 1024;

export function scanBuffer(body: Buffer, settings: ScanSettings = scanSettings()): Promise<ScanResult> {
  if (settings.mode === "none") return Promise.resolve({ status: "skipped" });
  return new Promise((resolve) => {
    let reply = "";
    let done = false;
    const finish = (r: ScanResult) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve(r);
    };
    const sock = net.connect({ host: settings.host, port: settings.port });
    sock.setTimeout(settings.timeoutMs, () => finish({ status: "error", message: "The scanner did not answer in time." }));
    sock.on("error", (e) => finish({ status: "error", message: `Could not reach the scanner: ${e.message}` }));
    sock.on("connect", () => {
      sock.write("zINSTREAM\0");
      for (let i = 0; i < body.length; i += CHUNK) {
        const piece = body.subarray(i, i + CHUNK);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(piece.length);
        sock.write(len);
        sock.write(piece);
      }
      sock.write(Buffer.alloc(4)); // a zero length chunk ends the stream
    });
    sock.on("data", (d) => (reply += d.toString()));
    sock.on("end", () => {
      const text = reply.replace(/\0/g, "").trim();
      const found = /^stream: (.+) FOUND$/.exec(text);
      if (found) return finish({ status: "infected", signature: found[1] });
      if (text === "stream: OK") return finish({ status: "clean" });
      finish({ status: "error", message: text || "The scanner closed the connection without an answer." });
    });
  });
}
