import { Link } from 'react-router-dom';
import { ArrowLeft, FileQuestion, LayoutDashboard } from 'lucide-react';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusPill } from '@/components/ui';

export default function NotFoundPage() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-[#0B0E12] px-4 py-12 text-[#F1F5F9]">
      <Card elevated padding="lg" className="w-full max-w-md text-center">
        <CardHeader className="items-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#232B36] bg-[#171D25] text-[#34D399]">
            <FileQuestion className="h-6 w-6" aria-hidden="true" />
          </span>
          <div className="mt-3 flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-[#34D399]">HTTP 404</span>
            <StatusPill status="neutral" label="Route not found" />
          </div>
          <CardTitle className="mt-2 text-xl">Page not found</CardTitle>
          <CardDescription className="leading-relaxed">
            The route you requested does not exist in DocuMind AI, or the document path may have
            moved.
          </CardDescription>
        </CardHeader>

        <CardContent className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Link to="/">
            <Button variant="outline" size="md" leftIcon={<ArrowLeft className="h-4 w-4" />} fullWidth>
              Back to Home
            </Button>
          </Link>
          <Link to="/dashboard">
            <Button
              variant="primary"
              size="md"
              leftIcon={<LayoutDashboard className="h-4 w-4" />}
              fullWidth
            >
              Open Dashboard
            </Button>
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
