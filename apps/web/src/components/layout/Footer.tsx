import { Link } from 'react-router-dom';
import { FileText } from 'lucide-react';

export function Footer() {
  return (
    <footer className="border-t border-[#232B36] bg-[#0B0E12]">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F1F5F9]">
            <FileText className="h-4 w-4 text-[#34D399]" />
            <span>DocuMind AI</span>
          </div>
          <p className="text-xs text-[#94A3B8]">
            Lightweight AI document intelligence workspace · Phase 1 UI Foundation · MIT License
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#94A3B8]">
          <Link to="/dashboard" className="hover:text-[#F1F5F9] dm-transition">
            Workspace
          </Link>
          <Link to="/login" className="hover:text-[#F1F5F9] dm-transition">
            Sign in
          </Link>
          <Link to="/privacy" className="hover:text-[#F1F5F9] dm-transition">
            Privacy
          </Link>
          <Link to="/terms" className="hover:text-[#F1F5F9] dm-transition">
            Terms
          </Link>
        </div>
      </div>
    </footer>
  );
}
