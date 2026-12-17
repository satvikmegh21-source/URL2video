import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Play } from 'lucide-react';
import type { VideoPlan } from '@shared/types';
import { LandingPage } from './components/LandingPage';
import { Step1Verify } from './components/Step1Verify';
import { Step2DiscoverPlan } from './components/Step2DiscoverPlan';
import { Step3To5Studio } from './components/Step3To5Studio';
import { createSession } from './lib/api';

type AppView = 'landing' | 'workspace';
type WorkspaceStep = 1 | 2 | 3;

export function App() {
  const [view, setView] = useState<AppView>('landing');
  const [step, setStep] = useState<WorkspaceStep>(1);
  const [presetUrl, setPresetUrl] = useState<string | undefined>(undefined);
  const [sessionId, setSessionId] = useState<string>('');
  const [verifiedOrigin, setVerifiedOrigin] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'verified' | 'public_preview'>('verified');
  const [activePlan, setActivePlan] = useState<VideoPlan | null>(null);

  useEffect(() => {
    let active = true;
    createSession()
      .then((id) => {
        if (active) setSessionId(id);
      })
      .catch(() => {
        if (active) {
          setSessionId(`sess_local_${Math.random().toString(36).slice(2, 12)}`);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  function handleStartFlow(url?: string) {
    setPresetUrl(url);
    setStep(1);
    setVerifiedOrigin(null);
    setActivePlan(null);
    setView('workspace');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  if (view === 'landing') {
    return <LandingPage onStartFlow={handleStartFlow} />;
  }

  return (
    <div className="min-h-svh overflow-x-clip bg-[#F4F6F3] text-[#1C241E]">
      {/* Calm Workspace Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#DCE2DA] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 md:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setView('landing')}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-[#F4F6F3] hover:bg-[#E9EEE7] px-3.5 py-1.5 text-xs font-semibold text-[#1C241E] transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Overview</span>
            </button>

            <div className="flex items-center gap-2 font-bold text-base tracking-tight text-[#1C241E]">
              <span
                aria-hidden="true"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1C241E] text-[#82CC5C]"
              >
                <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
              </span>
              <span>URL2video</span>
            </div>
          </div>

          {/* Stepper Tabs */}
          <nav aria-label="Workflow steps" className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                step === 1
                  ? 'bg-[#1C241E] text-white'
                  : verifiedOrigin
                    ? 'bg-[#82CC5C]/30 text-[#1C241E]'
                    : 'bg-[#F4F6F3] text-[#4A564D]'
              }`}
            >
              {verifiedOrigin && step !== 1 && (
                <CheckCircle2 className="h-3.5 w-3.5 text-[#5EA63B]" aria-hidden="true" />
              )}
              <span>1. Enter URL</span>
            </button>

            <span aria-hidden="true" className="text-[#4A564D]">
              /
            </span>

            <button
              type="button"
              disabled={!verifiedOrigin}
              onClick={() => {
                if (verifiedOrigin) setStep(2);
              }}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold ${
                step === 2
                  ? 'bg-[#1C241E] text-white cursor-pointer'
                  : activePlan
                    ? 'bg-[#82CC5C]/30 text-[#1C241E] cursor-pointer'
                    : verifiedOrigin
                      ? 'bg-[#F4F6F3] text-[#1C241E] hover:bg-[#E9EEE7] cursor-pointer'
                      : 'bg-[#F4F6F3] text-[#4A564D]/60 cursor-not-allowed'
              }`}
            >
              {activePlan && step > 2 && (
                <CheckCircle2 className="h-3.5 w-3.5 text-[#5EA63B]" aria-hidden="true" />
              )}
              <span>2. Pick Pages</span>
            </button>

            <span aria-hidden="true" className="text-[#4A564D]">
              /
            </span>

            <button
              type="button"
              disabled={!activePlan}
              onClick={() => {
                if (activePlan) setStep(3);
              }}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold ${
                step === 3
                  ? 'bg-[#1C241E] text-white cursor-pointer'
                  : activePlan
                    ? 'bg-[#F4F6F3] text-[#1C241E] hover:bg-[#E9EEE7] cursor-pointer'
                    : 'bg-[#F4F6F3] text-[#4A564D]/60 cursor-not-allowed'
              }`}
            >
              <span>3–5. Script &amp; Export</span>
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 md:px-8 md:py-10">
        {!sessionId ? (
          <div className="rounded-[24px] bg-white p-8 border border-[#DCE2DA] text-sm text-[#4A564D]">
            Initializing secure session…
          </div>
        ) : step === 1 ? (
          <Step1Verify
            sessionId={sessionId}
            initialUrl={presetUrl}
            onVerified={({ origin, mode }) => {
              setVerifiedOrigin(origin);
              setAuthMode(mode);
              setActivePlan(null);
              setStep(2);
            }}
          />
        ) : step === 2 && verifiedOrigin ? (
          <Step2DiscoverPlan
            sessionId={sessionId}
            origin={verifiedOrigin}
            authMode={authMode}
            onBackToStep1={() => setStep(1)}
            onProceedToStep3={(plan) => {
              setActivePlan(plan);
              setStep(3);
              window.scrollTo({ top: 0, behavior: 'auto' });
            }}
          />
        ) : (
          verifiedOrigin &&
          activePlan && (
            <Step3To5Studio
              sessionId={sessionId}
              origin={verifiedOrigin}
              plan={activePlan}
              onBackToStep2={() => setStep(2)}
            />
          )
        )}
      </main>
    </div>
  );
}

export default App;
