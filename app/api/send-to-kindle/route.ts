import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';
import { buildIssueEpub, sanitizeFilename } from '@/utils/epub';

const MAX_ATTACHMENT_BYTES = 40 * 1024 * 1024; // 40 MB safety cap for email delivery

function getFromAddress(): string {
  return process.env.RESEND_FROM_EMAIL || 'digest@readflow.app';
}

/**
 * GET /api/send-to-kindle
 * Returns the user's saved Kindle email and ReadFlow's outgoing sender address
 * so Settings can show the exact address to whitelist in Amazon.
 */
export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let db: ReturnType<typeof createAdminClient> | Awaited<ReturnType<typeof createClient>>;
  try {
    db = createAdminClient();
  } catch {
    db = supabase;
  }

  const { data } = await db
    .from('profile_preferences')
    .select('kindle_email')
    .eq('user_id', user.id)
    .maybeSingle<{ kindle_email: string | null }>();

  return NextResponse.json({
    kindleEmail: data?.kindle_email || null,
    fromAddress: getFromAddress(),
  });
}

/**
 * POST /api/send-to-kindle
 * Sends either a newsletter issue (converted to EPUB 3) or an ebook (EPUB/PDF)
 * to the authenticated user's saved Kindle email via Resend.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { issueId?: string; ebookId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const issueId = typeof body.issueId === 'string' && body.issueId.trim() ? body.issueId.trim() : null;
  const ebookId = typeof body.ebookId === 'string' && body.ebookId.trim() ? body.ebookId.trim() : null;

  if ((!issueId && !ebookId) || (issueId && ebookId)) {
    return NextResponse.json(
      { error: 'Provide either issueId or ebookId.' },
      { status: 400 }
    );
  }

  let db: ReturnType<typeof createAdminClient> | Awaited<ReturnType<typeof createClient>>;
  try {
    db = createAdminClient();
  } catch {
    db = supabase;
  }

  const { data: prefs } = await db
    .from('profile_preferences')
    .select('kindle_email')
    .eq('user_id', user.id)
    .maybeSingle<{ kindle_email: string | null }>();

  const kindleEmail = prefs?.kindle_email?.trim() || '';
  if (!kindleEmail) {
    return NextResponse.json(
      {
        error: 'No Kindle email saved yet. Add your Kindle email in Settings first.',
        code: 'MISSING_KINDLE_EMAIL',
      },
      { status: 400 }
    );
  }

  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) {
    return NextResponse.json(
      { error: 'Email delivery is not configured on this server (missing RESEND_API_KEY).' },
      { status: 500 }
    );
  }

  const resend = new Resend(resendKey);
  const fromAddress = getFromAddress();

  if (issueId) {
    const { data: issue, error: issueError } = await supabase
      .from('issues')
      .select('id, subject, body_html, body_text, received_at, senders(name, email)')
      .eq('id', issueId)
      .eq('user_id', user.id)
      .is('deleted_at', null)
      .single();

    if (issueError || !issue) {
      return NextResponse.json({ error: 'Issue not found' }, { status: 404 });
    }

    const senderRecord = Array.isArray(issue.senders) ? issue.senders[0] : issue.senders;
    const author = senderRecord?.name || senderRecord?.email || 'ReadFlow';
    const title = issue.subject || 'ReadFlow Article';
    const filename = sanitizeFilename(title, 'epub');

    const epubBuffer = buildIssueEpub({
      title,
      author,
      date: issue.received_at,
      htmlContent: issue.body_html,
      textContent: issue.body_text,
      identifier: `urn:readflow:issue:${issue.id}`,
    });

    if (epubBuffer.length > MAX_ATTACHMENT_BYTES) {
      return NextResponse.json(
        { error: 'This issue is too large to send by email.' },
        { status: 400 }
      );
    }

    const { error: sendError } = await resend.emails.send({
      from: `Readflow <${fromAddress}>`,
      to: kindleEmail,
      subject: title,
      text: `Sent from ReadFlow: ${title}`,
      attachments: [
        {
          filename,
          content: epubBuffer,
          contentType: 'application/epub+zip',
        },
      ],
    });

    if (sendError) {
      console.error('[Send to Kindle] Resend issue send error:', sendError);
      return NextResponse.json(
        { error: sendError.message || 'Failed to send to Kindle' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      sent: true,
      to: kindleEmail,
      filename,
    });
  }

  // Otherwise send an ebook from Supabase Storage
  const { data: ebook, error: ebookError } = await supabase
    .from('ebooks')
    .select('id, title, author, file_path, file_name, file_type')
    .eq('id', ebookId!)
    .eq('user_id', user.id)
    .single();

  if (ebookError || !ebook) {
    return NextResponse.json({ error: 'Ebook not found' }, { status: 404 });
  }

  const { data: fileData, error: downloadError } = await supabase.storage
    .from('ebooks')
    .download(ebook.file_path);

  if (downloadError || !fileData) {
    return NextResponse.json({ error: 'Ebook file not found in storage' }, { status: 404 });
  }

  const fileBuffer = Buffer.from(await fileData.arrayBuffer());
  if (fileBuffer.length > MAX_ATTACHMENT_BYTES) {
    return NextResponse.json(
      { error: 'This ebook exceeds the 40 MB email attachment limit for Send to Kindle.' },
      { status: 400 }
    );
  }

  const ext = ebook.file_type === 'pdf' ? 'pdf' : 'epub';
  const filename = sanitizeFilename(ebook.title || ebook.file_name || 'ReadFlow Book', ext);
  const contentType = ext === 'pdf' ? 'application/pdf' : 'application/epub+zip';

  const { error: sendError } = await resend.emails.send({
    from: `Readflow <${fromAddress}>`,
    to: kindleEmail,
    subject: ebook.title || 'ReadFlow Book',
    text: `Sent from ReadFlow: ${ebook.title || filename}`,
    attachments: [
      {
        filename,
        content: fileBuffer,
        contentType,
      },
    ],
  });

  if (sendError) {
    console.error('[Send to Kindle] Resend ebook send error:', sendError);
    return NextResponse.json(
      { error: sendError.message || 'Failed to send to Kindle' },
      { status: 502 }
    );
  }

  return NextResponse.json({
    sent: true,
    to: kindleEmail,
    filename,
  });
}
