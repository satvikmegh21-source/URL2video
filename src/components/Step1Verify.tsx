import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Globe,
  Loader2,
  Play,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { authorizePublicPreview } from '../lib/api';

interface Step1VerifyProps {
  sessionId: string;
  initialUrl?: string;
  onVerified: (params: {
    origin: string;
    mode: 'verified' | 'public_preview';
  }) => void;
}

export function Step1Verify({ sessionId, initialUrl, onVerified }: Step1VerifyProps) {
  const [urlInput, setUrlInput] = useState(initialUrl ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<{
    title: string;
    message: string;
    upgradedHttpsUrl?: string;
  } | null>(null);

  useEffect(() => {
    if (initialUrl) {
      setUrlInput(initialUrl);
    }
  }, [initialUrl]);

  function normalizeClientInput(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !trimmed.startsWith('//')) {
      return `https://${trimmed}`;
    }
    return trimmed;
  }

  async function handleContinue(targetUrl?: string) {
    const normalized = normalizeClientInput(targetUrl ?? urlInput);
    if (!normalized) {
      setFormError({
        title: 'URL Required',
        message: 'Enter a public https:// URL first.',
      });
      return;
    }

    if (normalized !== urlInput) {
      setUrlInput(normalized);
    }

    setSubmitting(true);
    setFormError(null);

    try {
      const res = await authorizePublicPreview({
        sessionId,
        url: normalized,
      });

      if (!res.ok) {
        if (res.errorCode === 'BACKEND_UNAVAILABLE') {
          setFormError({
            title: 'Backend API Unavailable on Static Host',
            message: res.errorMessage,
          });
          return;
        }
        const upgradedHttpsUrl =
          res.errorCode === 'UNSUPPORTED_PROTOCOL' && normalized.toLowerCase().startsWith('http://')
            ? `https://${normalized.slice(7)}`
            : undefined;
        setFormError({
          title: 'URL Blocked or Invalid',
          message: `${res.errorMessage} (${res.errorCode})`,
          upgradedHttpsUrl,
        });
        return;
      }

      onVerified({
        origin: res.result.origin,
        mode: res.result.mode,
      });
    } catch {
      setFormError({
        title: 'Server Unreachable',
        message:
          'Could not reach the backend server on this origin. Start it with "npm start" or "npm run dev" and try again.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className="rounded-[28px] bg-white p-6 md:p-8 border border-[#DCE2DA]"
      style={{ boxShadow: 'var(--shadow-card)' }}
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#82CC5C]/25 px-3 py-1 text-xs font-semibold text-[#1C241E]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#5EA63B]" aria-hidden="true" />
            Step 1: Paste Public URL
          </span>
          <h2 className="mt-2.5 text-2xl md:text-3xl font-semibold tracking-tight text-[#1C241E]">
            Which website are we turning into a demo video?
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const demo = 'https://demo.url2video.dev/';
              setUrlInput(demo);
              void handleContinue(demo);
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#82CC5C]/25 hover:bg-[#82CC5C]/40 px-3.5 py-1.5 text-xs font-semibold text-[#1C241E] transition-colors cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            Load Demo Sandbox
          </button>

          <button
            type="button"
            onClick={() => {
              const blocked = 'https://localhost/app';
              setUrlInput(blocked);
              void handleContinue(blocked);
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#F4F6F3] hover:bg-[#E9EEE7] px-3.5 py-1.5 text-xs font-semibold text-[#4A564D] transition-colors cursor-pointer"
          >
            <ShieldAlert className="h-3.5 w-3.5 text-[#E04F44]" aria-hidden="true" />
            Test Localhost Guard
          </button>
        </div>
      </div>

      <form
        className="mt-5"
        onSubmit={(e) => {
          e.preventDefault();
          void handleContinue();
        }}
      >
        <label htmlFor="target-url-input" className="block text-sm font-semibold text-[#1C241E]">
          Public HTTPS URL
        </label>
        <div className="mt-2 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Globe
              className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-[#4A564D]"
              aria-hidden="true"
            />
            <input
              id="target-url-input"
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="https://yourapp.com"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              aria-describedby="url-guard-hint"
              className="w-full rounded-full border-2 border-[#DCE2DA] bg-[#F4F6F3] pl-11 pr-4 py-3.5 text-base font-medium text-[#1C241E] placeholder:text-[#4A564D]/75 focus:border-[#1C241E] focus:bg-white focus-visible:ring-2 focus-visible:ring-[#1C241E]/25"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="overshoot-transition inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#1C241E] px-7 py-3.5 text-sm md:text-base font-semibold text-white hover:-translate-y-0.5 disabled:opacity-60 cursor-pointer shrink-0"
            style={{ boxShadow: 'var(--shadow-cta)' }}
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Checking Site…</span>
              </>
            ) : (
              <span>Scan Site &amp; Make Video</span>
            )}
          </button>
        </div>

        <p id="url-guard-hint" className="mt-2.5 text-xs font-medium text-[#4A564D]">
          Paste any public <code className="font-mono text-[#1C241E]">https://</code> link to scan safe public routes, customize your format and captions, and export a 60fps MP4. Private networks (<code className="font-mono">localhost</code>, <code className="font-mono">10.x</code>, <code className="font-mono">172.16–31.x</code>, <code className="font-mono">192.168.x</code>) and billing routes stay blocked.
        </p>
      </form>

      {formError && (
        <div
          role="alert"
          className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#E04F44]/40 bg-[#FDECEB] p-4 text-sm text-[#8F2119]"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-[#C9362B]" aria-hidden="true" />
            <div>
              <p className="font-semibold">{formError.title}</p>
              <p className="mt-0.5">{formError.message}</p>
            </div>
          </div>
          {formError.upgradedHttpsUrl && (
            <button
              type="button"
              onClick={() => {
                setUrlInput(formError.upgradedHttpsUrl!);
                void handleContinue(formError.upgradedHttpsUrl);
              }}
              className="shrink-0 whitespace-nowrap rounded-full bg-white border border-[#E04F44]/30 px-4 py-2 text-xs font-semibold text-[#1C241E] hover:bg-[#F4F6F3] cursor-pointer"
            >
              Switch to https://
            </button>
          )}
        </div>
      )}
    </section>
  );
}
