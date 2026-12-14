import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const RECIPIENT_CODE_RE = /^[A-Za-z0-9_:-]{4,80}$/;

function resolvePaymentSecretKey() {
  return (
    process.env.PAYMENT_SECRET_KEY?.trim() ||
    process.env.PAYSTACK_SECRET_KEY?.trim() ||
    ''
  );
}

function readCreatorWalletBalanceCents() {
  try {
    const walletPath = path.join(__dirname, 'server', 'creator-wallet.json');
    if (!fs.existsSync(walletPath)) return null;
    const raw = fs.readFileSync(walletPath, 'utf8');
    const wallet = JSON.parse(raw);
    const opening = Number(wallet.openingProtectedCents) || 0;
    const inbound = Number(wallet.totalTransferredFromConnectedCents) || 0;
    const direct = Number(wallet.totalDirectSettlementCents) || 0;
    const reversed = Number(wallet.totalReversedBackCents) || 0;
    const withdrawn = Number(wallet.totalExternalWithdrawnCents) || 0;
    const boosts = Number(wallet.totalBoostSpentCents) || 0;
    const tax = Number(wallet.totalTaxWithheldCents) || 0;
    return Math.max(0, opening + inbound + direct + reversed - withdrawn - boosts - tax);
  } catch {
    return null;
  }
}

function verifyAuthorizedCaller(req) {
  const configuredToken =
    process.env.PAYOUT_SERVER_AUTH_TOKEN?.trim() ||
    process.env.NEWSHUB_DEVELOPER_ADMIN_KEY?.trim() ||
    '';
  if (!configuredToken) {
    return {
      ok: false,
      status: 401,
      message: 'Server payout auth token not configured. Set PAYOUT_SERVER_AUTH_TOKEN before invoking POST /api/withdraw.'
    };
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, message: 'Unauthorized caller. Bearer token required.' };
  }
  const supplied = Buffer.from(authHeader.slice(7).trim(), 'utf8');
  const expected = Buffer.from(configuredToken, 'utf8');
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    return { ok: false, status: 401, message: 'Invalid Bearer authorization token.' };
  }
  return { ok: true, status: 200, message: '' };
}

export function createStandaloneExpressPayoutApp() {
  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Platform-Splash-Screen', 'disabled');
    res.setHeader('X-NH24-Splash-Disabled', 'true');
    res.setHeader('X-NH24-Interstitial-Blocked', 'true');
    res.setHeader('X-NH24-Valid-Json', 'true');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });

  // 3. Webhook endpoint registered before express.json() so raw Buffer bytes feed HMAC-SHA512
  app.post('/webhooks/payout', express.raw({ type: 'application/json', limit: '1mb' }), (req, res) => {
    const secretKey = resolvePaymentSecretKey();
    const signature = req.headers['x-paystack-signature'];
    const rawBody = Buffer.isBuffer(req.body) ? req.body : null;

    if (!secretKey || typeof signature !== 'string' || !rawBody) {
      return res.status(401).json({ status: 'unauthorized', validJson: true });
    }

    const expectedHex = crypto.createHmac('sha512', secretKey).update(rawBody).digest('hex');
    const providedBuf = Buffer.from(signature.trim().toLowerCase(), 'utf8');
    const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'utf8');

    if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
      return res.status(401).json({ status: 'unauthorized', validJson: true });
    }

    let event = null;
    try {
      event = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return res.status(400).json({ status: 'error', message: 'Malformed JSON webhook body.' });
    }

    if (event?.event === 'transfer.success' && typeof event?.data?.reference === 'string') {
      const cleanRef = event.data.reference.replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 64);
      console.log('Payout confirmed:', cleanRef);
    }

    return res.status(200).json({ received: true, validJson: true });
  });

  // Parse incoming JSON payloads for non-webhook routes
  app.use(express.json({ limit: '1mb' }));

  // 1. Health check endpoint (returns genuine HTTP 200 JSON)
  app.get(['/', '/health', '/healthz'], (_req, res) => {
    res.status(200).json({
      status: 'online',
      code: 200,
      message: 'Live payout server is active',
      validJson: true,
      splashScreenDisabled: true,
      endpoints: {
        status: '/',
        withdraw: '/api/withdraw',
        webhook: '/webhooks/payout'
      },
      timestamp: new Date().toISOString()
    });
  });

  // 2. Endpoint to trigger a live Paystack payout transfer
  app.post('/api/withdraw', async (req, res) => {
    const authVerdict = verifyAuthorizedCaller(req);
    if (!authVerdict.ok) {
      return res.status(authVerdict.status).json({
        status: 'unauthorized',
        code: authVerdict.status,
        message: authVerdict.message
      });
    }

    const secretKey = resolvePaymentSecretKey();
    if (!secretKey) {
      return res.status(503).json({
        status: 'error',
        code: 503,
        message: 'Payment gateway secret key is not configured on the server.'
      });
    }

    const { amount, recipientCode, reason } = req.body ?? {};
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0.01) {
      return res.status(400).json({
        status: 'error',
        code: 400,
        message: 'Invalid withdrawal amount. Minimum amount is 0.01.'
      });
    }

    if (typeof recipientCode !== 'string' || !RECIPIENT_CODE_RE.test(recipientCode.trim())) {
      return res.status(400).json({
        status: 'error',
        code: 400,
        message: 'Valid Paystack recipientCode is required.'
      });
    }

    const amountSubunit = Math.round(parsedAmount * 100);
    const availableCents = readCreatorWalletBalanceCents();
    if (availableCents !== null && amountSubunit > availableCents) {
      return res.status(400).json({
        status: 'error',
        code: 400,
        message: `Requested amount exceeds cleared Creator Wallet balance ($${(availableCents / 100).toFixed(2)}).`
      });
    }

    const cleanReason =
      typeof reason === 'string' && reason.trim()
        ? reason.trim().slice(0, 120)
        : 'News Hub 24+ Withdrawal';

    try {
      const response = await fetch('https://api.paystack.co/transfer', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          source: 'balance',
          amount: amountSubunit,
          recipient: recipientCode.trim(),
          reason: cleanReason
        })
      });

      const data = await response.json();

      if (!response.ok) {
        return res.status(response.status).json({ status: 'error', details: data });
      }

      return res.status(200).json({
        status: 'success',
        code: 200,
        transfer: data.data
      });
    } catch (error) {
      return res.status(500).json({
        status: 'error',
        message: error instanceof Error ? error.message : 'Unable to reach payout gateway.'
      });
    }
  });

  app.use((err, _req, res, _next) => {
    const status = typeof err?.status === 'number' ? err.status : 400;
    res.status(status).json({
      status: 'error',
      code: status,
      message: err instanceof Error ? err.message : 'Invalid JSON request.'
    });
  });

  return app;
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const PORT = Number.parseInt((process.env.PAYOUT_SERVER_PORT || process.env.PORT || '3000').trim(), 10) || 3000;
  const HOST = (process.env.HOST || '0.0.0.0').trim() || '0.0.0.0';
  const app = createStandaloneExpressPayoutApp();
  app.listen(PORT, HOST, () => {
    console.log(`Live server running on http://${HOST}:${PORT}`);
  });
}
