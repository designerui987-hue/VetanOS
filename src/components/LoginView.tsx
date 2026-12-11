import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, Info, ShieldCheck } from 'lucide-react';
import { HALDEN_ASSETS, PERSONAS } from '../data/vetanosSeed';
import { currentFiscalYearLabelIst, currentMonthLabelIst } from '../utils/istDate';

interface LoginViewProps {
  onBackToLanding: () => void;
  onSignIn: (personaId: string) => void;
}

export function LoginView({ onBackToLanding, onSignIn }: LoginViewProps) {
  const [email, setEmail] = useState('superadmin@vetanos.in');
  const [password, setPassword] = useState('VetanOS@2026');
  const [error, setError] = useState('');
  const activePayrollMonth = currentMonthLabelIst();
  const activeFiscalYear = currentFiscalYearLabelIst();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const match = PERSONAS.find((p) => p.email.toLowerCase() === email.trim().toLowerCase());
    if (!match) {
      setError('Use any seeded demo email below or click a quick-access role card.');
      return;
    }
    if (password.length < 4) {
      setError('Please enter the demo access code (VetanOS@2026).');
      return;
    }
    setError('');
    onSignIn(match.id);
  };

  return (
    <div className="min-h-screen bg-[#bdbdbd] p-[6px] flex flex-col">
      <div className="max-w-[1480px] w-full mx-auto bg-white flex-1 flex flex-col">
        {/* Top bar */}
        <header className="h-[60px] px-5 md:px-8 border-b border-[#e6e7ea] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <svg className="w-[18px] h-[18px]" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M3 17C3 9.268 9.268 3 17 3" stroke="#14161c" strokeWidth="2.6" strokeLinecap="square" />
              <path d="M8.5 17C8.5 12.305 12.305 8.5 17 8.5" stroke="#14161c" strokeWidth="2.1" strokeLinecap="square" />
            </svg>
            <span className="text-[20px] font-medium tracking-[-0.03em] text-[#14161c]">VetanOS</span>
            <span className="hidden sm:inline text-[13px] text-[#7b7f8a]">· Enterprise HRMS</span>
          </div>

          <button
            type="button"
            onClick={onBackToLanding}
            className="inline-flex items-center gap-2 text-[14px] font-medium text-[#7b7f8a] hover:text-[#14161c] cursor-pointer whitespace-nowrap transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to landing</span>
          </button>
        </header>

        {/* Two-column editorial layout */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12">
          {/* Left column: Visual & Context */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-[#e6e7ea] flex flex-col justify-between p-7 md:p-10 bg-[#fafbfc]">
            <div>
              <p className="text-[12.5px] font-medium text-[#2b8bf2] mb-3">
                India-First People &amp; Statutory Payroll
              </p>
              <h1
                className="font-serif-editorial text-[#14161c] m-0 mb-4"
                style={{
                  fontSize: 'clamp(34px, 3.2vw, 48px)',
                  lineHeight: 0.98,
                  letterSpacing: '-0.04em',
                }}
              >
                Sign in to your
                <br />
                VetanOS workspace
              </h1>
              <p className="text-[15px] text-[#7b7f8a] max-w-[36ch] mb-8">
                Explore multi-tenant isolation across Meridian Cloud Systems (Bengaluru &amp; Hyderabad) and Apex FinTech Solutions (Mumbai) with live INR payroll calculations.
              </p>

              {/* Editorial preview strip */}
              <div className="border border-[#e6e7ea] bg-white overflow-hidden">
                <div className="relative h-[168px] overflow-hidden bg-[#2f7bd8]">
                  <img
                    src={HALDEN_ASSETS.statues}
                    alt="VetanOS architectural visual"
                    crossOrigin="anonymous"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#14161c]/70 via-[#14161c]/15 to-transparent" />
                  <div className="absolute bottom-3.5 left-4 right-4 flex items-end justify-between text-white">
                    <div>
                      <div className="text-[11px] uppercase tracking-[0.12em] text-white/80">
                        Active Payroll Cycle
                      </div>
                      <div className="font-serif-editorial text-[24px] leading-tight">
                        {activePayrollMonth}
                      </div>
                    </div>
                    <div className="text-right tabular-nums text-[12.5px] text-white/90">
                      <div>EPF · ESIC · State PT</div>
                      <div>New &amp; Old TDS</div>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 divide-x divide-[#e6e7ea] text-left">
                  <div className="p-3.5">
                    <div className="text-[11.5px] text-[#7b7f8a]">Tenants</div>
                    <div className="text-[16px] font-medium text-[#14161c] tabular-nums">2 Isolated</div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-[11.5px] text-[#7b7f8a]">Legal Entities</div>
                    <div className="text-[16px] font-medium text-[#14161c] tabular-nums">KA · TG · MH</div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-[11.5px] text-[#7b7f8a]">Demo Roles</div>
                    <div className="text-[16px] font-medium text-[#14161c] tabular-nums">7 Personas</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-8 space-y-3">
              <div className="border border-[#e6e7ea] bg-white p-3.5 text-[12.5px] text-[#7b7f8a] leading-relaxed flex items-start gap-2.5">
                <Info className="w-4 h-4 text-[#2b8bf2] shrink-0 mt-0.5" />
                <div>
                  <strong className="text-[#14161c] font-medium">Interactive Local Demo:</strong>{' '}
                  Persona sign-in and workspace data run locally in your browser via{' '}
                  <code className="text-[11.5px] text-[#14161c]">localStorage</code>. This preview
                  demonstrates role workflows and is not production authentication or server-side
                  security.
                </div>
              </div>
              <div className="pt-4 border-t border-[#e6e7ea] flex items-center justify-between text-[13px] text-[#7b7f8a]">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#2b8bf2]" />
                  <span>
                    Demo Access Code:{' '}
                    <strong className="text-[#14161c] font-medium">VetanOS@2026</strong>{' '}
                    <span className="text-[#7b7f8a]">(Local Preview)</span>
                  </span>
                </span>
                <span>{activeFiscalYear}</span>
              </div>
            </div>
          </div>

          {/* Right column: Credentials + 1-Click Role Switcher */}
          <div className="lg:col-span-7 p-7 md:p-10 flex flex-col justify-between">
            <div>
              <div className="mb-8">
                <h2 className="text-[18px] font-medium text-[#14161c] mb-1">
                  Quick one-click role sign-in
                </h2>
                <p className="text-[14px] text-[#7b7f8a] mb-4">
                  Select any seeded persona to inspect role permissions, approvals, and tenant isolation immediately.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 border-t border-l border-[#e6e7ea]">
                  {PERSONAS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onSignIn(p.id)}
                      className="group p-4 border-r border-b border-[#e6e7ea] text-left bg-white hover:bg-[#f5f8fd] transition-colors cursor-pointer flex flex-col justify-between gap-2"
                    >
                      <div className="flex items-start justify-between gap-2 w-full">
                        <div>
                          <div className="text-[14.5px] font-medium text-[#14161c] group-hover:text-[#2b8bf2] transition-colors">
                            {p.roleLabel}
                          </div>
                          <div className="text-[12.5px] text-[#7b7f8a]">{p.name} · {p.email}</div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-[#7b7f8a] group-hover:text-[#2b8bf2] group-hover:translate-x-0.5 transition-all shrink-0 mt-0.5" />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[12px] text-[#7b7f8a] pt-1">
                        <span className="truncate">{p.summary}</span>
                      </div>
                      <div className="text-[11.5px] text-[#7b7f8a] inline-flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-[#2b8bf2]" />
                        <span>{p.tenantName}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Manual Demo Persona Sign-In */}
              <div className="pt-6 border-t border-[#e6e7ea]">
                <h2 className="text-[16px] font-medium text-[#14161c] mb-1">
                  Or enter a demo persona email
                </h2>
                <p className="text-[13px] text-[#7b7f8a] mb-4">
                  Switches the local browser session to the matching seeded VetanOS demo account.
                </p>
                <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end" noValidate>
                  <div className="sm:col-span-5">
                    <label htmlFor="login-email" className="block text-[12.5px] font-medium text-[#14161c] mb-1">
                      Demo work email
                    </label>
                    <input
                      id="login-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full h-[44px] px-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label htmlFor="login-pass" className="block text-[12.5px] font-medium text-[#14161c] mb-1">
                      Demo access code
                    </label>
                    <input
                      id="login-pass"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full h-[44px] px-3 border border-[#e6e7ea] text-[14px] focus:border-[#2b8bf2] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <button
                      type="submit"
                      className="w-full h-[44px] bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14.5px] font-medium cursor-pointer transition-colors whitespace-nowrap"
                    >
                      Enter Demo
                    </button>
                  </div>
                </form>
                {error && <p className="mt-2.5 text-[13px] text-[#dc2626]">{error}</p>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
