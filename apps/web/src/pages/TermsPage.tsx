import { Link } from 'react-router-dom';
import { FileCheck, Gauge, Scale, ShieldAlert, Sparkles } from 'lucide-react';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusPill } from '@/components/ui';

const termsSections = [
  {
    id: 'beta-scope',
    icon: FileCheck,
    title: '1. Free Public Beta & Phase 1 Status',
    items: [
      'DocuMind AI is currently provided as a Phase 1 static frontend foundation (UI shell) for previewing document workflows.',
      'Authentication (Phase 2), private file storage and PDF parsing persistence (Phase 3), and live Cloudflare Workers AI inference (Phase 4) are not yet active.',
      'Features, UI layouts, and workspace routes may evolve across beta releases without prior notice.',
    ],
  },
  {
    id: 'acceptable-use',
    icon: Scale,
    title: '2. Acceptable Use & Content Responsibility',
    items: [
      'You may only upload or process documents that you own or have authorization to inspect.',
      'Do not use DocuMind AI for unlawful activity, automated abuse, credential stuffing, or attempts to bypass free-beta usage limits or prompt boundaries.',
      'Do not upload classified, medical, financial, or regulated personal information.',
    ],
  },
  {
    id: 'quotas-availability',
    icon: Gauge,
    title: '3. Free-Beta Quotas & Graceful Pausing',
    items: [
      'DocuMind AI runs on zero-cost free-tier infrastructure limits (including shared 1 GB Supabase Storage pool and daily 10,000 Cloudflare Workers AI Neurons budgets).',
      'When daily or storage quotas are reached, AI processing and uploads pause gracefully until the next reset window (00:00 UTC) or until space is freed.',
      'Paid APIs are never enabled automatically, and no Service Level Agreement (SLA) or uptime guarantee is provided during the Free Public Beta.',
    ],
  },
  {
    id: 'ai-disclaimer',
    icon: Sparkles,
    title: '4. Grounded AI & Extraction Disclaimer',
    items: [
      'When Phase 4 AI capabilities are enabled, summaries, Q&A answers, and structured JSON/CSV extractions are assistive outputs generated from retrieved document chunks.',
      'AI outputs may miss context or contain inaccuracies and do not constitute legal, financial, tax, medical, or professional advice.',
      'Always verify critical figures, clauses, and dates directly against the cited source page.',
    ],
  },
  {
    id: 'ip-and-warranty',
    icon: ShieldAlert,
    title: '5. Ownership, MIT License & No Certifications',
    items: [
      'You retain full ownership and rights to any documents you upload or parse in your workspace.',
      'The DocuMind AI application codebase is made available under the MIT License without warranties of any kind, express or implied.',
      'DocuMind AI holds no SOC 2, ISO 27001, HIPAA, or formal third-party compliance certifications.',
    ],
  },
];

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
      <div className="space-y-4 border-b border-[#232B36] pb-8">
        <div className="flex flex-wrap items-center gap-2.5">
          <StatusPill status="preview" label="Free Public Beta Terms" />
          <Badge variant="muted" size="sm">
            Effective December 2026
          </Badge>
        </div>

        <h1 className="text-3xl font-semibold tracking-tight text-[#F1F5F9] sm:text-4xl">
          Terms of Use
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[#94A3B8] sm:text-base">
          Clear rules for using the DocuMind AI Free Public Beta, including quota limits,
          non-certified infrastructure boundaries, and verification responsibilities.
        </p>

        <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#94A3B8]">
          <Link to="/privacy" className="text-[#34D399] hover:underline">
            Read Privacy Policy
          </Link>
          <span className="text-[#232B36]" aria-hidden="true">
            |
          </span>
          <Link to="/dashboard" className="hover:text-[#F1F5F9] dm-transition">
            Open Workspace
          </Link>
          <span className="text-[#232B36]" aria-hidden="true">
            |
          </span>
          <Link to="/" className="hover:text-[#F1F5F9] dm-transition">
            Back to Home
          </Link>
        </div>
      </div>

      <div className="mt-8 space-y-5">
        {termsSections.map((section) => {
          const Icon = section.icon;
          return (
            <Card key={section.id} elevated padding="lg">
              <CardHeader className="flex-row items-start gap-3 space-y-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#232B36] bg-[#171D25] text-[#34D399]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <CardTitle className="text-lg">{section.title}</CardTitle>
                  <CardDescription className="sr-only">{section.title} details</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2.5 text-sm leading-relaxed text-[#94A3B8]">
                  {section.items.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <span
                        aria-hidden="true"
                        className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#34D399]"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#232B36] bg-[#12171D] p-4 text-xs text-[#94A3B8]">
        <span>Questions about data handling during Phase 1 or future phases?</span>
        <Link to="/privacy" className="font-medium text-[#34D399] hover:underline">
          View Privacy Policy →
        </Link>
      </div>
    </div>
  );
}
