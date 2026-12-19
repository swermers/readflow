import { createClient } from '@/utils/supabase/server';
import Link from 'next/link';
import { Clock } from 'lucide-react';
import { notFound } from 'next/navigation';
import IssueActions from './IssueActions';
import HighlightableContent from '@/components/HighlightableContent';
import AISummaryCard from '@/components/AISummaryCard';
import BackNavButton from '@/components/BackNavButton';
import SendToKindleButton from '@/components/SendToKindleButton';

/** Convert plain text to basic HTML with clickable links (used when body_html is empty) */
function textToHtml(text: string): string {
  if (!text) return '';
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const linked = escaped.replace(/(https?:\/\/[^\s)]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
  return `<div style="white-space:pre-wrap">${linked}</div>`;
}

export default async function NewsletterPage({ params }: { params: { id: string } }) {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return notFound();
  }

  const { data: email, error } = await supabase
    .from('issues')
    .select('*, senders(*)')
    .eq('id', params.id)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .single();

  if (error || !email) {
    return notFound();
  }


  return (
    <div className="min-h-screen">

      {/* ─── Top Bar ─── */}
      <div className="sticky top-0 z-10 bg-surface/80 backdrop-blur-md border-b border-line">
        <div className="max-w-reading mx-auto px-6 py-3 flex items-center justify-between">
          <BackNavButton
            label="Back"
            fallbackHref="/"
            className="inline-flex items-center gap-2 text-label uppercase text-ink-faint hover:text-accent transition-colors"
            iconClassName="w-4 h-4"
          />
          <div className="flex items-center gap-4">
            <SendToKindleButton issueId={email.id} compact />
            <span className="text-xs text-ink-faint flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              {new Date(email.received_at).toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </span>
          </div>
        </div>
      </div>

      {/* ─── Article ─── */}
      <article className="max-w-reading mx-auto px-6 md:px-8 py-12">

        {/* Sender */}
        <Link href={`/sender/${email.sender_id}`} className="group inline-flex items-center gap-3 mb-8">
          <div className="w-10 h-10 rounded-full bg-surface-overlay flex items-center justify-center text-lg font-bold text-ink-faint group-hover:bg-accent group-hover:text-white transition-colors">
            {email.senders?.name?.[0] || 'N'}
          </div>
          <div>
            <p className="text-sm font-bold text-ink group-hover:text-accent transition-colors">
              {email.senders?.name}
            </p>
            <p className="text-xs text-ink-faint">{email.senders?.email}</p>
          </div>
        </Link>

        {/* Title */}
        <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-ink leading-[1.15] mb-10">
          {email.subject}
        </h1>

        {/* Divider */}
        <div className="w-16 h-px bg-accent mb-8" />

        <AISummaryCard issueId={email.id} articleText={email.body_text || ""} articleSubject={email.subject || "Newsletter"} />

        {/* Newsletter Content */}
        <HighlightableContent issueId={email.id} bodyHtml={email.body_html || textToHtml(email.body_text)} />

        {/* Footer Actions */}
        <IssueActions
          issueId={email.id}
          currentStatus={email.status}
          senderWebsite={email.senders?.website_url}
        />
      </article>
    </div>
  );
}
