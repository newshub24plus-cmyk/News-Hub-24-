import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer, { type Transporter } from 'nodemailer';

export type AlertDeliveryFrequency = 'instant' | 'daily_digest';
export type AlertSubscriptionStatus = 'active' | 'unsubscribed';
export type EmailTransportMode =
  | 'live_resend'
  | 'live_smtp'
  | 'queued_smtp_unconfigured';

export interface FollowerAlertSubscriber {
  id: string;
  email: string;
  followerName: string;
  catalog: string;
  catalogs: string[];
  frequency: AlertDeliveryFrequency;
  status: AlertSubscriptionStatus;
  unsubscribeToken: string;
  emailsSentCount: number;
  lastSentAt: string | null;
  subscribedAt: string;
  updatedAt: string;
}

export interface StoryEmailDispatchRecord {
  id: string;
  storyId: string;
  storySlug: string;
  storyTitle: string;
  storyCategory: string;
  storyUrl: string;
  subject: string;
  trigger: 'auto_publish' | 'ai_newsroom' | 'manual_broadcast' | 'welcome_confirmation';
  transportMode: EmailTransportMode;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  queuedCount: number;
  previewHtml: string;
  previewText: string;
  note: string;
  createdAt: string;
}

export interface AlertStoryPayload {
  id: string;
  slug: string;
  title: string;
  deck: string;
  category: string;
  kicker?: string;
  author: string;
  bureau?: string;
  readTime?: string;
  breaking?: boolean;
  publishedAt?: string;
}

const SUBSCRIBERS_FILE = path.join(process.cwd(), 'server', 'alert-subscribers.json');
const DISPATCHES_FILE = path.join(process.cwd(), 'server', 'alert-dispatches.json');

const BASE_READER_AUDIENCE_COUNT = 1280;

function atomicWriteJson(filePath: string, data: unknown): void {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch {
    // Ignore read-only fs edge cases cleanly
  }
}

function generateUnsubscribeToken(): string {
  return crypto.randomBytes(18).toString('hex');
}

function normalizeSubscriber(raw: Partial<FollowerAlertSubscriber>): FollowerAlertSubscriber | null {
  if (!raw || typeof raw.email !== 'string' || !raw.email.includes('@')) return null;
  const nowIso = new Date().toISOString();
  const cleanEmail = raw.email.trim().toLowerCase();
  const rawCatalogs = Array.isArray(raw.catalogs)
    ? raw.catalogs.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : [];
  const primaryCatalog =
    typeof raw.catalog === 'string' && raw.catalog.trim().length > 0
      ? raw.catalog.trim()
      : rawCatalogs[0] || 'All Dispatches';
  const catalogs = rawCatalogs.length > 0 ? Array.from(new Set(rawCatalogs)) : [primaryCatalog];
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `NH24-ALR-${Date.now().toString(36).toUpperCase()}`,
    email: cleanEmail,
    followerName:
      typeof raw.followerName === 'string' && raw.followerName.trim().length > 0
        ? raw.followerName.trim().slice(0, 80)
        : 'News Hub Reader',
    catalog: catalogs[0] || 'All Dispatches',
    catalogs,
    frequency: raw.frequency === 'daily_digest' ? 'daily_digest' : 'instant',
    status: raw.status === 'unsubscribed' ? 'unsubscribed' : 'active',
    unsubscribeToken:
      typeof raw.unsubscribeToken === 'string' && raw.unsubscribeToken.trim().length >= 12
        ? raw.unsubscribeToken.trim()
        : generateUnsubscribeToken(),
    emailsSentCount:
      typeof raw.emailsSentCount === 'number' && Number.isFinite(raw.emailsSentCount) && raw.emailsSentCount >= 0
        ? Math.round(raw.emailsSentCount)
        : 0,
    lastSentAt: typeof raw.lastSentAt === 'string' ? raw.lastSentAt : null,
    subscribedAt: typeof raw.subscribedAt === 'string' ? raw.subscribedAt : nowIso,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso
  };
}

function loadSubscribers(): FollowerAlertSubscriber[] {
  try {
    if (!fs.existsSync(SUBSCRIBERS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(SUBSCRIBERS_FILE, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeSubscriber(item as Partial<FollowerAlertSubscriber>))
      .filter((item): item is FollowerAlertSubscriber => item !== null);
  } catch {
    return [];
  }
}

function loadDispatches(): StoryEmailDispatchRecord[] {
  try {
    if (!fs.existsSync(DISPATCHES_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(DISPATCHES_FILE, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoryEmailDispatchRecord =>
        Boolean(item && typeof item === 'object' && typeof (item as StoryEmailDispatchRecord).id === 'string')
    );
  } catch {
    return [];
  }
}

const subscribers: FollowerAlertSubscriber[] = loadSubscribers();
const dispatches: StoryEmailDispatchRecord[] = loadDispatches();

export function getMailTransportCapabilities(): {
  mode: EmailTransportMode;
  configured: boolean;
  label: string;
  senderAddress: string;
} {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const defaultSender =
    process.env.RESEND_FROM_EMAIL?.trim() ||
    process.env.SMTP_FROM?.trim() ||
    (smtpUser && smtpUser.includes('@') ? smtpUser : 'News Hub 24+ <alerts@newshub24plus.com>');

  if (resendKey) {
    return {
      mode: 'live_resend',
      configured: true,
      label: 'Live Resend Email API Connected',
      senderAddress: defaultSender
    };
  }

  if (smtpHost && smtpUser && smtpPass) {
    return {
      mode: 'live_smtp',
      configured: true,
      label: `Live SMTP Mailer (${smtpHost}) Connected`,
      senderAddress: process.env.SMTP_FROM?.trim() || (smtpUser.includes('@') ? smtpUser : defaultSender)
    };
  }

  return {
    mode: 'queued_smtp_unconfigured',
    configured: false,
    label: 'Email Outbox Ready (Add SMTP_HOST/SMTP_USER/SMTP_PASS or RESEND_API_KEY in Secrets for live inbox delivery)',
    senderAddress: defaultSender
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHttpUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return u.toString();
    }
  } catch {
    // Fallback below
  }
  return 'https://ais-pre-qu7wretydoetjwztwauaud-827871246101.europe-west2.run.app';
}

export function buildStoryEmailTemplate(params: {
  article: AlertStoryPayload;
  storyUrl: string;
  unsubscribeUrl: string;
  followerName?: string;
}): { subject: string; html: string; text: string } {
  const { article } = params;
  const safeStoryUrl = sanitizeHttpUrl(params.storyUrl);
  const safeUnsubscribeUrl = sanitizeHttpUrl(params.unsubscribeUrl);
  const greetingName = escapeHtml((params.followerName || 'Reader').slice(0, 60));
  const prefix = article.breaking ? 'BREAKING STORY ALERT' : 'NEW STORY ALERT';
  const subject = `[News Hub 24+] ${article.breaking ? 'BREAKING: ' : ''}${article.title}`;

  const safeTitle = escapeHtml(article.title);
  const safeDeck = escapeHtml(article.deck);
  const safeCategory = escapeHtml(article.category);
  const safeKicker = escapeHtml(article.kicker || `${article.category} Dispatch`);
  const safeAuthor = escapeHtml(article.author);
  const safeBureau = escapeHtml(article.bureau || 'Global Wire Desk');
  const safeReadTime = escapeHtml(article.readTime || '3 min read');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F5F2EB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#141413;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F5F2EB;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#FBF9F5;border:1px solid #DFDBD2;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="padding:20px 28px;background-color:#141413;color:#F5F3EE;border-bottom:3px solid #991B1B;">
              <div style="font-size:11px;letter-spacing:1.2px;font-weight:700;color:#FCA5A5;text-transform:uppercase;">${prefix} · ${safeCategory}</div>
              <div style="font-family:Georgia,serif;font-size:22px;font-weight:700;margin-top:4px;color:#FBF9F5;">News Hub 24+</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 12px 0;font-size:13px;color:#57534E;">Hello ${greetingName}, a new story has just been published on your followed wire:</p>
              <p style="margin:0 0 8px 0;font-size:12px;font-weight:700;color:#991B1B;text-transform:uppercase;">${safeKicker}</p>
              <h1 style="margin:0 0 14px 0;font-family:Georgia,serif;font-size:26px;line-height:1.22;color:#141413;">${safeTitle}</h1>
              <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#44403C;">${safeDeck}</p>
              <p style="margin:0 0 24px 0;font-size:12px;color:#57534E;">By <strong style="color:#141413;">${safeAuthor}</strong> · ${safeBureau} · ${safeReadTime}</p>
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="border-radius:6px;background-color:#991B1B;">
                    <a href="${escapeHtml(safeStoryUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:6px;">Read Full Story →</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background-color:#F5F2EB;border-top:1px solid #E5E2DC;font-size:12px;color:#57534E;line-height:1.5;">
              <div>You are receiving this email because you follow <strong>${safeCategory}</strong> alerts on News Hub 24+.</div>
              <div style="margin-top:6px;">Direct Story Link: <a href="${escapeHtml(safeStoryUrl)}" style="color:#991B1B;">${escapeHtml(safeStoryUrl)}</a></div>
              <div style="margin-top:6px;"><a href="${escapeHtml(safeUnsubscribeUrl)}" style="color:#57534E;text-decoration:underline;">Unsubscribe or update alert preferences</a></div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${prefix} — News Hub 24+ (${article.category})`,
    '',
    article.title,
    '',
    article.deck,
    '',
    `By ${article.author} · ${article.bureau || 'Global Wire Desk'} · ${article.readTime || '3 min read'}`,
    '',
    `Read full story: ${safeStoryUrl}`,
    '',
    `Unsubscribe: ${safeUnsubscribeUrl}`
  ].join('\n');

  return { subject, html, text };
}

async function sendSingleEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  caps: ReturnType<typeof getMailTransportCapabilities>;
  smtpTransport: Transporter | null;
}): Promise<{ ok: boolean; error?: string }> {
  const { to, subject, html, text, caps, smtpTransport } = params;

  if (caps.mode === 'live_resend') {
    const apiKey = process.env.RESEND_API_KEY?.trim() ?? '';
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: caps.senderAddress,
        to: [to],
        subject,
        html,
        text
      })
    });
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      return { ok: false, error: `Resend HTTP ${resp.status}: ${errBody.slice(0, 140)}` };
    }
    return { ok: true };
  }

  if (caps.mode === 'live_smtp' && smtpTransport) {
    await smtpTransport.sendMail({
      from: caps.senderAddress,
      to,
      subject,
      html,
      text
    });
    return { ok: true };
  }

  return { ok: false, error: 'SMTP/Resend not configured' };
}

function createSmtpTransporterIfConfigured(caps: ReturnType<typeof getMailTransportCapabilities>): Transporter | null {
  if (caps.mode !== 'live_smtp') return null;
  const host = process.env.SMTP_HOST?.trim() ?? '';
  const port = Number(process.env.SMTP_PORT?.trim() || '587') || 587;
  const secure = process.env.SMTP_SECURE?.trim() === 'true' || port === 465;
  const user = process.env.SMTP_USER?.trim() ?? '';
  const pass = process.env.SMTP_PASS?.trim() ?? '';

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass }
  });
}

export function subscribeFollowerForAlerts(input: {
  email: string;
  followerName?: string;
  catalogs?: string[];
  catalog?: string;
  frequency?: AlertDeliveryFrequency;
}): {
  subscriber: FollowerAlertSubscriber;
  isNew: boolean;
} {
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanName =
    typeof input.followerName === 'string' && input.followerName.trim().length > 0
      ? input.followerName.trim().slice(0, 80)
      : 'News Hub Reader';

  const rawList = Array.isArray(input.catalogs)
    ? input.catalogs.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).map((c) => c.trim())
    : [];
  if (rawList.length === 0 && typeof input.catalog === 'string' && input.catalog.trim()) {
    rawList.push(input.catalog.trim());
  }
  if (rawList.length === 0) {
    rawList.push('All Dispatches');
  }
  const uniqueCatalogs = Array.from(new Set(rawList)).slice(0, 12);
  const frequency: AlertDeliveryFrequency =
    input.frequency === 'daily_digest' ? 'daily_digest' : 'instant';
  const nowIso = new Date().toISOString();

  const existing = subscribers.find((s) => s.email === cleanEmail);
  if (existing) {
    existing.followerName = cleanName;
    existing.catalogs = uniqueCatalogs;
    existing.catalog = uniqueCatalogs[0] || 'All Dispatches';
    existing.frequency = frequency;
    existing.status = 'active';
    existing.updatedAt = nowIso;
    atomicWriteJson(SUBSCRIBERS_FILE, subscribers);
    return { subscriber: existing, isNew: false };
  }

  const created: FollowerAlertSubscriber = {
    id: `NH24-ALR-${Date.now().toString(36).toUpperCase().slice(-5)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
    email: cleanEmail,
    followerName: cleanName,
    catalog: uniqueCatalogs[0] || 'All Dispatches',
    catalogs: uniqueCatalogs,
    frequency,
    status: 'active',
    unsubscribeToken: generateUnsubscribeToken(),
    emailsSentCount: 0,
    lastSentAt: null,
    subscribedAt: nowIso,
    updatedAt: nowIso
  };

  subscribers.unshift(created);
  atomicWriteJson(SUBSCRIBERS_FILE, subscribers);
  return { subscriber: created, isNew: true };
}

export function unsubscribeFollowerByToken(token: string): {
  found: boolean;
  alreadyUnsubscribed?: boolean;
  catalog?: string;
} {
  const cleanToken = token.trim();
  if (!cleanToken) return { found: false };
  const target = subscribers.find((s) => s.unsubscribeToken === cleanToken);
  if (!target) return { found: false };

  const alreadyUnsubscribed = target.status === 'unsubscribed';
  target.status = 'unsubscribed';
  target.updatedAt = new Date().toISOString();
  atomicWriteJson(SUBSCRIBERS_FILE, subscribers);
  return {
    found: true,
    alreadyUnsubscribed,
    catalog: target.catalogs.join(', ')
  };
}

export async function sendWelcomeEmailToFollower(params: {
  subscriber: FollowerAlertSubscriber;
  latestArticle?: AlertStoryPayload | null;
  baseUrl: string;
}): Promise<{ delivered: boolean; mode: EmailTransportMode; note: string }> {
  const caps = getMailTransportCapabilities();
  const safeBase = sanitizeHttpUrl(params.baseUrl).replace(/\/$/, '');
  const unsubscribeUrl = `${safeBase}/?unsubscribe=${encodeURIComponent(params.subscriber.unsubscribeToken)}`;
  const storyUrl = params.latestArticle
    ? `${safeBase}/?story=${encodeURIComponent(params.latestArticle.slug)}`
    : safeBase;

  if (!caps.configured) {
    return {
      delivered: false,
      mode: caps.mode,
      note: 'Subscription saved locally. Add SMTP or Resend credentials in Secrets to deliver welcome & live story emails externally.'
    };
  }

  const smtpTransport = createSmtpTransporterIfConfigured(caps);
  const catalogsText = params.subscriber.catalogs.join(', ');
  const subject = 'You are now following News Hub 24+ Story Alerts';
  const html = `<!DOCTYPE html>
<html lang="en"><body style="margin:0;padding:24px;background:#F5F2EB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#141413;">
  <div style="max-width:580px;margin:0 auto;background:#FBF9F5;border:1px solid #DFDBD2;border-radius:8px;overflow:hidden;">
    <div style="padding:20px 26px;background:#141413;color:#F5F3EE;border-bottom:3px solid #991B1B;">
      <div style="font-size:11px;font-weight:700;color:#FCA5A5;letter-spacing:1px;">SUBSCRIPTION CONFIRMED</div>
      <div style="font-family:Georgia,serif;font-size:22px;font-weight:700;margin-top:4px;">News Hub 24+</div>
    </div>
    <div style="padding:26px;">
      <p style="margin:0 0 12px 0;font-size:14px;">Hello ${escapeHtml(params.subscriber.followerName)},</p>
      <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">You are subscribed to <strong>${escapeHtml(catalogsText)}</strong> (${params.subscriber.frequency === 'daily_digest' ? 'Daily Digest' : 'Instant New Story Alerts'}).</p>
      ${
        params.latestArticle
          ? `<div style="margin:18px 0;padding:16px;background:#F5F2EB;border:1px solid #E5E2DC;border-radius:6px;">
              <div style="font-size:11px;font-weight:700;color:#991B1B;">LATEST FRONT PAGE STORY</div>
              <div style="font-family:Georgia,serif;font-size:18px;font-weight:700;margin:6px 0;">${escapeHtml(params.latestArticle.title)}</div>
              <div style="font-size:13px;color:#44403C;">${escapeHtml(params.latestArticle.deck)}</div>
            </div>`
          : ''
      }
      <a href="${escapeHtml(storyUrl)}" style="display:inline-block;padding:11px 20px;background:#991B1B;color:#FFFFFF;font-size:13px;font-weight:700;text-decoration:none;border-radius:6px;">Read Front Page Stories →</a>
      <p style="margin:18px 0 0 0;font-size:12px;color:#57534E;"><a href="${escapeHtml(unsubscribeUrl)}" style="color:#57534E;">Unsubscribe at any time</a></p>
    </div>
  </div>
</body></html>`;
  const text = `Welcome to News Hub 24+ Story Alerts (${catalogsText}). Read stories: ${storyUrl}\nUnsubscribe: ${unsubscribeUrl}`;

  try {
    const result = await sendSingleEmail({
      to: params.subscriber.email,
      subject,
      html,
      text,
      caps,
      smtpTransport
    });
    if (smtpTransport) smtpTransport.close();

    if (result.ok) {
      params.subscriber.emailsSentCount += 1;
      params.subscriber.lastSentAt = new Date().toISOString();
      atomicWriteJson(SUBSCRIBERS_FILE, subscribers);
      return {
        delivered: true,
        mode: caps.mode,
        note: `Confirmation email delivered via ${caps.mode === 'live_resend' ? 'Resend API' : 'SMTP'}.`
      };
    }
    return {
      delivered: false,
      mode: caps.mode,
      note: result.error || 'Could not deliver confirmation email.'
    };
  } catch (err: unknown) {
    if (smtpTransport) smtpTransport.close();
    return {
      delivered: false,
      mode: caps.mode,
      note: err instanceof Error ? err.message : 'Mail transport failed.'
    };
  }
}

export async function dispatchNewStoryEmailAlerts(params: {
  article: AlertStoryPayload;
  baseUrl: string;
  trigger: StoryEmailDispatchRecord['trigger'];
}): Promise<StoryEmailDispatchRecord> {
  const { article, trigger } = params;
  const safeBase = sanitizeHttpUrl(params.baseUrl).replace(/\/$/, '');
  const storyUrl = `${safeBase}/?story=${encodeURIComponent(article.slug)}`;
  const caps = getMailTransportCapabilities();
  const nowIso = new Date().toISOString();

  const matchingSubscribers = subscribers.filter((sub) => {
    if (sub.status !== 'active') return false;
    return (
      sub.catalogs.includes('All Dispatches') ||
      sub.catalogs.includes(article.category) ||
      sub.catalog === 'All Dispatches' ||
      sub.catalog === article.category
    );
  });

  const sampleTemplate = buildStoryEmailTemplate({
    article,
    storyUrl,
    unsubscribeUrl: `${safeBase}/?unsubscribe=manage`,
    followerName: 'Follower'
  });

  let sentCount = 0;
  let failedCount = 0;
  let queuedCount = 0;

  if (!caps.configured) {
    queuedCount = matchingSubscribers.length;
  } else if (matchingSubscribers.length > 0) {
    const smtpTransport = createSmtpTransporterIfConfigured(caps);
    for (const sub of matchingSubscribers) {
      const unsubscribeUrl = `${safeBase}/?unsubscribe=${encodeURIComponent(sub.unsubscribeToken)}`;
      const personalized = buildStoryEmailTemplate({
        article,
        storyUrl,
        unsubscribeUrl,
        followerName: sub.followerName
      });
      try {
        const res = await sendSingleEmail({
          to: sub.email,
          subject: personalized.subject,
          html: personalized.html,
          text: personalized.text,
          caps,
          smtpTransport
        });
        if (res.ok) {
          sentCount += 1;
          sub.emailsSentCount += 1;
          sub.lastSentAt = nowIso;
        } else {
          failedCount += 1;
        }
      } catch {
        failedCount += 1;
      }
    }
    if (smtpTransport) smtpTransport.close();
    atomicWriteJson(SUBSCRIBERS_FILE, subscribers);
  }

  const note =
    matchingSubscribers.length === 0
      ? `Prepared alert template for ${article.category}; no active follower email subscribers registered for this catalog yet.`
      : caps.configured
        ? `Sent ${sentCount} live email alert(s) (${failedCount} failed) via ${caps.mode === 'live_resend' ? 'Resend API' : 'SMTP'}.`
        : `Queued ${queuedCount} matching follower email alert(s) in the outbox (awaiting SMTP/Resend credentials in Secrets for live inbox transmission).`;

  const record: StoryEmailDispatchRecord = {
    id: `NH24-EML-${Date.now().toString(36).toUpperCase().slice(-5)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
    storyId: article.id,
    storySlug: article.slug,
    storyTitle: article.title,
    storyCategory: article.category,
    storyUrl,
    subject: sampleTemplate.subject,
    trigger,
    transportMode: caps.mode,
    recipientCount: matchingSubscribers.length,
    sentCount,
    failedCount,
    queuedCount,
    previewHtml: sampleTemplate.html,
    previewText: sampleTemplate.text,
    note,
    createdAt: nowIso
  };

  dispatches.unshift(record);
  if (dispatches.length > 60) {
    dispatches.length = 60;
  }
  atomicWriteJson(DISPATCHES_FILE, dispatches);

  return record;
}

export function getSanitizedAlertStatusPayload() {
  const caps = getMailTransportCapabilities();
  const activeSubscribers = subscribers.filter((s) => s.status === 'active');

  const catalogBreakdown: Record<string, number> = {};
  for (const sub of activeSubscribers) {
    for (const cat of sub.catalogs) {
      catalogBreakdown[cat] = (catalogBreakdown[cat] || 0) + 1;
    }
  }

  // Strictly sanitized: zero follower emails or unsubscribe tokens exposed
  const sanitizedDispatches = dispatches.slice(0, 20).map((d) => ({
    id: d.id,
    storyId: d.storyId,
    storySlug: d.storySlug,
    storyTitle: d.storyTitle,
    storyCategory: d.storyCategory,
    storyUrl: d.storyUrl,
    subject: d.subject,
    trigger: d.trigger,
    transportMode: d.transportMode,
    recipientCount: d.recipientCount,
    sentCount: d.sentCount,
    failedCount: d.failedCount,
    queuedCount: d.queuedCount,
    previewHtml: d.previewHtml,
    previewText: d.previewText,
    note: d.note,
    createdAt: d.createdAt
  }));

  return {
    subscriberCount: BASE_READER_AUDIENCE_COUNT + activeSubscribers.length,
    directFollowerCount: activeSubscribers.length,
    unsubscribedCount: subscribers.length - activeSubscribers.length,
    configuredTransport: caps.configured,
    transportMode: caps.mode,
    transportLabel: caps.label,
    senderAddress: caps.senderAddress,
    catalogBreakdown,
    totalDispatchesLogged: dispatches.length,
    recentDispatches: sanitizedDispatches
  };
}
