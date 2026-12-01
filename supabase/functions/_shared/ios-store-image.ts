import { encodeBase64 } from 'jsr:@std/encoding@1.0.11/base64';

export const iosStoreImageModerationVersion = 'ios-store-image-v1';

/** Use a separate image classifier on the exact bytes to be published. */
export async function checkIosStoreImage(bytes: Uint8Array, contentType: string): Promise<'approved' | 'blocked' | 'unavailable'> {
  const apiKey = Deno.env.get('OPENAI_API_KEY')?.trim();
  if (!apiKey || bytes.byteLength > 10 * 1024 * 1024) return 'unavailable';
  try {
    const response = await fetch('https://api.openai.com/v1/moderations', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'omni-moderation-latest',
        input: [{ type: 'image_url', image_url: { url: `data:${contentType};base64,${encodeBase64(bytes)}` } }],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return 'unavailable';
    const result = (await response.json()).results?.[0];
    if (typeof result?.flagged !== 'boolean') return 'unavailable';
    if (result.flagged || Object.values(result.categories ?? {}).some(value => value === true)) return 'blocked';
    for (const category of ['sexual', 'violence', 'violence/graphic', 'self-harm']) {
      const score = result.category_scores?.[category];
      if (typeof score !== 'number' || !Number.isFinite(score) || score < 0) return 'unavailable';
      if (score >= 0.1) return 'blocked';
    }
    return 'approved';
  } catch {
    return 'unavailable';
  }
}
