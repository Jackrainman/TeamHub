import { z } from 'zod';
import type { AiSettingsRecord } from './ai-settings-repository.js';

type Fetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
const ExtractedInvoiceSchema = z.object({
  invoiceNo: z.string().default(''),
  invoiceType: z.enum(['vatOrdinary', 'vatSpecial', 'railway', 'other', 'unknown']).default('unknown'),
  invoiceDate: z.string().nullable().default(null),
  seller: z.string().nullable().default(null),
  purchaserName: z.string().nullable().default(null),
  purchaserTaxNo: z.string().nullable().default(null),
  recognitionSource: z.literal('ocr').default('ocr'),
  totalAmountFen: z.number().int().nonnegative().nullable().default(null),
  items: z.array(z.object({
    name: z.string(), unit: z.string().nullable().default(null), quantity: z.number().positive().default(1),
    unitPriceFen: z.number().int().nullable().default(null), amountFen: z.number().int(),
  })).default([]),
});
export type AiExtractedInvoice = z.infer<typeof ExtractedInvoiceSchema>;

export class AiClient {
  constructor(private readonly fetcher: Fetcher = fetch) {}
  async listModels(settings: AiSettingsRecord): Promise<string[]> {
    const body = await this.request(settings, '/v1/models', { method: 'GET' }) as { data?: { id?: string }[] };
    if (!Array.isArray(body.data)) throw new Error('AI_CONNECTION_FAILED');
    return body.data.map((item) => item.id).filter((id): id is string => typeof id === 'string' && id.length > 0);
  }
  async extractInvoice(settings: AiSettingsRecord, text: string): Promise<AiExtractedInvoice> {
    if (!settings.apiKey || !settings.model) throw new Error('AI_NOT_CONFIGURED');
    const body = await this.request(settings, '/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        model: settings.model, response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'Extract invoice fields as JSON: invoiceNo, invoiceDate, seller, totalAmountFen, items. Use integer fen and null for unknown values.' },
          { role: 'user', content: text.slice(0, 24_000) },
        ],
      }),
    }) as { choices?: { message?: { content?: string } }[] };
    const content = body.choices?.[0]?.message?.content;
    if (!content) throw new Error('AI_INVALID_RESPONSE');
    let parsed: unknown;
    try { parsed = JSON.parse(content); } catch { throw new Error('AI_INVALID_RESPONSE'); }
    const result = ExtractedInvoiceSchema.safeParse(parsed);
    if (!result.success) throw new Error('AI_INVALID_RESPONSE');
    return result.data;
  }
  private async request(settings: AiSettingsRecord, path: string, init: RequestInit): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetcher(`${settings.baseUrl.replace(/\/$/, '')}${path}`, {
        ...init,
        headers: {
          'content-type': 'application/json',
          ...(settings.apiKey ? { authorization: `Bearer ${settings.apiKey}` } : {}),
          ...init.headers,
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch { throw new Error('AI_CONNECTION_FAILED'); }
    const body = await response.json().catch(() => null);
    if (!response.ok || !body) throw new Error('AI_CONNECTION_FAILED');
    return body;
  }
}
