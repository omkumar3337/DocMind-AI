import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Database,
  FileCheck2,
  FileCode2,
  FileSearch,
  FileText,
  Gauge,
  Layers,
  Lock,
  MessageSquareQuote,
  ScanText,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusPill } from '@/components/ui';

interface PreviewCitation {
  id: string;
  page: number;
  label: string;
  excerpt: string;
}

const previewPages: Record<number, { heading: string; lines: string[]; highlightKey: string }> = {
  1: {
    heading: 'Master Services Agreement — Section 1 & 2',
    highlightKey: 'effective',
    lines: [
      '1. Parties & Scope. This Agreement is entered into between Northwind Advisory LLC ("Provider") and Harborline Studio ("Client") as of January 15, 2026.',
      '2. Deliverables. Provider shall deliver quarterly technical architecture audits and documentation reviews in PDF and Markdown formats.',
      '3. Term. Initial engagement runs for twelve (12) months from the Effective Date unless terminated earlier under Section 7.',
    ],
  },
  2: {
    heading: 'Master Services Agreement — Section 4: Fees & Payment',
    highlightKey: 'payment',
    lines: [
      '4.1 Retainer Fee. Client agrees to pay a fixed monthly fee of $3,200 USD, invoiced on the first business day of each month.',
      '4.2 Payment Terms. Undisputed invoices are due within Net 15 calendar days of receipt via ACH transfer.',
      '4.3 Expenses. Pre-approved travel or third-party licensing expenses are billed at cost with supporting receipts.',
    ],
  },
  3: {
    heading: 'Master Services Agreement — Section 7: Termination & Notice',
    highlightKey: 'notice',
    lines: [
      '7.1 Convenience Termination. Either party may terminate this Agreement with at least thirty (30) days prior written notice.',
      '7.2 Confidentiality. Obligations regarding non-public client records survive termination for a period of three (3) years.',
      '7.3 Liability Cap. Total aggregate liability is capped at fees paid during the preceding three (3) months ($9,600 USD).',
    ],
  },
};

const previewCitations: PreviewCitation[] = [
  {
    id: 'cit-p2',
    page: 2,
    label: 'p. 2 · Sec 4.2',
    excerpt: 'Undisputed invoices are due within Net 15 calendar days of receipt ($3,200/mo).',
  },
  {
    id: 'cit-p3',
    page: 3,
    label: 'p. 3 · Sec 7.1',
    excerpt: 'Either party may terminate with at least 30 days prior written notice.',
  },
  {
    id: 'cit-p1',
    page: 1,
    label: 'p. 1 · Sec 1',
    excerpt: 'Effective Date is January 15, 2026 for a 12-month initial term.',
  },
];

const previewJsonOutput = {
  document_type: 'services_agreement',
  parties: ['Northwind Advisory LLC', 'Harborline Studio'],
  effective_date: '2026-01-15',
  monthly_fee_usd: 3200,
  payment_terms: 'Net 15',
  termination_notice_days: 30,
  liability_cap_usd: 9600,
  citations: {
    effective_date: 'p. 1',
    payment_terms: 'p. 2',
    termination_notice_days: 'p. 3',
  },
};

interface WorkflowExample {
  id: 'contract' | 'invoice' | 'research';
  label: string;
  fileName: string;
  pageCount: number;
  audienceHint: string;
  question: string;
  answer: string;
  fields: Array<{ field: string; value: string; page: number }>;
}

const workflowExamples: WorkflowExample[] = [
  {
    id: 'contract',
    label: 'Contract Review',
    fileName: 'harborline-msa-2026.pdf',
    pageCount: 6,
    audienceHint: 'Freelancers & Consultants',
    question: 'What is the termination notice window and liability cap?',
    answer:
      'Either party may terminate for convenience with 30 days written notice, and total liability is capped at the prior 3 months of fees ($9,600 USD).',
    fields: [
      { field: 'Client / Provider', value: 'Harborline Studio / Northwind Advisory', page: 1 },
      { field: 'Monthly Retainer', value: '$3,200 USD (Net 15)', page: 2 },
      { field: 'Termination Notice', value: '30 days written notice', page: 3 },
      { field: 'Liability Cap', value: '3 months fees ($9,600 USD)', page: 3 },
    ],
  },
  {
    id: 'invoice',
    label: 'Invoice Extraction',
    fileName: 'vendor-inv-2026-0418.pdf',
    pageCount: 2,
    audienceHint: 'Small Businesses',
    question: 'Which line items make up the total balance and when is it due?',
    answer:
      'Subtotal covers cloud infrastructure consulting ($2,400) and compliance audit prep ($850), totaling $3,250 USD due on May 2, 2026.',
    fields: [
      { field: 'Vendor Name', value: 'Cedar Ridge Systems Inc.', page: 1 },
      { field: 'Invoice Number', value: 'INV-2026-0418', page: 1 },
      { field: 'Total Amount Due', value: '$3,250.00 USD', page: 2 },
      { field: 'Due Date', value: '2026-05-02 (Net 14)', page: 2 },
    ],
  },
  {
    id: 'research',
    label: 'Research Paper Notes',
    fileName: 'retrieval-grounding-study.pdf',
    pageCount: 14,
    audienceHint: 'Students & Researchers',
    question: 'What dataset size and chunk overlap were used in the evaluation?',
    answer:
      'The evaluation tested 420 multi-page technical PDFs split into 512-token page-bounded chunks with a 64-token overlap.',
    fields: [
      { field: 'Evaluation Corpus', value: '420 multi-page technical PDFs', page: 4 },
      { field: 'Chunking Strategy', value: '512 tokens, 64-token overlap', page: 5 },
      { field: 'Boundary Constraint', value: 'Strict per-page chunk isolation', page: 6 },
      { field: 'Key Limitation', value: 'Scanned tables require OCR pass', page: 11 },
    ],
  },
];

const features = [
  {
    icon: FileText,
    title: 'Page-Bounded PDF Extraction',
    description:
      'Extracts text per page in the browser so every chunk preserves its exact page number without burning edge worker CPU.',
  },
  {
    icon: MessageSquareQuote,
    title: 'Grounded Q&A With Citations',
    description:
      'Answers stay anchored to retrieved document chunks with clickable page pills and an explicit "not found" fallback when evidence is missing.',
  },
  {
    icon: FileCode2,
    title: 'Structured JSON & CSV Export',
    description:
      'Pull out parties, dates, invoice numbers, monetary amounts, and action items into inspectable JSON and downloadable CSV.',
  },
  {
    icon: ScanText,
    title: 'Optional OCR for Scanned PDFs',
    description:
      'Native text extraction runs by default; opt-in Tesseract.js OCR handles image-based scans only when you toggle it on.',
  },
  {
    icon: Gauge,
    title: 'Free-Beta Usage Controls',
    description:
      'Track document counts, storage pool, and daily AI neuron consumption upfront—with hard pauses instead of surprise billing.',
  },
];

const pipelineSteps = [
  {
    step: '01',
    icon: Upload,
    title: 'Upload & Validate PDF',
    description:
      'Verify file extension, MIME type, size limit, and the %PDF- magic header locally before anything leaves your browser.',
  },
  {
    step: '02',
    icon: Layers,
    title: 'Extract & Chunk by Page',
    description:
      'Parse readable text page by page with optional OCR fallback, keeping page boundaries intact for accurate source lookup.',
  },
  {
    step: '03',
    icon: FileSearch,
    title: 'Summarize, Ask & Export JSON',
    description:
      'Inspect executive summaries, ask grounded questions with [p. X] citations, and export structured fields to JSON or CSV.',
  },
];

const securityPillars = [
  {
    icon: Lock,
    title: 'Private Storage Architecture',
    description:
      'Planned Supabase Storage buckets stay strictly private—no public file URLs, signed access scoped per authenticated user.',
  },
  {
    icon: Database,
    title: 'Row-Level Isolation Plan',
    description:
      'Every Postgres table and storage object enforces auth.uid() Row Level Security; privileged service keys stay solely on Cloudflare Workers.',
  },
  {
    icon: ShieldAlert,
    title: 'Prompt-Injection Defense',
    description:
      'Uploaded PDFs are treated as untrusted data inside delimited context blocks, never as system instructions.',
  },
  {
    icon: ShieldCheck,
    title: 'Zero Paid-API Surprises',
    description:
      'Engineered for zero-cost free tiers. When daily AI or storage caps are reached, requests pause gracefully with no auto-billing.',
  },
];

export default function LandingPage() {
  const [previewPage, setPreviewPage] = useState<number>(2);
  const [previewMode, setPreviewMode] = useState<'qa' | 'json'>('qa');
  const [activeWorkflowId, setActiveWorkflowId] = useState<WorkflowExample['id']>('contract');

  const currentViewerPage = previewPages[previewPage] ?? previewPages[1];
  const currentWorkflow =
    workflowExamples.find((item) => item.id === activeWorkflowId) ?? workflowExamples[0];

  return (
    <div className="bg-[#0B0E12] text-[#F1F5F9]">
      {/* Hero Section */}
      <section className="border-b border-[#232B36]">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="flex flex-wrap items-center gap-2.5">
                <StatusPill status="preview" label="Phase 1 UI Foundation · Free Public Beta" />
                <Badge variant="muted" size="sm">
                  PDF Intelligence Workspace
                </Badge>
              </div>

              <h1 className="text-3xl font-semibold tracking-tight text-[#F1F5F9] sm:text-5xl sm:leading-[1.12]">
                Your documents.{' '}
                <span className="text-[#34D399]">Understood instantly.</span>
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-[#94A3B8] sm:text-lg">
                DocuMind AI pairs a clean PDF reader with page-cited summaries, grounded Q&amp;A,
                and structured JSON/CSV extraction. Built for freelancers, consultants, small
                businesses, students, and researchers who need verifiable answers—not guesswork.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link to="/register">
                  <Button
                    variant="primary"
                    size="lg"
                    rightIcon={<ArrowRight className="h-4 w-4" />}
                  >
                    Create free account
                  </Button>
                </Link>
                <Link to="/documents/preview-workspace">
                  <Button variant="outline" size="lg">
                    Inspect document workspace
                  </Button>
                </Link>
                <Link
                  to="/dashboard"
                  className="px-2 py-1.5 text-sm font-medium text-[#94A3B8] hover:text-[#34D399] dm-transition"
                >
                  Open dashboard →
                </Link>
              </div>

              <ul className="grid gap-2.5 pt-2 text-xs text-[#94A3B8] sm:grid-cols-2">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34D399]" />
                  <span>Client-side PDF validation &amp; page boundaries</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34D399]" />
                  <span>Clickable [p. X] citations &amp; JSON/CSV export</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34D399]" />
                  <span>Honest Phase 1 preview—backend wires in Phases 2–4</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34D399]" />
                  <span>Zero-cost free-tier architecture, no auto-charges</span>
                </li>
              </ul>
            </div>

            {/* Interactive Product Introduction Preview Card */}
            <div className="lg:col-span-6">
              <Card elevated padding="none" className="overflow-hidden border-[#232B36]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232B36] bg-[#12171D] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[#34D399]" />
                    <span className="font-mono text-xs text-[#F1F5F9]">
                      harborline-msa-2026.pdf
                    </span>
                  </div>
                  <Badge variant="accent" size="sm">
                    Interactive Phase 1 Preview · Not Live AI
                  </Badge>
                </div>

                <div className="grid divide-y divide-[#232B36] sm:grid-cols-12 sm:divide-x sm:divide-y-0">
                  {/* Left: Simulated PDF Page Viewer */}
                  <div className="sm:col-span-6 p-4 bg-[#0B0E12]/60 flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-[#94A3B8]">
                        Extracted Page {previewPage} / 3
                      </span>
                      <div className="flex items-center gap-1" role="group" aria-label="Preview page selector">
                        {[1, 2, 3].map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setPreviewPage(p)}
                            aria-pressed={previewPage === p}
                            className={[
                              'dm-transition h-6 min-w-6 rounded px-1.5 font-mono text-[11px] cursor-pointer',
                              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]/60',
                              previewPage === p
                                ? 'bg-[#34D399]/15 text-[#34D399] border border-[#34D399]/40 font-semibold'
                                : 'bg-[#171D25] text-[#94A3B8] border border-[#232B36] hover:text-[#F1F5F9]',
                            ].join(' ')}
                          >
                            p.{p}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#232B36] bg-[#12171D] p-3 space-y-2">
                      <p className="text-[11px] font-semibold text-[#F1F5F9]">
                        {currentViewerPage.heading}
                      </p>
                      <div className="space-y-1.5 text-xs leading-relaxed text-[#94A3B8]">
                        {currentViewerPage.lines.map((line, idx) => {
                          const isCitedLine = idx === 1 || (previewPage === 3 && idx === 0);
                          return (
                            <p
                              key={line}
                              className={
                                isCitedLine
                                  ? 'rounded border-l-2 border-[#34D399] bg-[#34D399]/8 px-2 py-1 text-[#F1F5F9]'
                                  : ''
                              }
                            >
                              {line}
                            </p>
                          );
                        })}
                      </div>
                    </div>

                    <p className="text-[11px] text-[#94A3B8]">
                      Click a citation pill on the right to jump pages and highlight the source excerpt.
                    </p>
                  </div>

                  {/* Right: Grounded Q&A + Structured JSON Switcher */}
                  <div className="sm:col-span-6 p-4 bg-[#171D25] flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <div
                        className="inline-flex rounded-lg border border-[#232B36] bg-[#12171D] p-0.5"
                        role="tablist"
                        aria-label="Preview intelligence mode"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={previewMode === 'qa'}
                          onClick={() => setPreviewMode('qa')}
                          className={[
                            'dm-transition rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer',
                            previewMode === 'qa'
                              ? 'bg-[#171D25] text-[#F1F5F9] shadow-sm'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]',
                          ].join(' ')}
                        >
                          Grounded Q&amp;A
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={previewMode === 'json'}
                          onClick={() => setPreviewMode('json')}
                          className={[
                            'dm-transition rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer',
                            previewMode === 'json'
                              ? 'bg-[#171D25] text-[#F1F5F9] shadow-sm'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]',
                          ].join(' ')}
                        >
                          Structured JSON
                        </button>
                      </div>
                      <Sparkles className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
                    </div>

                    {previewMode === 'qa' ? (
                      <div className="space-y-3">
                        <div className="rounded-lg border border-[#232B36] bg-[#12171D] p-2.5">
                          <p className="text-[11px] font-medium text-[#94A3B8]">Sample question</p>
                          <p className="mt-0.5 text-xs text-[#F1F5F9]">
                            What are the payment terms and termination notice?
                          </p>
                        </div>

                        <div className="rounded-lg border border-[#232B36] bg-[#0B0E12]/70 p-2.5 space-y-2">
                          <p className="text-xs leading-relaxed text-[#F1F5F9]">
                            Retainer invoices of <span className="font-mono text-[#34D399]">$3,200 USD</span>{' '}
                            are due within Net 15 days. Either party may terminate with{' '}
                            <span className="font-mono text-[#34D399]">30 days</span> written notice.
                          </p>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {previewCitations.map((cit) => (
                              <button
                                key={cit.id}
                                type="button"
                                onClick={() => setPreviewPage(cit.page)}
                                title={cit.excerpt}
                                className={[
                                  'dm-transition inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] cursor-pointer',
                                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]/60',
                                  previewPage === cit.page
                                    ? 'border-[#34D399]/50 bg-[#34D399]/15 text-[#34D399]'
                                    : 'border-[#232B36] bg-[#171D25] text-[#94A3B8] hover:border-[#334155] hover:text-[#F1F5F9]',
                                ].join(' ')}
                              >
                                {cit.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <pre className="max-h-56 overflow-auto rounded-lg border border-[#232B36] bg-[#0B0E12] p-3 font-mono text-[11px] leading-relaxed text-[#34D399]">
                        {JSON.stringify(previewJsonOutput, null, 2)}
                      </pre>
                    )}

                    <div className="mt-auto pt-1 flex items-center justify-between text-[11px] text-[#94A3B8]">
                      <span>Illustrative layout preview</span>
                      <Link
                        to="/documents/preview-workspace"
                        className="font-medium text-[#34D399] hover:underline"
                      >
                        Open full workspace →
                      </Link>
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Overview */}
      <section className="border-b border-[#232B36]">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl font-semibold tracking-tight text-[#F1F5F9] sm:text-3xl">
              Built for verifiable document work
            </h2>
            <p className="text-sm leading-relaxed text-[#94A3B8] sm:text-base">
              Every capability in DocuMind AI is scoped around fast browser-side parsing, explicit
              page provenance, and predictable free-tier limits.
            </p>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => {
              const Icon = feature.icon;
              return (
                <Card key={feature.title} hoverable padding="md" className="flex flex-col">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#34D399]/30 bg-[#12171D] text-[#34D399]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <CardHeader className="mt-4">
                    <CardTitle>{feature.title}</CardTitle>
                    <CardDescription className="leading-relaxed">
                      {feature.description}
                    </CardDescription>
                  </CardHeader>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* How It Works — 3-Step Pipeline */}
      <section className="border-b border-[#232B36] bg-[#12171D]/40">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl font-semibold tracking-tight text-[#F1F5F9] sm:text-3xl">
              How the pipeline works
            </h2>
            <p className="text-sm leading-relaxed text-[#94A3B8] sm:text-base">
              Three transparent stages from raw PDF validation to page-cited answers and structured
              exports.
            </p>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {pipelineSteps.map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.step} elevated padding="lg">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-[#34D399]">
                      Step {item.step}
                    </span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#232B36] bg-[#171D25] text-[#94A3B8]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-[#F1F5F9]">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">{item.description}</p>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* Interactive Example Document Workflow */}
      <section className="border-b border-[#232B36]">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight text-[#F1F5F9] sm:text-3xl">
                Example document workflows
              </h2>
              <p className="text-sm leading-relaxed text-[#94A3B8] sm:text-base">
                Switch between common document types to inspect how extracted fields and page
                citations appear in the workspace.
              </p>
            </div>
            <Badge variant="outline" size="md">
              Illustrative Phase 1 Examples
            </Badge>
          </div>

          <div
            className="mt-6 flex flex-wrap gap-2"
            role="tablist"
            aria-label="Document workflow examples"
          >
            {workflowExamples.map((example) => {
              const isSelected = example.id === currentWorkflow.id;
              return (
                <button
                  key={example.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveWorkflowId(example.id)}
                  className={[
                    'dm-transition rounded-lg border px-3.5 py-2 text-sm font-medium cursor-pointer',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]/60',
                    isSelected
                      ? 'border-[#34D399]/40 bg-[#34D399]/12 text-[#34D399]'
                      : 'border-[#232B36] bg-[#12171D] text-[#94A3B8] hover:border-[#334155] hover:text-[#F1F5F9]',
                  ].join(' ')}
                >
                  {example.label}
                </button>
              );
            })}
          </div>

          <Card elevated padding="lg" className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B36] pb-4">
              <div className="flex items-center gap-2.5">
                <FileCheck2 className="h-4 w-4 text-[#34D399]" aria-hidden="true" />
                <span className="font-mono text-sm text-[#F1F5F9]">
                  {currentWorkflow.fileName}
                </span>
                <Badge variant="muted" size="sm">
                  {currentWorkflow.pageCount} pages
                </Badge>
              </div>
              <span className="text-xs text-[#94A3B8]">
                Workflow fit: <strong className="text-[#F1F5F9]">{currentWorkflow.audienceHint}</strong>
              </span>
            </div>

            <div className="mt-5 grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-5 space-y-3">
                <div className="rounded-lg border border-[#232B36] bg-[#171D25] p-3.5">
                  <p className="text-xs font-medium text-[#94A3B8]">Sample question</p>
                  <p className="mt-1 text-sm font-medium text-[#F1F5F9]">
                    {currentWorkflow.question}
                  </p>
                </div>
                <div className="rounded-lg border border-[#232B36] bg-[#0B0E12] p-3.5 space-y-2">
                  <p className="text-xs font-medium text-[#34D399]">
                    Grounded answer preview
                  </p>
                  <p className="text-sm leading-relaxed text-[#F1F5F9]">
                    {currentWorkflow.answer}
                  </p>
                </div>
              </div>

              <div className="lg:col-span-7">
                <div className="overflow-hidden rounded-lg border border-[#232B36] bg-[#0B0E12]">
                  <div className="flex items-center justify-between border-b border-[#232B36] bg-[#171D25] px-4 py-2.5">
                    <span className="text-xs font-semibold text-[#F1F5F9]">
                      Extracted Fields &amp; Page Citations
                    </span>
                    <span className="font-mono text-[11px] text-[#94A3B8]">JSON / CSV ready</span>
                  </div>
                  <div className="divide-y divide-[#232B36]">
                    {currentWorkflow.fields.map((row) => (
                      <div
                        key={row.field}
                        className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="space-y-0.5">
                          <p className="text-xs text-[#94A3B8]">{row.field}</p>
                          <p className="text-sm font-medium text-[#F1F5F9]">{row.value}</p>
                        </div>
                        <Badge variant="accent" size="sm" className="self-start sm:self-center font-mono">
                          p. {row.page}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </section>

      {/* Privacy & Security Architecture */}
      <section className="border-b border-[#232B36] bg-[#12171D]/40">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight text-[#F1F5F9] sm:text-3xl">
                Privacy &amp; security by design
              </h2>
              <p className="text-sm leading-relaxed text-[#94A3B8] sm:text-base">
                Honest engineering boundaries for a zero-cost Free Public Beta—without unverified
                compliance claims.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <Link to="/privacy" className="text-[#34D399] hover:underline">
                Read Privacy Policy
              </Link>
              <span className="text-[#232B36]" aria-hidden="true">
                |
              </span>
              <Link to="/terms" className="text-[#34D399] hover:underline">
                Read Terms of Use
              </Link>
            </div>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {securityPillars.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <Card key={pillar.title} padding="md">
                  <div className="flex items-start gap-3.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#232B36] bg-[#12171D] text-[#34D399]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-base font-semibold text-[#F1F5F9]">{pillar.title}</h3>
                      <p className="mt-1 text-sm leading-relaxed text-[#94A3B8]">
                        {pillar.description}
                      </p>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          <div className="mt-5 rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 text-xs leading-relaxed text-amber-200/90">
            <strong className="font-semibold text-amber-200">Transparency notice:</strong>{' '}
            DocuMind AI is an open-source Free Public Beta project and does not hold SOC 2, ISO
            27001, HIPAA, or enterprise DPA certifications. Avoid uploading confidential,
            medical, or regulated financial records.
          </div>
        </div>
      </section>

      {/* Final CTA Section */}
      <section>
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <Card elevated padding="lg">
            <CardContent className="mt-0 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-xl space-y-2">
                <h2 className="text-xl font-semibold tracking-tight text-[#F1F5F9] sm:text-2xl">
                  Explore the Phase 1 workspace today
                </h2>
                <p className="text-sm leading-relaxed text-[#94A3B8]">
                  Test the PDF validation queue, split-screen document viewer, citation-jump
                  preview, and CSV export right in your browser.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Link to="/documents/preview-workspace">
                  <Button variant="outline" size="md">
                    Preview workspace
                  </Button>
                </Link>
                <Link to="/dashboard">
                  <Button
                    variant="primary"
                    size="md"
                    rightIcon={<ArrowRight className="h-4 w-4" />}
                  >
                    Go to dashboard
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
