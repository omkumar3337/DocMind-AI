import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatusPill } from '@/components/ui/StatusPill';

interface StubPlaceholderProps {
  title: string;
  route: string;
  description: string;
}

export function StubPlaceholder({ title, route, description }: StubPlaceholderProps) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <CardTitle>{title}</CardTitle>
            <StatusPill status="preview" label="Phase 1 Stub" />
          </div>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <p className="mt-4 font-mono text-xs text-[#94A3B8]">Route: {route}</p>
      </Card>
    </div>
  );
}
