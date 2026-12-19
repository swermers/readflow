'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Tablet, Loader2, Check, Settings } from 'lucide-react';
import { triggerToast } from '@/components/Toast';

interface SendToKindleButtonProps {
  issueId?: string;
  ebookId?: string;
  compact?: boolean;
  className?: string;
}

export default function SendToKindleButton({
  issueId,
  ebookId,
  compact = false,
  className = '',
}: SendToKindleButtonProps) {
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'missing_email'>('idle');

  const handleSend = async () => {
    if (status === 'sending') return;
    setStatus('sending');

    try {
      const res = await fetch('/api/send-to-kindle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(issueId ? { issueId } : { ebookId }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        if (data?.code === 'MISSING_KINDLE_EMAIL') {
          setStatus('missing_email');
          triggerToast('Add your Kindle email in Settings first');
          return;
        }
        setStatus('idle');
        triggerToast(data?.error || 'Could not send to Kindle');
        return;
      }

      setStatus('sent');
      triggerToast(data?.to ? `Sent to ${data.to}` : 'Sent to Kindle');
      setTimeout(() => {
        setStatus((prev) => (prev === 'sent' ? 'idle' : prev));
      }, 4000);
    } catch {
      setStatus('idle');
      triggerToast('Could not send to Kindle');
    }
  };

  if (status === 'missing_email') {
    return (
      <Link
        href="/settings#kindle"
        className={`inline-flex items-center gap-1.5 text-label uppercase text-accent hover:text-ink transition-colors ${className}`}
        title="Add your Kindle email in Settings"
      >
        <Settings className="h-3.5 w-3.5" />
        <span>{compact ? 'Kindle Setup' : 'Set Kindle Email'}</span>
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={handleSend}
      disabled={status === 'sending'}
      title="Send to Kindle"
      className={`inline-flex items-center gap-1.5 text-label uppercase transition-colors disabled:opacity-50 ${
        status === 'sent'
          ? 'text-green-600 dark:text-green-400'
          : 'text-ink-faint hover:text-ink'
      } ${className}`}
    >
      {status === 'sending' ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : status === 'sent' ? (
        <Check className="h-4 w-4" />
      ) : (
        <Tablet className="h-4 w-4" />
      )}
      <span>
        {status === 'sending'
          ? 'Sending...'
          : status === 'sent'
            ? 'Sent to Kindle'
            : compact
              ? 'Kindle'
              : 'Send to Kindle'}
      </span>
    </button>
  );
}
