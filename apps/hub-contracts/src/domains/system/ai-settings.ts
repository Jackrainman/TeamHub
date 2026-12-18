import { z } from 'zod';

export const AiSettingsResponseSchema = z.object({
  baseUrl: z.string().min(1),
  model: z.string(),
  hasApiKey: z.boolean(),
  apiKey: z.string(),
  updatedAt: z.string().nullable(),
});
export const AiSettingsRequestSchema = z.object({
  baseUrl: z.string().trim().min(1).max(500).regex(/^https?:\/\//, 'baseUrl must be an HTTP(S) URL'),
  model: z.string().trim().max(200),
  apiKey: z.string().trim().max(500).optional(),
});
export const AiConnectionTestResponseSchema = z.object({ ok: z.literal(true), models: z.array(z.string()) });
export type AiSettingsResponse = z.infer<typeof AiSettingsResponseSchema>;
export type AiSettingsRequest = z.infer<typeof AiSettingsRequestSchema>;
export type AiConnectionTestResponse = z.infer<typeof AiConnectionTestResponseSchema>;
