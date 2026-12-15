import { validatePublicHttpsUrl, type DnsLookupAdapter } from '../url-guard/index.ts';

export interface SafeHttpResponse {
  status: number;
  finalUrl: string;
  headers: Record<string, string>;
  body: string;
}

export interface SafeHttpFetcher {
  getText(
    url: string,
    options?: {
      timeoutMs?: number;
      maxBytes?: number;
      maxRedirects?: number;
      accept?: string;
    }
  ): Promise<SafeHttpResponse>;
}

const DEFAULT_TIMEOUT_MS = 4000;
const DEFAULT_MAX_BYTES = 1_500_000;
const DEFAULT_MAX_REDIRECTS = 3;

export function createSafeHttpFetcher(deps?: { dnsAdapter?: DnsLookupAdapter }): SafeHttpFetcher {
  return {
    async getText(url, options) {
      const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const maxBytes = options?.maxBytes ?? DEFAULT_MAX_BYTES;
      const maxRedirects = options?.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
      const deadline = Date.now() + timeoutMs;

      let currentUrl = url;
      for (let hop = 0; hop <= maxRedirects; hop++) {
        const validation = await validatePublicHttpsUrl(currentUrl, {
          dnsAdapter: deps?.dnsAdapter,
        });
        if (!validation.ok || !validation.normalizedUrl) {
          throw new SafeFetchError(
            validation.errorCode ?? 'URL_BLOCKED',
            validation.errorMessage ?? 'Blocked URL'
          );
        }

        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) {
          throw new SafeFetchError('TIMEOUT', 'Outbound request timed out');
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), remainingMs);

        let response: Response;
        try {
          response = await fetch(validation.normalizedUrl, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: {
              'User-Agent': 'URL2video-Bot/1.0 (+https://url2video.dev/bot)',
              Accept: options?.accept ?? 'text/html,text/plain,application/xml;q=0.9,*/*;q=0.8',
            },
          });
        } catch (err) {
          clearTimeout(timer);
          const errObj = err as Error & { cause?: { code?: string; message?: string } };
          if (errObj?.name === 'AbortError') {
            throw new SafeFetchError('TIMEOUT', `Request timed out after ${timeoutMs}ms`);
          }
          const causeCode = errObj?.cause?.code ?? '';
          if (/CERT|SSL|TLS/i.test(causeCode) || /certificate/i.test(errObj?.cause?.message ?? '')) {
            throw new SafeFetchError('SSL_ERROR', 'Target site has an invalid or untrusted TLS certificate.');
          }
          if (causeCode === 'ECONNREFUSED') {
            throw new SafeFetchError('CONNECTION_REFUSED', 'Target host refused the HTTPS connection.');
          }
          throw new SafeFetchError('NETWORK_ERROR', 'Failed to reach target host over HTTPS.');
        }

        // Handle redirects safely by validating Location target through url-guard
        if (response.status >= 300 && response.status < 400) {
          clearTimeout(timer);
          const location = response.headers.get('location');
          if (!location) {
            throw new SafeFetchError('REDIRECT_BLOCKED', 'Redirect missing Location header');
          }
          const resolvedRedirect = new URL(location, validation.normalizedUrl).toString();
          const redirectCheck = await validatePublicHttpsUrl(resolvedRedirect, {
            dnsAdapter: deps?.dnsAdapter,
          });
          if (!redirectCheck.ok) {
            throw new SafeFetchError(
              'REDIRECT_BLOCKED',
              redirectCheck.errorMessage ?? 'Redirect target blocked by URL guard'
            );
          }
          currentUrl = redirectCheck.normalizedUrl!;
          continue;
        }

        try {
          const body = await readBodyWithLimit(response, maxBytes);
          const headers: Record<string, string> = {};
          response.headers.forEach((value, key) => {
            headers[key.toLowerCase()] = value;
          });
          return {
            status: response.status,
            finalUrl: validation.normalizedUrl,
            headers,
            body,
          };
        } finally {
          clearTimeout(timer);
        }
      }

      throw new SafeFetchError('REDIRECT_BLOCKED', 'Too many redirects');
    },
  };
}

async function readBodyWithLimit(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    return '';
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          const slice = value.subarray(0, value.byteLength - (total - maxBytes));
          chunks.push(slice);
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

export class SafeFetchError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'SafeFetchError';
  }
}
