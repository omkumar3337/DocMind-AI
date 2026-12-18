import { Link } from 'react-router-dom';
import { Database, EyeOff, Lock, ShieldAlert, Trash2 } from 'lucide-react';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusPill } from '@/components/ui';

const policySections = [
  {
    id: 'phase-1-handling',
    icon: EyeOff,
    title: '1. Current Data Collection (Phase 1)',
    items: [
      'In Phase 1, DocuMind AI operates strictly as a static web application shell with local browser UI state and illustrative sample previews.',
      'We do not collect, transmit, or store personal accounts, uploaded PDFs, or chat prompts on remote servers during Phase 1.',
      'Any interface preferences (such as sidebar state or local form checks) remain inside your browser only.',
    ],
  },
  {
    id: 'planned-handling',
    icon: Database,
    title: '2. Planned Data Handling (Phases 2–4)',
    items: [
      'Authentication & Accounts: Account sign-up and sign-in will use Supabase Auth (email/password or configured OAuth providers) starting in Phase 2.',
      'Private Document Storage: Uploaded PDFs and extracted page chunks will reside in private Supabase Storage buckets and Postgres tables scoped per user via auth.uid() Row Level Security (RLS).',
      'Client-Side Parsing Isolation: PDF text extraction and optional OCR are designed to run in your browser first so raw document parsing does not overload edge workers.',
      'AI Processing: When Phase 4 connects, summarization, Q&A, and JSON extraction requests will send only the retrieved text chunks needed to answer your request to Cloudflare Workers AI.',
      'No Sale of User Data: Uploaded documents and prompts are never sold, rented, or shared with third-party advertisers.',
    ],
  },
  {
    id: 'security-architecture',
    icon: Lock,
    title: '3. Security Controls & Prompt Boundaries',
    items: [
      'No Secrets in Client Bundles: Frontend builds include only public Supabase configuration; privileged keys and AI bindings stay strictly inside Cloudflare Workers.',
      'Untrusted-Document Isolation: Extracted document text is treated as untrusted data inside delimited context blocks rather than executable system instructions.',
      'Free-Beta Cost Controls: Daily AI neuron budgets and shared storage caps pause requests gracefully when reached—paid APIs are never enabled automatically.',
    ],
  },
  {
    id: 'compliance-notice',
    icon: ShieldAlert,
    title: '4. Compliance & Certification Notice',
    items: [
      'DocuMind AI is an open-source Free Public Beta project built on zero-cost free-tier infrastructure.',
      'It does not hold SOC 2, ISO 27001, HIPAA, or enterprise GDPR Data Processing Agreement (DPA) certifications.',
      'Do not upload confidential, medical, financial, legal-privileged, or regulated personal records.',
    ],
  },
  {
    id: 'user-rights',
    icon: Trash2,
    title: '5. Your Controls & Data Deletion',
    items: [
      'Once persistence is enabled in Phases 2–3, you will be able to delete individual documents, clear conversation history, export structured JSON/CSV data, and request full account deletion from Settings.',
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
      <div className="space-y-4 border-b border-[#232B36] pb-8">
        <div className="flex flex-wrap items-center gap-2.5">
          <StatusPill status="preview" label="Phase 1 Policy" />
          <Badge variant="muted" size="sm">
            Effective December 2026
          </Badge>
        </div>

        <h1 className="text-3xl font-semibold tracking-tight text-[#F1F5F9] sm:text-4xl">
          Privacy Policy
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[#94A3B8] sm:text-base">
          How DocuMind AI handles browser state today in Phase 1 and how private storage, Row Level
          Security, and AI inference will work across Phases 2–4 of the Free Public Beta.
        </p>

        <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#94A3B8]">
          <Link to="/terms" className="text-[#34D399] hover:underline">
            Read Terms of Use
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
        {policySections.map((section) => {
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

      <div className="mt-8 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 text-xs leading-relaxed text-amber-200/90">
        <strong className="font-semibold text-amber-200">Vulnerability Reporting:</strong> If you
        discover a security issue in this repository, please do not post exploit details in a public
        issue. Report findings privately via GitHub Security Advisories or the maintainer&apos;s
        private security contact channel.
      </div>
    </div>
  );
}
