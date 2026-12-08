import { createHash, createHmac } from "node:crypto";

const hmac = (key: Buffer | string, data: string) => createHmac("sha256", key).update(data).digest();
const sha256Hex = (data: string) => createHash("sha256").update(data).digest("hex");
// RFC 3986 encoding, as AWS Signature Version 4 requires.
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

export type PresignInput = {
  method: "GET" | "PUT" | "DELETE" | "HEAD";
  host: string;
  /** Absolute path, starting with "/", not yet encoded. */
  path: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  service?: string;
  expiresSeconds: number;
  now?: Date;
  /** Extra query parameters that become part of the signature, such as response-content-disposition. */
  query?: Record<string, string>;
};

/**
 * Builds an AWS Signature V4 presigned URL (query string authentication).
 * Works for Amazon S3 and for Cloudflare R2, which speaks the same protocol.
 * Verified against the worked example in the AWS documentation (see tests/storage.test.ts).
 */
export function presignUrl(o: PresignInput): string {
  const service = o.service ?? "s3";
  const amzDate = (o.now ?? new Date()).toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${o.region}/${service}/aws4_request`;
  const params: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${o.accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(o.expiresSeconds),
    "X-Amz-SignedHeaders": "host",
    ...o.query,
  };
  const canonicalQuery = Object.keys(params)
    .sort()
    .map((k) => `${enc(k)}=${enc(params[k])}`)
    .join("&");
  const canonicalPath = o.path.split("/").map(enc).join("/");
  const canonicalRequest = [o.method, canonicalPath, canonicalQuery, `host:${o.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const key = hmac(hmac(hmac(hmac("AWS4" + o.secretAccessKey, day), o.region), service), "aws4_request");
  const signature = hmac(key, stringToSign).toString("hex");
  return `https://${o.host}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}
