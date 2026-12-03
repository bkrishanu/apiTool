import { z } from "zod";

export const MAX_TIMEOUT_MS = 120_000;

export const proxyRequestSchema = z.object({
  method: z
    .string()
    .regex(/^[A-Za-z]+$/)
    .max(16),
  url: z.string().url().max(16_384),
  headers: z.array(z.tuple([z.string().max(1024), z.string().max(65_536)])).max(200),
  body: z
    .discriminatedUnion("type", [
      z.object({ type: z.literal("text"), text: z.string() }),
      z.object({ type: z.literal("base64"), data: z.string() }),
      z.object({
        type: z.literal("multipart"),
        parts: z.array(
          z.union([
            z.object({ name: z.string(), value: z.string() }),
            z.object({ name: z.string(), fileName: z.string(), contentType: z.string(), data: z.string() }),
          ]),
        ),
      }),
    ])
    .nullable(),
  timeoutMs: z.number().int().min(1000).max(MAX_TIMEOUT_MS).default(30_000),
  followRedirects: z.boolean().default(true),
});

export type ProxyRequest = z.infer<typeof proxyRequestSchema>;

export interface ProxySuccess {
  ok: true;
  status: number;
  statusText: string;
  headers: [string, string][];
  /** Headers the proxy actually sent upstream. */
  sentHeaders: [string, string][];
  body: string; // base64
  size: number;
  truncated: boolean;
  timeMs: number;
  finalUrl: string;
  redirects: string[];
}

export interface ProxyFailure {
  ok: false;
  error: { code: string; message: string };
}

export type ProxyResponse = ProxySuccess | ProxyFailure;
