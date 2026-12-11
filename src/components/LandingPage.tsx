import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { HALDEN_ASSETS } from '../data/vetanosSeed';
import { WorkspaceModule } from '../state/useHrmsStore';
import { TearSkyCanvas } from './TearSkyCanvas';
import { ModalDialog, PopoverMenu } from './ui';

interface LandingPageProps {
  onOpenLogin: () => void;
  onOpenWorkspace: (module?: WorkspaceModule) => void;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface FeatureTab {
  key: WorkspaceModule;
  label: string;
  heading: string;
  paragraph: string;
  items: Array<{ title: string; desc: string }>;
  tag: string;
  bars: number[];
  highlight: string;
  guide: number;
}

const FEATURE_TABS: FeatureTab[] = [
  {
    key: 'people',
    label: 'People',
    heading: 'Every employee record in one place',
    paragraph:
      'Manage multi-entity Indian organizations, reporting lines, PAN and UAN metadata, and lifecycle changes with architectural clarity.',
    items: [
      { title: 'Directory & Profiles', desc: 'Entity-scoped records & CTC history' },
      { title: 'Live Org Chart', desc: 'Reporting lines across departments' },
      { title: 'Multi-Entity Ready', desc: 'Karnataka, Telangana & Maharashtra' },
      { title: 'Role Permissions', desc: 'Strict tenant & RBAC isolation' },
    ],
    tag: 'Headcount',
    bars: [28, 56, 74, 100, 78, 62, 66],
    highlight: 'Wed',
    guide: 60,
  },
  {
    key: 'attendance',
    label: 'Attendance',
    heading: 'Real-time shifts without spreadsheets',
    paragraph:
      'Live IST clock-ins, hybrid shift rosters, and instant regularization workflows keep every team synced before payroll cut-off.',
    items: [
      { title: 'Live Clock-In / Out', desc: 'Timestamped IST work-hour tracking' },
      { title: 'Shift Rosters', desc: 'General, Hybrid Flex & Product Core' },
      { title: 'Regularization', desc: 'One-click manager correction queue' },
      { title: 'Payroll Sync', desc: 'Automatic LOP feed to monthly run' },
    ],
    tag: 'Present %',
    bars: [82, 91, 88, 94, 96, 48, 36],
    highlight: 'Fri',
    guide: 72,
  },
  {
    key: 'leave',
    label: 'Leave',
    heading: 'Balances and approvals always clear',
    paragraph:
      'Privilege, Casual, Sick, and Comp-Off balances recalculate automatically alongside state-specific Indian public holiday calendars.',
    items: [
      { title: 'Leave Ledger', desc: 'PL, CL, SL & Comp-Off balances' },
      { title: 'Instant Approvals', desc: 'Manager & HR queue with audit trail' },
      { title: 'State Holidays', desc: 'Karnataka, Telangana & National' },
      { title: 'Overlap Visibility', desc: 'Department coverage at a glance' },
    ],
    tag: 'Leave Days',
    bars: [30, 44, 58, 88, 72, 42, 34],
    highlight: 'Thu',
    guide: 50,
  },
  {
    key: 'payroll',
    label: 'Payroll',
    heading: 'India-first statutory payroll, verified',
    paragraph:
      'Guided four-stage maker-checker cycles compute EPF, ESIC, state Professional Tax, and New or Old Regime TDS before bank export.',
    items: [
      { title: '4-Stage Pipeline', desc: 'Calculate, Review, Lock & Export' },
      { title: 'Statutory Compliance', desc: 'EPF 12%, ESIC & State PT slabs' },
      { title: 'New & Old TDS', desc: 'Instant regime switch & projection' },
      { title: 'Bank Advice CSV', desc: 'Itemized payslips & export file' },
    ],
    tag: 'Disbursed',
    bars: [52, 92, 66, 60, 78, 44, 50],
    highlight: 'Tue',
    guide: 40,
  },
];

function VetanGlyph({ className = 'w-[18px] h-[18px]' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M3 17C3 9.268 9.268 3 17 3" stroke="#14161c" strokeWidth="2.6" strokeLinecap="square" />
      <path d="M8.5 17C8.5 12.305 12.305 8.5 17 8.5" stroke="#14161c" strokeWidth="2.1" strokeLinecap="square" />
    </svg>
  );
}

function FeatureSvgIcon({ index }: { index: number }) {
  const paths = [
    <g key="0">
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.55" />
      <path d="M10 6.5V10L12.5 11.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" />
    </g>,
    <g key="1">
      <path
        d="M3.5 14.5L7.5 10.2L10.8 12.6L16.5 6"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M13 6H16.5V9.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
    </g>,
    <g key="2">
      <rect x="3.2" y="3.2" width="5.6" height="5.6" stroke="currentColor" strokeWidth="1.5" />
      <rect x="11.2" y="3.2" width="5.6" height="5.6" stroke="currentColor" strokeWidth="1.5" />
      <rect x="3.2" y="11.2" width="5.6" height="5.6" stroke="currentColor" strokeWidth="1.5" />
      <rect x="11.2" y="11.2" width="5.6" height="5.6" stroke="currentColor" strokeWidth="1.5" />
    </g>,
    <g key="3">
      <path d="M3.5 8.5H15.5M12.5 5.5L15.5 8.5L12.5 11.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M16.5 13.5H4.5M7.5 10.5L4.5 13.5L7.5 16.5" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
    </g>,
  ];
  return (
    <svg className="w-5 h-5 shrink-0 mt-0.5 text-[#2b8bf2]" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      {paths[index % 4]}
    </svg>
  );
}

function LogoCells() {
  return (
    <>
      <div className="w-[170px] md:w-[224.5px] h-[67px] shrink-0 border-r border-[#e6e7ea] flex items-center justify-center gap-2 text-[#7b7f8a] hover:text-[#14161c] hover:bg-[#f6f7f9] transition-colors">
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <circle cx="9" cy="9" r="6.5" stroke="currentColor" strokeWidth="1.35" />
          <circle cx="9" cy="9" r="2.1" fill="currentColor" />
        </svg>
        <span className="text-[18px] font-normal tracking-[-0.02em]">Meridian</span>
      </div>
      <div className="w-[170px] md:w-[224.5px] h-[67px] shrink-0 border-r border-[#e6e7ea] flex items-center justify-center gap-2 text-[#7b7f8a] hover:text-[#14161c] hover:bg-[#f6f7f9] transition-colors">
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <circle cx="9" cy="9" r="7" stroke="currentColor" strokeWidth="1.5" />
          <path d="M12.2 5.8L10.1 10.1L5.8 12.2L7.9 7.9L12.2 5.8Z" fill="currentColor" />
        </svg>
        <span className="text-[17px] font-semibold tracking-[-0.025em]">ApexFin</span>
      </div>
      <div className="w-[170px] md:w-[224.5px] h-[67px] shrink-0 border-r border-[#e6e7ea] flex items-center justify-center gap-2 text-[#7b7f8a] hover:text-[#14161c] hover:bg-[#f6f7f9] transition-colors">
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <circle cx="9" cy="9" r="6.8" stroke="currentColor" strokeWidth="1.4" />
          <path d="M5.2 11.4L12.8 6.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <span className="text-[17px] font-medium tracking-[-0.015em]">Bascule</span>
      </div>
      <div className="w-[170px] md:w-[224.5px] h-[67px] shrink-0 border-r border-[#e6e7ea] flex items-center justify-center text-[#7b7f8a] hover:text-[#14161c] hover:bg-[#f6f7f9] transition-colors">
        <span className="font-serif-editorial text-[22px] tracking-[-0.03em]">tessera</span>
      </div>
      <div className="w-[170px] md:w-[224.5px] h-[67px] shrink-0 border-r border-[#e6e7ea] flex items-center justify-center text-[#7b7f8a] hover:text-[#14161c] hover:bg-[#f6f7f9] transition-colors">
        <span className="text-[14px] font-semibold tracking-[0.08em]">MONOROW</span>
      </div>
      <div className="w-[170px] md:w-[224.5px] h-[67px] shrink-0 border-r border-[#e6e7ea] flex items-center justify-center gap-2 text-[#7b7f8a] hover:text-[#14161c] hover:bg-[#f6f7f9] transition-colors">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="1" y="1" width="14" height="14" stroke="currentColor" strokeWidth="1.3" />
          <path d="M4.2 3.8V12.2M6.8 3.8V12.2M9.8 3.8V12.2M12 3.8V12.2" stroke="currentColor" strokeWidth="1.2" />
        </svg>
        <span className="text-[11.5px] font-semibold tracking-[0.2em]">INTERLOCK</span>
      </div>
      <div className="w-[170px] md:w-[224.5px] h-[67px] shrink-0 border-r border-[#e6e7ea] flex items-center justify-center gap-2 text-[#7b7f8a] hover:text-[#14161c] hover:bg-[#f6f7f9] transition-colors">
        <svg width="19" height="14" viewBox="0 0 20 14" fill="none" aria-hidden="true">
          <rect x="1.2" y="3.2" width="9.8" height="7.6" rx="3.8" stroke="currentColor" strokeWidth="1.45" />
          <rect x="9" y="3.2" width="9.8" height="7.6" rx="3.8" stroke="currentColor" strokeWidth="1.45" />
        </svg>
        <span className="text-[18px] font-medium tracking-[-0.03em]">clove</span>
      </div>
    </>
  );
}

export function LandingPage({ onOpenLogin, onOpenWorkspace }: LandingPageProps) {
  const [hintHidden, setHintHidden] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const [displayedTab, setDisplayedTab] = useState(0);
  const [isSwapping, setIsSwapping] = useState(false);
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [autoPaused, setAutoPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [modalMode, setModalMode] = useState<'sales' | 'privacy' | 'terms' | null>(null);
  const [salesSent, setSalesSent] = useState(false);
  const [salesName, setSalesName] = useState('');
  const [salesEmail, setSalesEmail] = useState('');
  const [salesError, setSalesError] = useState('');

  const [introVisible, setIntroVisible] = useState(false);
  const [featuresVisible, setFeaturesVisible] = useState(false);
  const [nightVisible, setNightVisible] = useState(false);

  const introRef = useRef<HTMLElement | null>(null);
  const featuresRef = useRef<HTMLElement | null>(null);
  const nightRef = useRef<HTMLElement | null>(null);
  const mediaImgRef = useRef<HTMLImageElement | null>(null);
  const glassCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setIntroVisible(true);
      setFeaturesVisible(true);
      setNightVisible(true);
      setAutoEnabled(false);
      return;
    }

    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          if (entry.target === introRef.current) setIntroVisible(true);
          if (entry.target === featuresRef.current) setFeaturesVisible(true);
          if (entry.target === nightRef.current) setNightVisible(true);
        });
      },
      { threshold: 0.14 }
    );

    if (introRef.current) obs.observe(introRef.current);
    if (featuresRef.current) obs.observe(featuresRef.current);
    if (nightRef.current) obs.observe(nightRef.current);

    return () => obs.disconnect();
  }, []);

  // Auto-advance feature tabs every 4.2s while visible and unpaused
  useEffect(() => {
    if (!autoEnabled || !featuresVisible) return;
    let raf = 0;
    let last = performance.now();
    let elapsed = 0;
    const DURATION = 4200;

    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      if (!autoPaused) {
        elapsed += Math.min(dt, 100);
        if (elapsed >= DURATION) {
          elapsed = 0;
          setActiveTab((prev) => (prev + 1) % FEATURE_TABS.length);
        }
        setProgress(Math.min(elapsed / DURATION, 1));
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [autoEnabled, autoPaused, featuresVisible, activeTab]);

  // Smooth blur + drop copy transition on tab change
  useEffect(() => {
    if (activeTab === displayedTab) return;
    setIsSwapping(true);
    const timer = setTimeout(() => {
      setDisplayedTab(activeTab);
      setIsSwapping(false);
    }, 200);
    return () => clearTimeout(timer);
  }, [activeTab, displayedTab]);

  const currentTab = FEATURE_TABS[displayedTab];
  const chartTab = FEATURE_TABS[activeTab];
  const highlightIdx = DAYS.indexOf(chartTab.highlight);

  const handleMediaMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    if (mediaImgRef.current) {
      mediaImgRef.current.style.transform = `translate3d(${(-nx * 10).toFixed(2)}px, ${(-ny * 10).toFixed(2)}px, 0)`;
    }
    if (glassCardRef.current) {
      glassCardRef.current.style.transform = `translate3d(${(nx * 14).toFixed(2)}px, ${(ny * 14).toFixed(2)}px, 0) rotateX(${(-ny * 4.5).toFixed(2)}deg) rotateY(${(nx * 5.5).toFixed(2)}deg)`;
    }
  };

  const handleMediaLeave = () => {
    if (mediaImgRef.current) {
      mediaImgRef.current.style.transform = 'translate3d(0, 0, 0)';
    }
    if (glassCardRef.current) {
      glassCardRef.current.style.transform = 'translate3d(0, 0, 0) rotateX(0deg) rotateY(0deg)';
    }
  };

  const handleSalesSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!salesName.trim()) {
      setSalesError('Please enter your name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(salesEmail.trim())) {
      setSalesError('Please enter a valid work email address.');
      return;
    }
    setSalesError('');
    setSalesSent(true);
  };

  return (
    <main className="max-w-[1480px] mx-auto p-[6px] bg-white min-h-screen">
      {/* ================= HERO ================= */}
      <section
        id="hero"
        aria-label="VetanOS Sky Hero"
        className="relative w-full overflow-hidden select-none bg-[#2f7bd8] bg-cover bg-center"
        style={{
          height: 'clamp(440px, 46.6vw, calc(100svh - 12px))',
          backgroundImage: `url('${HALDEN_ASSETS.skySmall}')`,
        }}
      >
        <TearSkyCanvas mode="hero" onFirstMove={() => setHintHidden(true)} />

        <header className="absolute top-[16px] left-[14px] right-[14px] z-10 flex items-center justify-between pointer-events-none">
          <div className="pointer-events-auto">
            <PopoverMenu
              open={menuOpen}
              onClose={() => setMenuOpen(false)}
              align="left"
              panelClassName="w-[min(344px,56vw)] py-2"
              trigger={
                <div className="w-[min(344px,56vw)] h-[46px] md:h-[52px] bg-white flex items-center justify-between pl-3 md:pl-4 pr-[3px]">
                  <button
                    type="button"
                    onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                    className="inline-flex items-center gap-2.5 text-[#14161c] whitespace-nowrap cursor-pointer"
                  >
                    <VetanGlyph />
                    <span className="text-[19px] md:text-[22px] font-medium tracking-[-0.03em] leading-none">
                      VetanOS
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-label="Toggle navigation menu"
                    aria-expanded={menuOpen}
                    aria-haspopup="menu"
                    onClick={() => setMenuOpen((o) => !o)}
                    className="group w-[40px] h-[40px] md:w-[46px] md:h-[46px] bg-[#2b8bf2] hover:bg-[#1f78dc] flex flex-col items-center justify-center gap-[5px] cursor-pointer transition-colors shrink-0"
                  >
                    <span
                      className={`block w-[18px] h-[1.5px] bg-white transition-transform duration-300 halden-ease ${
                        menuOpen ? 'translate-y-[3.25px] rotate-45' : 'group-hover:-translate-y-[2px]'
                      }`}
                    />
                    <span
                      className={`block w-[18px] h-[1.5px] bg-white transition-transform duration-300 halden-ease ${
                        menuOpen ? '-translate-y-[3.25px] -rotate-45' : 'group-hover:translate-y-[2px]'
                      }`}
                    />
                  </button>
                </div>
              }
            >
              <nav aria-label="Primary navigation">
                {FEATURE_TABS.map((t, idx) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setAutoEnabled(false);
                      setActiveTab(idx);
                      featuresRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="w-full px-4 py-2.5 flex items-center justify-between text-[15px] font-medium text-[#14161c] hover:bg-[#f5f7fa] hover:text-[#2b8bf2] transition-colors cursor-pointer"
                  >
                    <span>{t.label}</span>
                    <span className="text-[12.5px] font-normal text-[#7b7f8a]">{t.tag}</span>
                  </button>
                ))}
                <div className="my-1.5 border-t border-[#e6e7ea]" />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenWorkspace('dashboard');
                  }}
                  className="w-full px-4 py-2.5 flex items-center justify-between text-[15px] font-medium text-[#2b8bf2] hover:bg-[#f5f7fa] transition-colors cursor-pointer"
                >
                  <span>Live HRMS Workspace</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setSalesSent(false);
                    setModalMode('sales');
                  }}
                  className="w-full px-4 py-2.5 flex items-center justify-between text-[15px] font-medium text-[#14161c] hover:bg-[#f5f7fa] transition-colors cursor-pointer"
                >
                  <span>Contact Sales</span>
                  <span className="text-[12.5px] font-normal text-[#7b7f8a]">Enterprise</span>
                </button>
              </nav>
            </PopoverMenu>
          </div>

          <div className="flex items-center gap-7 pointer-events-auto">
            <button
              type="button"
              onClick={onOpenLogin}
              className="hidden md:inline-block text-white text-[16px] font-medium whitespace-nowrap hover:opacity-80 transition-opacity cursor-pointer"
              style={{ textShadow: '0 1px 12px rgba(0,0,0,0.24)' }}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onOpenWorkspace('dashboard')}
              className="h-[46px] md:h-[52px] px-5 md:px-8 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[14.5px] md:text-[16px] font-medium whitespace-nowrap cursor-pointer transition-colors"
            >
              Open Workspace
            </button>
          </div>
        </header>

        <div
          className={`absolute bottom-[18px] left-1/2 -translate-x-1/2 z-[4] text-[11px] font-medium tracking-[0.14em] uppercase text-white pointer-events-none whitespace-nowrap transition-opacity duration-700 halden-ease ${
            hintHidden ? 'opacity-0' : 'opacity-100'
          }`}
          style={{ textShadow: '0 1px 10px rgba(0,0,0,0.34)' }}
        >
          Move to tear the sky
        </div>
      </section>

      {/* ================= INTRO ================= */}
      <section
        ref={introRef}
        id="intro"
        className={`text-center px-5 ${introVisible ? 'is-visible' : ''}`}
        style={{
          paddingTop: 'clamp(56px, 7.6vw, 112px)',
          paddingBottom: 'clamp(46px, 6vw, 84px)',
        }}
      >
        <div className="flex items-center justify-center gap-3 md:gap-5 max-w-[780px] mx-auto mb-7 md:mb-10">
          <span
            className="flex-1 h-px max-w-[210px]"
            style={{ background: 'linear-gradient(to left, #e6e7ea, transparent)' }}
            aria-hidden="true"
          />
          <div className="inline-flex items-center shrink-0">
            <div className="inline-flex items-center" aria-hidden="true">
              {[
                { pos: '0% 0%', delay: '80ms' },
                { pos: '100% 0%', delay: '160ms' },
                { pos: '0% 100%', delay: '240ms' },
                { pos: '100% 100%', delay: '320ms' },
              ].map((av, i) => (
                <span
                  key={av.pos}
                  className="halden-avatar w-[22px] h-[22px] rounded-full border-[1.5px] border-white bg-no-repeat"
                  style={{
                    marginLeft: i === 0 ? 0 : -6,
                    backgroundImage: `url('${HALDEN_ASSETS.avatars}')`,
                    backgroundSize: '200% 200%',
                    backgroundPosition: av.pos,
                    transitionDelay: av.delay,
                  }}
                />
              ))}
            </div>
            <span className="w-px h-[15px] bg-[#e6e7ea] mx-3" aria-hidden="true" />
            <span className="text-[15px] md:text-[17px] text-[#7b7f8a] whitespace-nowrap">
              Used by 1,000+ Indian &amp; global HR teams
            </span>
          </div>
          <span
            className="flex-1 h-px max-w-[210px]"
            style={{ background: 'linear-gradient(to right, #e6e7ea, transparent)' }}
            aria-hidden="true"
          />
        </div>

        <h1
          className="font-serif-editorial text-[#14161c] m-0"
          style={{
            fontSize: 'clamp(40px, 4.7vw, 68px)',
            lineHeight: 0.92,
            letterSpacing: '-0.045em',
          }}
        >
          <span className="line-mask">
            <span className="line-inner">All-in-One HRMS</span>
          </span>
          <span className="line-mask">
            <span className="line-inner">for Modern Teams</span>
          </span>
        </h1>
      </section>

      {/* ================= LOGO MARQUEE ================= */}
      <section aria-label="Customer logos" className="halden-marquee-wrap -mx-[6px] border-y border-[#e6e7ea] overflow-hidden">
        <div className="halden-marquee-track">
          <div className="flex shrink-0">
            <LogoCells />
          </div>
          <div className="flex shrink-0" aria-hidden="true">
            <LogoCells />
          </div>
          <div className="flex shrink-0" aria-hidden="true">
            <LogoCells />
          </div>
        </div>
      </section>

      {/* ================= FEATURES ================= */}
      <section
        ref={featuresRef}
        id="features"
        className={featuresVisible ? 'is-visible' : ''}
        style={{
          padding: 'clamp(70px, 10.4vw, 150px) clamp(20px, 4.4vw, 64px) clamp(70px, 8.2vw, 124px)',
        }}
      >
        <div className="flex flex-col-reverse md:flex-row items-stretch gap-9 md:gap-[clamp(32px,4.5vw,72px)]">
          {/* Left column */}
          <div className="flex-1 min-w-0 flex flex-col justify-between">
            <div>
              {/* Blue Tab Bar */}
              <div
                role="tablist"
                aria-label="VetanOS HRMS capabilities"
                onPointerEnter={() => setAutoPaused(true)}
                onPointerLeave={() => setAutoPaused(false)}
                className="halden-reveal relative w-full max-w-[580px] h-[52px] p-[6px] bg-[#2b8bf2] grid grid-cols-4 mb-8 md:mb-12"
              >
                <div
                  aria-hidden="true"
                  className="absolute top-[6px] bottom-[6px] left-[6px] bg-white z-[1] transition-transform duration-[550ms] halden-ease"
                  style={{
                    width: 'calc((100% - 12px) / 4)',
                    transform: `translateX(${activeTab * 100}%)`,
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute left-[6px] bottom-0 h-[2px] z-[3] pointer-events-none transition-transform duration-[550ms] halden-ease"
                  style={{
                    width: 'calc((100% - 12px) / 4)',
                    transform: `translateX(${activeTab * 100}%)`,
                    opacity: autoEnabled ? 1 : 0,
                  }}
                >
                  <div
                    className="w-full h-full bg-white/95 origin-left"
                    style={{ transform: `scaleX(${progress})` }}
                  />
                </div>

                {FEATURE_TABS.map((t, idx) => (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === idx}
                    onClick={() => {
                      setAutoEnabled(false);
                      setActiveTab(idx);
                    }}
                    className={`relative z-[2] text-[12.5px] sm:text-[14px] font-medium whitespace-nowrap cursor-pointer transition-colors duration-300 halden-ease ${
                      activeTab === idx ? 'text-[#14161c]' : 'text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Copy block */}
              <div
                className="halden-reveal transition-all duration-300 halden-ease"
                style={{
                  transitionDelay: '70ms',
                  opacity: isSwapping ? 0 : undefined,
                  transform: isSwapping ? 'translateY(14px)' : undefined,
                  filter: isSwapping ? 'blur(6px)' : 'blur(0px)',
                }}
              >
                <h2
                  className="font-serif-editorial text-[#14161c] m-0 mb-[18px]"
                  style={{
                    fontSize: 'clamp(34px, 3.75vw, 54px)',
                    lineHeight: 1.02,
                    letterSpacing: '-0.035em',
                    maxWidth: '9.5em',
                  }}
                >
                  {currentTab.heading}
                </h2>
                <p className="text-[17.5px] leading-[1.5] text-[#7b7f8a] m-0 mb-6 max-w-[27.5em]">
                  {currentTab.paragraph}
                </p>

                <button
                  type="button"
                  onClick={() => onOpenWorkspace(currentTab.key)}
                  className="inline-flex items-center gap-2 text-[14.5px] font-medium text-[#2b8bf2] hover:text-[#1f78dc] mb-8 md:mb-12 cursor-pointer transition-colors"
                >
                  <span>Open {currentTab.label} module in workspace</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 2x2 Feature Items */}
            <div
              className="halden-reveal grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6 max-w-[580px] pt-5 border-t border-[#e6e7ea] transition-all duration-300 halden-ease"
              style={{
                transitionDelay: '140ms',
                opacity: isSwapping ? 0 : undefined,
                transform: isSwapping ? 'translateY(10px)' : undefined,
                filter: isSwapping ? 'blur(4px)' : 'blur(0px)',
              }}
            >
              {currentTab.items.map((item, idx) => (
                <div key={item.title} className="flex items-start gap-3">
                  <FeatureSvgIcon index={idx} />
                  <div>
                    <h3 className="text-[16.5px] font-medium text-[#14161c] leading-[1.25] m-0 mb-1">
                      {item.title}
                    </h3>
                    <p className="text-[14.5px] text-[#7b7f8a] leading-[1.4] m-0">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right column: Statues Collage + 3D Glass Chart */}
          <div className="halden-reveal w-full md:w-[43.5%] md:flex-[0_0_43.5%]" style={{ transitionDelay: '200ms' }}>
            <div
              onPointerMove={handleMediaMove}
              onPointerLeave={handleMediaLeave}
              className="relative w-full h-full overflow-hidden bg-[#87b5e8]"
              style={{ minHeight: 'clamp(340px, 37.5vw, 540px)', perspective: '900px' }}
            >
              <img
                ref={mediaImgRef}
                src={HALDEN_ASSETS.statues}
                alt="Classical sandstone statues beneath a cloudy sky"
                crossOrigin="anonymous"
                referrerPolicy="no-referrer"
                className="absolute -inset-[14px] w-[calc(100%+28px)] h-[calc(100%+28px)] object-cover block will-change-transform transition-transform duration-300 halden-ease"
              />

              {/* Floating Frosted Glass Chart Card */}
              <div
                ref={glassCardRef}
                aria-label="Weekly HRMS metric chart"
                className="absolute top-3.5 right-3.5 sm:top-5 sm:right-5 w-[66%] sm:w-[54%] max-w-[340px] p-2 rounded-[10px] will-change-transform transition-transform duration-300 halden-ease"
                style={{
                  background: 'rgba(255,255,255,0.34)',
                  backdropFilter: 'blur(14px)',
                  WebkitBackdropFilter: 'blur(14px)',
                  boxShadow:
                    '0 18px 40px rgba(15, 23, 42, 0.16), inset 0 0 0 1px rgba(255, 255, 255, 0.45)',
                  transformStyle: 'preserve-3d',
                }}
              >
                <div className="bg-white rounded-[6px] pt-[18px] px-[14px] pb-[12px]">
                  <div className="relative h-[132px] grid grid-cols-7 gap-[7px] items-end">
                    {/* Dashed guide line + blue pill tag */}
                    <div
                      className="absolute left-0 right-0 flex items-center pointer-events-none z-[3] translate-y-1/2 transition-all duration-[850ms] halden-ease"
                      style={{ bottom: `${chartTab.guide}%` }}
                    >
                      <span className="bg-[#2b8bf2] text-white text-[10.5px] font-medium leading-none px-2 py-1 rounded-full whitespace-nowrap shrink-0 shadow-[0_2px_8px_rgba(43,139,242,0.32)]">
                        {chartTab.tag}
                      </span>
                      <span
                        className="flex-1 h-0 border-t-[1.5px] border-dashed border-white"
                        style={{ filter: 'drop-shadow(0 0 1.5px rgba(20,22,28,0.22))' }}
                      />
                    </div>

                    {chartTab.bars.map((val, i) => {
                      const hi = i === highlightIdx;
                      return (
                        <div key={DAYS[i]} className="h-full flex items-end">
                          <div
                            className={`w-full rounded-[4px] flex flex-col items-center pt-[7px] gap-1 transition-all duration-[900ms] halden-ease ${
                              hi ? 'bg-[#2b8bf2]' : 'bg-[#e7e9ee]'
                            }`}
                            style={{
                              height: `${val}%`,
                              transitionDelay: `${i * 45}ms`,
                            }}
                          >
                            <span
                              className={`block w-[5px] h-[5px] rounded-full bg-white transition-all duration-300 ${
                                hi ? 'opacity-100 scale-100' : 'opacity-0 scale-50'
                              }`}
                            />
                            <span
                              className={`block w-[9px] h-[1.5px] rounded-[1px] bg-white transition-all duration-300 ${
                                hi ? 'opacity-100 scale-100' : 'opacity-0 scale-50'
                              }`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-7 gap-[7px] mt-[9px] text-center">
                    {DAYS.map((day, i) => (
                      <span
                        key={day}
                        className={`text-[11px] ${
                          i === highlightIdx ? 'text-[#14161c] font-semibold' : 'text-[#7b7f8a]'
                        }`}
                      >
                        {day}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= NIGHT BAND ================= */}
      <section
        ref={nightRef}
        id="night-band"
        aria-label="Turn People Data Into Clarity"
        className={`relative w-full overflow-hidden select-none bg-[#0e1629] bg-cover bg-center ${
          nightVisible ? 'is-visible' : ''
        }`}
        style={{
          height: 'clamp(300px, 31vw, 460px)',
          backgroundImage: `linear-gradient(96deg, transparent 58%, rgba(8,12,24,0.88) 62%), url('${HALDEN_ASSETS.skySmall}')`,
        }}
      >
        <TearSkyCanvas mode="night" />

        <div
          className="relative z-[3] h-full flex flex-col justify-between pointer-events-none"
          style={{ padding: 'clamp(24px, 3vw, 40px) clamp(20px, 3.2vw, 44px)' }}
        >
          <h2
            className="font-serif-editorial text-white m-0"
            style={{
              fontSize: 'clamp(36px, 4.4vw, 64px)',
              lineHeight: 0.98,
              letterSpacing: '-0.04em',
              textShadow: '0 2px 24px rgba(10,14,26,0.28)',
            }}
          >
            <span className="line-mask">
              <span className="line-inner">Turn People Data</span>
            </span>
            <span className="line-mask">
              <span className="line-inner">Into Clarity</span>
            </span>
          </h2>

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
            <p
              className="m-0 text-white/95 text-[16px] leading-[1.48] max-w-[26em]"
              style={{ textShadow: '0 1px 14px rgba(10,14,26,0.38)' }}
            >
              People, attendance, leave and India-first statutory payroll in one calm workspace.
            </p>
            <div className="flex items-center gap-3 pointer-events-auto">
              <button
                type="button"
                onClick={onOpenLogin}
                className="h-[46px] md:h-[52px] px-6 md:px-8 bg-white text-[#14161c] hover:bg-[#2b8bf2] hover:text-white text-[15px] md:text-[16px] font-medium whitespace-nowrap cursor-pointer transition-colors"
              >
                Launch VetanOS
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ================= FOOTER ================= */}
      <footer className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 px-3 sm:px-5 pt-[18px] pb-3 text-[13.5px] text-[#7b7f8a]">
        <div>© 2026 VetanOS Labs</div>
        <div className="inline-flex items-center gap-2">
          <button
            type="button"
            onClick={() => setModalMode('privacy')}
            className="hover:text-[#14161c] cursor-pointer transition-colors"
          >
            Privacy
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => setModalMode('terms')}
            className="hover:text-[#14161c] cursor-pointer transition-colors"
          >
            Terms
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => {
              setSalesSent(false);
              setModalMode('sales');
            }}
            className="hover:text-[#14161c] cursor-pointer transition-colors"
          >
            Contact Sales
          </button>
        </div>
      </footer>

      {/* ================= CONTACT / LEGAL MODAL ================= */}
      <ModalDialog
        open={modalMode !== null}
        onClose={() => setModalMode(null)}
        maxWidthClass="max-w-[440px]"
        title={
          modalMode === 'sales'
            ? 'Contact Sales'
            : modalMode === 'privacy'
              ? 'Privacy Policy'
              : 'Terms of Service'
        }
      >
        {modalMode === 'sales' ? (
          <form onSubmit={handleSalesSubmit} noValidate>
            <p className="text-[14.5px] text-[#7b7f8a] mb-5">
              Arrange a multi-entity India payroll &amp; HRMS walkthrough for your organization.
            </p>
            <div className="mb-3.5">
              <label htmlFor="s-name" className="block text-[13px] font-medium mb-1">
                Full name
              </label>
              <input
                id="s-name"
                type="text"
                value={salesName}
                onChange={(e) => setSalesName(e.target.value)}
                placeholder="Meera Nair"
                className="w-full px-3 py-2.5 border border-[#e6e7ea] text-[14.5px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
            <div className="mb-4">
              <label htmlFor="s-email" className="block text-[13px] font-medium mb-1">
                Work email
              </label>
              <input
                id="s-email"
                type="email"
                value={salesEmail}
                onChange={(e) => setSalesEmail(e.target.value)}
                placeholder="meera@company.in"
                className="w-full px-3 py-2.5 border border-[#e6e7ea] text-[14.5px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="w-full h-[46px] bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[15px] font-medium cursor-pointer transition-colors"
            >
              Request Walkthrough
            </button>
            {salesError && <p className="mt-3 text-[13.5px] text-[#dc2626]">{salesError}</p>}
            {salesSent && (
              <p className="mt-3 p-3 bg-[#f2f7fe] border border-[#cce2fc] text-[13.5px] text-[#14161c]">
                Thank you — our Bengaluru enterprise team will contact you within one business day.
              </p>
            )}
          </form>
        ) : modalMode === 'privacy' ? (
          <p className="text-[14.5px] text-[#7b7f8a] leading-[1.6] m-0">
            VetanOS processes employee, statutory PF/ESIC/TDS, and payroll data strictly within tenant-isolated workspaces under Indian DPDP Act compliance, encrypted in transit and at rest.
          </p>
        ) : (
          <p className="text-[14.5px] text-[#7b7f8a] leading-[1.6] m-0">
            VetanOS enterprise subscriptions include multi-entity legal isolation, role-based maker-checker payroll controls, and full CSV/JSON data portability.
          </p>
        )}
      </ModalDialog>
    </main>
  );
}
