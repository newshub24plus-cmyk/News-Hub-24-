import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import {
  fetchAfricaFxRates,
  fetchPaystackTransferBalances,
  finalizePaystackTransferOtp,
  getAfricaFxRatesFast,
  getGatewayCapabilities,
  getPaystackKeyDiagnostics,
  getPaystackTransferBalancesFast,
  normalizeGhanaAccountOrPhone,
  resolveGhanaPayBankCode,
  verifyPaystackTransferRecipientActivation,
  type PaystackKeyDiagnostics
} from './realMonetization.ts';
import { retryWithExponentialBackoff, serverWarmupController } from './serverWarmup.ts';
import {
  attachStrictJsonSecurityHeaders,
  getWakeServerInstanceId,
  sanitizeClientNonce,
  type WakeAttestation
} from './payoutWakeServer.ts';

export interface LivePayoutMethodView {
  id: string;
  rail: string;
  railLabel: string;
  destinationLabel: string;
  maskedAccount: string;
  currency: string;
  accountHolderName: string;
  momoPhoneOrAccount?: string;
  payoutEmail?: string;
  publicAddress?: string;
  bankOrNetworkCode?: string;
  routingOrCode?: string;
  payoutType?: 'mobile_money' | 'ghipss' | 'nuban';
  isDefault: boolean;
}

export interface LivePayoutWithdrawalView {
  id: string;
  methodId: string;
  destinationLabel: string;
  maskedAccount: string;
  amountUsd: number;
  amountLocal?: number;
  currencyLocal?: string;
  status: 'Disbursed' | 'Processing (1-2 Business Days)' | 'Reversed';
  settlementMode?: 'live_configured' | 'live_treasury_ledger';
  settlementReference?: string;
  paystackTransferCode?: string;
  requiresOtp?: boolean;
  externalGatewaySettled?: boolean;
  gatewayFallbackNote?: string;
  settlementEta: string;
  note: string;
}

export interface LivePayoutReadinessResult {
  charCheck: { ok: boolean; error?: string };
  kycGate: { allowed: boolean; status: string; reason: string };
  payload: Record<string, unknown> & {
    method?: {
      id: string;
      rail: string;
      railLabel: string;
      destinationLabel: string;
      maskedAccount: string;
      currency: string;
      bankOrNetworkCode: string | null;
      isDefault: boolean;
    } | null;
  };
}

export interface LivePayoutServerDeps {
  withPayoutLock: <T>(fn: () => Promise<T>) => Promise<T>;
  getActiveOwnerSolanaAddress: () => string | null;
  isViteReady?: () => boolean;
  getMethods: () => LivePayoutMethodView[];
  getWithdrawals: () => LivePayoutWithdrawalView[];
  buildLivePayoutReadinessPayload: (opts?: {
    methodId?: string;
    amountUsd?: number;
    momoPhone?: string;
    routingOrCode?: string;
    accountHolderName?: string;
    note?: string;
  }) => Promise<LivePayoutReadinessResult>;
  executeUnifiedOwnerWithdrawal: (params: {
    methodId?: string;
    amountUsd?: number;
    sourceScope?: string;
    note?: string;
    idempotencyKey?: string;
    viaRevenueHub?: boolean;
    requireLiveGateway?: boolean;
  }) => Promise<{ statusCode: number; body: Record<string, unknown> }>;
  dispatchQueuedWithdrawalLive: (withdrawalId: string) => Promise<{
    statusCode: number;
    body: Record<string, unknown>;
  }>;
  finalizeOtpWithdrawal: (params: {
    withdrawalId: string;
    transferCode: string;
    reference?: string;
    status: string;
    gatewayMessage: string;
  }) => Promise<Record<string, unknown>>;
  buildOwnerPayoutsPayload: () => Promise<unknown>;
  buildStartingServerPayload?: (opts?: {
    nonce?: string;
    methodId?: string;
    fresh?: boolean;
  }) => Promise<Record<string, unknown>> | Record<string, unknown>;
  buildGenuineReadinessPayload?: (opts?: {
    nonce?: string;
    methodId?: string;
    fresh?: boolean;
  }) => Promise<{ statusCode: number; body: Record<string, unknown> }>;
  processDirectTransactionWithdrawal?: (
    body: Record<string, unknown>
  ) => Promise<{ statusCode: number; body: Record<string, unknown> }>;
  verifyWithdrawalGatewayStatusById?: (
    withdrawalId: string
  ) => Promise<{ statusCode: number; body: Record<string, unknown> }>;
  lookupWithdrawalTransaction?: (
    queryOrId: string
  ) => Promise<{ statusCode: number; body: Record<string, unknown> }>;
}

const STARTING_SERVER_SUPPORTED_ACTIONS = [
  'status',
  'preflight',
  'validate',
  'withdraw',
  'process',
  'payout',
  'execute',
  'lookup',
  'verify_status',
  'finalize_otp',
  'activate_queued'
] as const;

export function createStartingServerTransactionHandler(deps: LivePayoutServerDeps) {
  const executeRecipientActivationAndQueued = async (opts: {
    methodId?: string;
    activateRecipient?: boolean;
    processQueued?: boolean;
  }) => {
    const methods = deps.getMethods();
    const targetMethod =
      methods.find((m) => m.id === opts.methodId) ??
      methods.find((m) => m.isDefault) ??
      methods[0];

    const [readiness, paystackBalance] = await Promise.all([
      deps.buildLivePayoutReadinessPayload({ methodId: targetMethod?.id }),
      opts.processQueued
        ? retryWithExponentialBackoff(
            async () => fetchPaystackTransferBalances(),
            { maxRetries: 2, baseDelayMs: 250, maxDelayMs: 1500, jitter: 'equal' }
          ).then((o) => o.value)
        : Promise.resolve(getPaystackTransferBalancesFast(true))
    ]);
    const paystackDiag = getPaystackKeyDiagnostics();
    const caps = getGatewayCapabilities(deps.getActiveOwnerSolanaAddress());

    let recipientActivation: Awaited<
      ReturnType<typeof verifyPaystackTransferRecipientActivation>
    > | null = null;

    if (
      opts.activateRecipient !== false &&
      targetMethod &&
      paystackDiag.configured &&
      paystackDiag.patternValid &&
      (targetMethod.rail === 'paystack_merchant' ||
        targetMethod.rail === 'ghana_momo' ||
        targetMethod.rail === 'ghanapay_transfer' ||
        targetMethod.rail === 'mobile_money')
    ) {
      const rawAccount = targetMethod.momoPhoneOrAccount?.trim() || '';
      const methodCur = targetMethod.currency.toUpperCase();
      const payoutCurrency: 'GHS' | 'NGN' | 'KES' =
        methodCur === 'NGN' ? 'NGN' : methodCur === 'KES' ? 'KES' : 'GHS';
      const normalizedCandidate = normalizeGhanaAccountOrPhone(rawAccount, true);
      const bankOrNetCode =
        targetMethod.bankOrNetworkCode ||
        targetMethod.routingOrCode ||
        (targetMethod.rail === 'ghanapay_transfer' ? 'GCB' : 'MTN');
      const netUpper = bankOrNetCode.trim().toUpperCase();
      const isMomo =
        targetMethod.rail === 'ghana_momo' ||
        targetMethod.rail === 'mobile_money' ||
        targetMethod.payoutType === 'mobile_money' ||
        ['MTN', 'TELECEL', 'VOD', 'AT', 'ATL', 'AIRTELTIGO', 'GHANAPAY', 'GHP'].includes(
          netUpper
        ) ||
        /^0[235]\d{8}$/.test(normalizedCandidate);
      const transferType: 'mobile_money' | 'ghipss' | 'nuban' =
        targetMethod.payoutType ??
        (payoutCurrency === 'NGN' ? 'nuban' : isMomo ? 'mobile_money' : 'ghipss');
      const resolvedCode = resolveGhanaPayBankCode(bankOrNetCode, transferType);

      if (rawAccount) {
        const recOutcome = await retryWithExponentialBackoff(
          async () =>
            verifyPaystackTransferRecipientActivation({
              name: targetMethod.accountHolderName,
              accountNumber: rawAccount,
              bankCode: resolvedCode,
              type: transferType,
              currency: payoutCurrency
            }),
          { maxRetries: 2, baseDelayMs: 300, maxDelayMs: 2000, jitter: 'equal' }
        );
        recipientActivation = recOutcome.value;
      }
    }

    const queuedBefore = deps
      .getWithdrawals()
      .filter((w) => w.status === 'Processing (1-2 Business Days)' && !w.externalGatewaySettled);

    const queuedResults: Array<{
      withdrawalId: string;
      dispatched: boolean;
      requiresOtp?: boolean;
      transferCode?: string;
      statusCode: number;
      message: string;
    }> = [];

    if (opts.processQueued === true && queuedBefore.length > 0) {
      for (const item of queuedBefore.slice(0, 10)) {
        const outcome = await deps.dispatchQueuedWithdrawalLive(item.id);
        const okDispatched = outcome.statusCode >= 200 && outcome.statusCode < 300;
        queuedResults.push({
          withdrawalId: item.id,
          dispatched: okDispatched,
          requiresOtp: Boolean(outcome.body.requiresOtp),
          transferCode:
            typeof outcome.body.transferCode === 'string'
              ? outcome.body.transferCode
              : undefined,
          statusCode: outcome.statusCode,
          message: String(
            outcome.body.message || outcome.body.error || 'Processed queued withdrawal.'
          )
        });
      }
    }

    const fxRates = opts.processQueued ? await fetchAfricaFxRates() : getAfricaFxRatesFast(true);
    const otpPending = deps
      .getWithdrawals()
      .filter((w) => Boolean(w.requiresOtp && w.paystackTransferCode));

    const activated = Boolean(
      readiness.charCheck.ok &&
        readiness.kycGate.allowed &&
        (caps.anyFiatGatewayLive || caps.ghanaPayConfigured || Boolean(caps.solanaTreasuryAddress))
    );

    return {
      ok: true,
      status: activated ? 'activated' : 'attention_required',
      httpStatus: 200,
      serverReady: true,
      startupState: 'live_ready',
      activated,
      kycGate: readiness.kycGate,
      characterValidation: readiness.charCheck,
      method: readiness.payload.method ?? null,
      paystackDiagnostics: paystackDiag,
      paystackBalance,
      recipientActivation,
      queuedWithdrawalsCount: deps
        .getWithdrawals()
        .filter((w) => w.status === 'Processing (1-2 Business Days)' && !w.externalGatewaySettled)
        .length,
      otpPendingWithdrawals: otpPending.map((w) => ({
        id: w.id,
        transferCode: w.paystackTransferCode,
        destinationLabel: w.destinationLabel,
        maskedAccount: w.maskedAccount,
        amountUsd: w.amountUsd,
        amountLocal: w.amountLocal,
        currencyLocal: w.currencyLocal
      })),
      queuedResults,
      fxRateGhs: fxRates.GHS,
      ownerPayouts: opts.processQueued ? await deps.buildOwnerPayoutsPayload() : undefined,
      message:
        queuedResults.length > 0
          ? `Processed ${queuedResults.filter((r) => r.dispatched).length}/${queuedResults.length} queued withdrawal(s).`
          : activated
            ? `Live payout server active for ${targetMethod?.destinationLabel ?? 'preferred account'} (${paystackBalance.connected ? `Paystack ${paystackBalance.balances.map((b) => `${b.currency} ${b.balanceLocal.toFixed(2)}`).join(' · ') || 'GHS 0.00'}` : 'Gateway Ready'}).`
            : readiness.charCheck.error || readiness.kycGate.reason || paystackDiag.hint,
      timestamp: new Date().toISOString()
    };
  };

  const handleRequest = async (req: Request, res: Response): Promise<void> => {
    attachStrictJsonSecurityHeaders(res);
    res.setHeader('X-NH24-Fast-Api', 'true');
    res.setHeader('X-NH24-Fast-Initiate-Endpoint', '/api/fast/initiate');
    serverWarmupController.noteFastRestActivity(req.originalUrl || req.path);

    const endpointPath = req.originalUrl ? req.originalUrl.split('?')[0] : '/api/starting-server';
    const bodyObj =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const requestNonce = sanitizeClientNonce(req.query.nonce ?? bodyObj.nonce);
    const fresh = req.query.fresh === 'true' || bodyObj.fresh === true;

    // Fail closed with genuine HTTP 503 if HTTP listener is not actually bound yet
    const warmupSnapshot = serverWarmupController.getSnapshot();
    if (!warmupSnapshot.listenerBoundAt) {
      res.status(503).json({
        ok: false,
        success: false,
        status: 'starting',
        httpStatus: 503,
        genuineHttp200: false,
        fakeHttp200: false,
        serverReady: false,
        jsonOnlyApi: true,
        endpoint: endpointPath,
        nonceEcho: requestNonce,
        error: 'Live payout server is still binding HTTP listener. Retry in a moment.'
      });
      return;
    }

    if (req.method === 'GET') {
      const qAction =
        typeof req.query.action === 'string' ? req.query.action.trim().toLowerCase() : '';
      const qLookupId =
        typeof req.query.withdrawalId === 'string'
          ? req.query.withdrawalId.trim()
          : typeof req.query.transactionId === 'string'
            ? req.query.transactionId.trim()
            : typeof req.query.id === 'string'
              ? req.query.id.trim()
              : '';

      if (qAction === 'lookup' || (qLookupId && qAction !== 'preflight' && qAction !== 'validate')) {
        if (!qLookupId) {
          res.status(400).json({
            ok: false,
            success: false,
            status: 'error',
            httpStatus: 400,
            endpoint: endpointPath,
            error: 'Provide a withdrawalId or transactionId query parameter for lookup.'
          });
          return;
        }
        if (deps.lookupWithdrawalTransaction) {
          const lookupRes = await deps.lookupWithdrawalTransaction(qLookupId);
          res.status(lookupRes.statusCode).json({
            endpoint: endpointPath,
            serverReady: true,
            ...lookupRes.body
          });
          return;
        }
        const match = deps
          .getWithdrawals()
          .find((w) => w.id === qLookupId || w.settlementReference === qLookupId);
        if (!match) {
          res.status(404).json({
            ok: false,
            success: false,
            status: 'error',
            httpStatus: 404,
            endpoint: endpointPath,
            error: 'Withdrawal transaction not found.'
          });
          return;
        }
        res.status(200).json({
          ok: true,
          success: true,
          status: 'success',
          httpStatus: 200,
          genuineHttp200: true,
          fakeHttp200: false,
          endpoint: endpointPath,
          transaction: match,
          timestamp: new Date().toISOString()
        });
        return;
      }

      if (qAction === 'preflight' || qAction === 'validate') {
        const rawAmt =
          typeof req.query.amountUsd === 'string'
            ? Number(req.query.amountUsd)
            : typeof req.query.amount === 'string'
              ? Number(req.query.amount)
              : undefined;
        const readiness = await deps.buildLivePayoutReadinessPayload({
          methodId: typeof req.query.methodId === 'string' ? req.query.methodId.trim() : undefined,
          amountUsd: rawAmt !== undefined && Number.isFinite(rawAmt) ? rawAmt : undefined,
          note: typeof req.query.note === 'string' ? req.query.note : undefined
        });
        if (!readiness.charCheck.ok) {
          res.status(400).json({
            ...readiness.payload,
            ok: false,
            success: false,
            status: 'error',
            httpStatus: 400,
            endpoint: endpointPath,
            preflightPassed: false,
            code: 'INVALID_PAYOUT_CHARACTERS',
            error: readiness.charCheck.error
          });
          return;
        }
        res.status(200).json({
          ...readiness.payload,
          endpoint: endpointPath,
          action: qAction
        });
        return;
      }

      if (deps.buildStartingServerPayload) {
        const payload = await deps.buildStartingServerPayload({
          nonce: requestNonce,
          methodId: typeof req.query.methodId === 'string' ? req.query.methodId.trim() : undefined,
          fresh
        });
        const att = payload.attestation as WakeAttestation | undefined;
        attachStrictJsonSecurityHeaders(res, att?.signatureHmacSha256);
        const statusCode = payload.httpStatus === 503 ? 503 : 200;
        res.status(statusCode).json({
          ...payload,
          payoutStartingServer: true,
          endpoint: endpointPath,
          supportedActions: [...STARTING_SERVER_SUPPORTED_ACTIONS]
        });
        return;
      }

      const readiness = await deps.buildLivePayoutReadinessPayload();
      res.status(200).json({
        ...readiness.payload,
        payoutStartingServer: true,
        endpoint: endpointPath,
        supportedActions: [...STARTING_SERVER_SUPPORTED_ACTIONS]
      });
      return;
    }

    // POST /api/starting-server (or aliases): Live transaction withdrawal & control router
    const body = bodyObj;

    const explicitAction =
      typeof body.action === 'string'
        ? body.action.trim().toLowerCase()
        : typeof body.mode === 'string'
          ? body.mode.trim().toLowerCase()
          : '';

    const hasAmountField = body.amount !== undefined || body.amountUsd !== undefined;
    const hasLookupIdField =
      typeof body.withdrawalId === 'string' ||
      typeof body.transactionId === 'string' ||
      typeof body.id === 'string';
    const hasOtpField = typeof body.otp === 'string' && body.otp.trim().length > 0;

    const action =
      explicitAction ||
      (hasAmountField
        ? 'withdraw'
        : hasOtpField && hasLookupIdField
          ? 'finalize_otp'
          : hasLookupIdField
            ? 'lookup'
            : 'status');

    if (action === 'status') {
      if (deps.buildStartingServerPayload) {
        const payload = await deps.buildStartingServerPayload({
          nonce: requestNonce,
          methodId: typeof body.methodId === 'string' ? body.methodId.trim() : undefined,
          fresh
        });
        const att = payload.attestation as WakeAttestation | undefined;
        attachStrictJsonSecurityHeaders(res, att?.signatureHmacSha256);
        const statusCode = payload.httpStatus === 503 ? 503 : 200;
        res.status(statusCode).json({
          ...payload,
          payoutStartingServer: true,
          endpoint: endpointPath,
          action: 'status',
          supportedActions: [...STARTING_SERVER_SUPPORTED_ACTIONS]
        });
        return;
      }
      const readiness = await deps.buildLivePayoutReadinessPayload();
      res.status(200).json({
        ...readiness.payload,
        payoutStartingServer: true,
        endpoint: endpointPath,
        action: 'status',
        supportedActions: [...STARTING_SERVER_SUPPORTED_ACTIONS]
      });
      return;
    }

    if (action === 'preflight' || action === 'validate') {
      const rawAmt = body.amountUsd ?? body.amount;
      const parsedAmt =
        rawAmt !== undefined && rawAmt !== null && String(rawAmt).trim() !== ''
          ? Number(rawAmt)
          : undefined;
      if (parsedAmt !== undefined && (!Number.isFinite(parsedAmt) || parsedAmt < 0.01)) {
        res.status(400).json({
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 400,
          serverReady: true,
          endpoint: endpointPath,
          action,
          preflightPassed: false,
          error: 'Invalid payout amount. Enter a numeric amount of at least 0.01.'
        });
        return;
      }

      const readiness = await deps.buildLivePayoutReadinessPayload({
        methodId: typeof body.methodId === 'string' ? body.methodId.trim() : undefined,
        amountUsd: parsedAmt,
        momoPhone: typeof body.momoPhone === 'string' ? body.momoPhone : undefined,
        routingOrCode: typeof body.routingOrCode === 'string' ? body.routingOrCode : undefined,
        accountHolderName:
          typeof body.accountHolderName === 'string' ? body.accountHolderName : undefined,
        note:
          typeof body.note === 'string'
            ? body.note
            : typeof body.reference === 'string'
              ? body.reference
              : undefined
      });

      if (!readiness.charCheck.ok) {
        res.status(400).json({
          ...readiness.payload,
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 400,
          serverReady: true,
          endpoint: endpointPath,
          action,
          preflightPassed: false,
          code: 'INVALID_PAYOUT_CHARACTERS',
          error: readiness.charCheck.error
        });
        return;
      }
      if (!readiness.kycGate.allowed) {
        res.status(403).json({
          ...readiness.payload,
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 403,
          serverReady: true,
          endpoint: endpointPath,
          action,
          preflightPassed: false,
          code: 'KYC_VERIFICATION_REQUIRED',
          error: readiness.kycGate.reason
        });
        return;
      }
      const balancesObj = readiness.payload.balances as { availableUsd?: number } | undefined;
      if (
        parsedAmt !== undefined &&
        typeof balancesObj?.availableUsd === 'number' &&
        parsedAmt > balancesObj.availableUsd + 0.001
      ) {
        res.status(400).json({
          ...readiness.payload,
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 400,
          serverReady: true,
          endpoint: endpointPath,
          action,
          preflightPassed: false,
          code: 'INSUFFICIENT_CLEARED_FUNDS',
          error: `Requested $${parsedAmt.toFixed(2)} USD exceeds available cleared balance ($${balancesObj.availableUsd.toFixed(2)} USD).`
        });
        return;
      }

      res.status(200).json({
        ...readiness.payload,
        success: true,
        endpoint: endpointPath,
        action
      });
      return;
    }

    if (
      action === 'withdraw' ||
      action === 'process' ||
      action === 'payout' ||
      action === 'execute' ||
      action === 'disburse'
    ) {
      if (deps.processDirectTransactionWithdrawal) {
        const result = await deps.processDirectTransactionWithdrawal(body);
        res.status(result.statusCode).json({
          endpoint: endpointPath,
          action,
          serverReady: true,
          ...result.body
        });
        return;
      }

      const rawAmountInput = body.amountUsd ?? body.amount;
      const parsedAmount =
        rawAmountInput !== undefined &&
        rawAmountInput !== null &&
        String(rawAmountInput).trim() !== ''
          ? Number(rawAmountInput)
          : undefined;
      if (parsedAmount === undefined || !Number.isFinite(parsedAmount) || parsedAmount < 0.01) {
        res.status(400).json({
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 400,
          serverReady: true,
          endpoint: endpointPath,
          action,
          error: 'Enter a valid withdrawal amount of at least $0.01.'
        });
        return;
      }

      const result = await deps.withPayoutLock(() =>
        deps.executeUnifiedOwnerWithdrawal({
          methodId: typeof body.methodId === 'string' ? body.methodId : undefined,
          amountUsd: parsedAmount,
          sourceScope: typeof body.sourceScope === 'string' ? body.sourceScope : 'all_channels',
          note:
            typeof body.note === 'string'
              ? body.note
              : typeof body.reference === 'string'
                ? body.reference
                : undefined,
          idempotencyKey:
            typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
          viaRevenueHub: false,
          requireLiveGateway: Boolean(body.requireLiveGateway)
        })
      );

      res.status(result.statusCode).json({
        ok: result.statusCode >= 200 && result.statusCode < 300,
        success: result.statusCode >= 200 && result.statusCode < 300,
        status: result.statusCode >= 200 && result.statusCode < 300 ? 'success' : 'error',
        httpStatus: result.statusCode,
        serverReady: true,
        endpoint: endpointPath,
        action,
        ...result.body
      });
      return;
    }

    if (action === 'lookup') {
      const lookupId = String(
        body.withdrawalId ?? body.transactionId ?? body.reference ?? body.id ?? ''
      ).trim();
      if (!lookupId) {
        res.status(400).json({
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 400,
          serverReady: true,
          endpoint: endpointPath,
          action,
          error: 'Provide withdrawalId, transactionId, or reference to look up a transaction.'
        });
        return;
      }
      if (deps.lookupWithdrawalTransaction) {
        const lookupRes = await deps.lookupWithdrawalTransaction(lookupId);
        res.status(lookupRes.statusCode).json({
          endpoint: endpointPath,
          action,
          serverReady: true,
          ...lookupRes.body
        });
        return;
      }
      const match = deps
        .getWithdrawals()
        .find((w) => w.id === lookupId || w.settlementReference === lookupId);
      if (!match) {
        res.status(404).json({
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 404,
          serverReady: true,
          endpoint: endpointPath,
          action,
          error: 'Withdrawal transaction not found.'
        });
        return;
      }
      res.status(200).json({
        ok: true,
        success: true,
        status: 'success',
        httpStatus: 200,
        serverReady: true,
        endpoint: endpointPath,
        action,
        transaction: match,
        timestamp: new Date().toISOString()
      });
      return;
    }

    if (action === 'verify_status') {
      const withdrawalId = String(body.withdrawalId ?? body.transactionId ?? body.id ?? '').trim();
      if (!withdrawalId) {
        res.status(400).json({
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 400,
          serverReady: true,
          endpoint: endpointPath,
          action,
          error: 'Missing withdrawalId for live gateway status verification.'
        });
        return;
      }
      if (!deps.verifyWithdrawalGatewayStatusById) {
        res.status(501).json({
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 501,
          serverReady: true,
          endpoint: endpointPath,
          action,
          error: 'Gateway status verifier is unavailable on this router instance.'
        });
        return;
      }
      const verifyOutcome = await deps.verifyWithdrawalGatewayStatusById(withdrawalId);
      res.status(verifyOutcome.statusCode).json({
        ok: verifyOutcome.statusCode >= 200 && verifyOutcome.statusCode < 300,
        success: verifyOutcome.statusCode >= 200 && verifyOutcome.statusCode < 300,
        httpStatus: verifyOutcome.statusCode,
        serverReady: true,
        endpoint: endpointPath,
        action,
        ...verifyOutcome.body
      });
      return;
    }

    if (action === 'finalize_otp') {
      const cleanId = String(body.withdrawalId ?? body.transactionId ?? body.id ?? '').trim();
      const cleanOtp = typeof body.otp === 'string' ? body.otp.trim() : '';
      if (!cleanId || !cleanOtp) {
        res.status(400).json({
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 400,
          serverReady: true,
          endpoint: endpointPath,
          action,
          error: 'Provide both withdrawalId and otp to finalize Paystack transfer OTP.'
        });
        return;
      }
      const record = deps.getWithdrawals().find((w) => w.id === cleanId);
      if (!record) {
        res.status(404).json({
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 404,
          serverReady: true,
          endpoint: endpointPath,
          action,
          error: 'Withdrawal transaction not found.'
        });
        return;
      }
      const cleanTransferCode =
        (typeof body.transferCode === 'string' && body.transferCode.trim()) ||
        record.paystackTransferCode ||
        '';
      if (!cleanTransferCode) {
        res.status(400).json({
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 400,
          serverReady: true,
          endpoint: endpointPath,
          action,
          error: 'This withdrawal does not have a pending Paystack transfer code for OTP confirmation.'
        });
        return;
      }
      const fin = await finalizePaystackTransferOtp({
        transferCode: cleanTransferCode,
        otp: cleanOtp
      });
      if (!fin.finalized) {
        res.status(400).json({
          ok: false,
          success: false,
          status: 'error',
          httpStatus: 400,
          serverReady: true,
          endpoint: endpointPath,
          action,
          error: fin.gatewayMessage
        });
        return;
      }
      const updatedPayload = await deps.withPayoutLock(() =>
        deps.finalizeOtpWithdrawal({
          withdrawalId: record.id,
          transferCode: fin.transferCode,
          reference: fin.reference,
          status: fin.status,
          gatewayMessage: fin.gatewayMessage
        })
      );
      res.status(200).json({
        ok: true,
        success: true,
        status: 'success',
        httpStatus: 200,
        serverReady: true,
        endpoint: endpointPath,
        action,
        transferCode: fin.transferCode,
        transferStatus: fin.status,
        ...updatedPayload
      });
      return;
    }

    if (action === 'activate_queued') {
      const activationPayload = await executeRecipientActivationAndQueued({
        methodId: typeof body.methodId === 'string' ? body.methodId : undefined,
        activateRecipient: body.activateRecipient !== false,
        processQueued: Boolean(body.processQueued)
      });
      res.status(200).json({
        success: true,
        endpoint: endpointPath,
        action,
        ...activationPayload
      });
      return;
    }

    res.status(400).json({
      ok: false,
      success: false,
      status: 'error',
      httpStatus: 400,
      serverReady: true,
      endpoint: endpointPath,
      error: `Unsupported starting server action: "${action}".`,
      supportedActions: [...STARTING_SERVER_SUPPORTED_ACTIONS]
    });
  };

  return {
    handleRequest,
    executeRecipientActivationAndQueued
  };
}

/**
 * Standalone, JSON-strict Live Payout Server Router.
 * Handles live readiness, Paystack balance & recipient activation, direct withdrawal processing,
 * queued payout activation, and Paystack Transfer OTP finalization.
 */
export function createLivePayoutServerRouter(deps: LivePayoutServerDeps): Router {
  const router = express.Router();

  router.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-NH24-Fast-Api', 'true');
    res.setHeader('X-NH24-Fast-Initiate-Endpoint', '/api/fast/initiate');
    serverWarmupController.noteFastRestActivity(req.originalUrl || req.path);
    next();
  });

  const asyncJsonHandler =
    (fn: (req: Request, res: Response) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction) => {
      Promise.resolve(fn(req, res)).catch(next);
    };

  router.get(
    '/health',
    asyncJsonHandler(async (_req: Request, res: Response) => {
      const caps = getGatewayCapabilities(deps.getActiveOwnerSolanaAddress());
      const paystackDiag: PaystackKeyDiagnostics = getPaystackKeyDiagnostics();
      const queuedWithdrawals = deps
        .getWithdrawals()
        .filter((w) => w.status === 'Processing (1-2 Business Days)' && !w.externalGatewaySettled);
      const otpPendingCount = deps
        .getWithdrawals()
        .filter((w) => Boolean(w.requiresOtp && w.paystackTransferCode)).length;

      const viteReady = deps.isViteReady ? deps.isViteReady() : true;
      attachStrictJsonSecurityHeaders(res);
      res.status(200).json({
        ok: true,
        status: 'ready',
        httpStatus: 200,
        genuineHttp200: true,
        fakeHttp200: false,
        serverReady: true,
        viteReady,
        startupState: viteReady ? 'live_ready' : 'starting_server',
        serverInstanceId: getWakeServerInstanceId(),
        service: 'News Hub 24+ Live Payout Server',
        jsonOnlyApi: true,
        anyFiatGatewayLive: caps.anyFiatGatewayLive,
        paystackKeyMode: paystackDiag.keyMode,
        queuedWithdrawalsCount: queuedWithdrawals.length,
        otpPendingCount,
        uptimeSeconds: Math.round(process.uptime()),
        wakeServerEndpoint: '/api/payouts/wake',
        timestamp: new Date().toISOString()
      });
    })
  );

  const startingServerController = createStartingServerTransactionHandler(deps);
  const handleStartingServerJson = asyncJsonHandler(startingServerController.handleRequest);

  router.get('/starting-server', handleStartingServerJson);
  router.post('/starting-server', handleStartingServerJson);

  router.get(
    '/readiness',
    asyncJsonHandler(async (req: Request, res: Response) => {
      const nonce = sanitizeClientNonce(req.query.nonce);
      const methodId =
        typeof req.query.methodId === 'string' ? req.query.methodId.trim() : undefined;
      const fresh = req.query.fresh === 'true';
      if (deps.buildGenuineReadinessPayload) {
        const out = await deps.buildGenuineReadinessPayload({ nonce, methodId, fresh });
        const att = out.body.attestation as WakeAttestation | undefined;
        attachStrictJsonSecurityHeaders(res, att?.signatureHmacSha256);
        res.status(out.statusCode).json(out.body);
        return;
      }
      const readiness = await deps.buildLivePayoutReadinessPayload({ methodId });
      attachStrictJsonSecurityHeaders(res);
      res.status(200).json({
        ...readiness.payload,
        genuineHttp200: true,
        fakeHttp200: false,
        nonceEcho: nonce
      });
    })
  );

  router.get(
    '/',
    asyncJsonHandler(async (req: Request, res: Response) => {
      const methodId =
        typeof req.query.methodId === 'string' ? req.query.methodId.trim() : undefined;
      const rawAmount =
        typeof req.query.amountUsd === 'string' ? Number(req.query.amountUsd) : undefined;
      const readiness = await deps.buildLivePayoutReadinessPayload({
        methodId,
        amountUsd: Number.isFinite(rawAmount) ? rawAmount : undefined
      });
      const queuedWithdrawals = deps
        .getWithdrawals()
        .filter((w) => w.status === 'Processing (1-2 Business Days)' && !w.externalGatewaySettled);
      const otpPending = deps
        .getWithdrawals()
        .filter((w) => Boolean(w.requiresOtp && w.paystackTransferCode));

      res.status(200).json({
        ...readiness.payload,
        queuedWithdrawalsCount: queuedWithdrawals.length,
        otpPendingCount: otpPending.length,
        endpoints: {
          wakeServer: '/api/payouts/wake',
          wakeVerify: '/api/payouts/wake/verify',
          readiness: '/api/payouts/readiness',
          liveReadiness: '/api/payouts/live/readiness',
          startingServer: '/api/payouts/live/starting-server',
          liveStatus: '/api/payouts/live',
          liveHealth: '/api/payouts/live/health',
          liveActivate: '/api/payouts/live/activate',
          liveProcess: '/api/payouts/live/process',
          liveFinalizeOtp: '/api/payouts/live/finalize-otp',
          preflight: '/api/owner/withdraw/preflight',
          ownerWithdraw: '/api/owner/withdraw'
        }
      });
    })
  );

  router.post(
    '/activate',
    asyncJsonHandler(async (req: Request, res: Response) => {
      const body = (req.body ?? {}) as {
        methodId?: string;
        activateRecipient?: boolean;
        processQueued?: boolean;
      };
      const activationPayload = await startingServerController.executeRecipientActivationAndQueued({
        methodId: typeof body.methodId === 'string' ? body.methodId : undefined,
        activateRecipient: body.activateRecipient,
        processQueued: body.processQueued
      });
      res.status(200).json(activationPayload);
    })
  );

  router.post(
    '/finalize-otp',
    asyncJsonHandler(async (req: Request, res: Response) => {
      const body = (req.body ?? {}) as {
        withdrawalId?: string;
        transferCode?: string;
        otp?: string;
      };

      const cleanId = typeof body.withdrawalId === 'string' ? body.withdrawalId.trim() : '';
      const cleanOtp = typeof body.otp === 'string' ? body.otp.trim() : '';

      const record = deps.getWithdrawals().find((w) => w.id === cleanId);
      if (!record) {
        res.status(404).json({
          ok: false,
          status: 'error',
          httpStatus: 404,
          serverReady: true,
          error: 'Withdrawal transaction not found.'
        });
        return;
      }

      const cleanTransferCode =
        (typeof body.transferCode === 'string' && body.transferCode.trim()) ||
        record.paystackTransferCode ||
        '';
      if (!cleanTransferCode) {
        res.status(400).json({
          ok: false,
          status: 'error',
          httpStatus: 400,
          serverReady: true,
          error: 'This withdrawal does not have a pending Paystack transfer code for OTP confirmation.'
        });
        return;
      }

      const fin = await finalizePaystackTransferOtp({
        transferCode: cleanTransferCode,
        otp: cleanOtp
      });
      if (!fin.finalized) {
        res.status(400).json({
          ok: false,
          status: 'error',
          httpStatus: 400,
          serverReady: true,
          error: fin.gatewayMessage
        });
        return;
      }

      const updatedPayload = await deps.withPayoutLock(() =>
        deps.finalizeOtpWithdrawal({
          withdrawalId: record.id,
          transferCode: fin.transferCode,
          reference: fin.reference,
          status: fin.status,
          gatewayMessage: fin.gatewayMessage
        })
      );

      res.status(200).json({
        ok: true,
        status: 'success',
        httpStatus: 200,
        serverReady: true,
        transferCode: fin.transferCode,
        transferStatus: fin.status,
        ...updatedPayload
      });
    })
  );

  const handleLiveExecuteOrPreflight = asyncJsonHandler(async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      mode?: string;
      methodId?: string;
      amountUsd?: number | string;
      amount?: number | string;
      currency?: string;
      sourceScope?: string;
      note?: string;
      idempotencyKey?: string;
      momoPhone?: string;
      routingOrCode?: string;
      accountHolderName?: string;
      requireLiveGateway?: boolean;
    };

    const rawAmountInput = body.amountUsd ?? body.amount;
    const requestedMode = typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : '';
    const isNonMutatingMode =
      requestedMode === 'status' ||
      requestedMode === 'preflight' ||
      requestedMode === 'validate' ||
      (!requestedMode && rawAmountInput === undefined && body.methodId === undefined);

    const parsedAmount =
      rawAmountInput !== undefined && rawAmountInput !== null && String(rawAmountInput).trim() !== ''
        ? Number(rawAmountInput)
        : undefined;

    if (isNonMutatingMode) {
      const readiness = await deps.buildLivePayoutReadinessPayload({
        methodId: typeof body.methodId === 'string' ? body.methodId : undefined,
        amountUsd:
          typeof parsedAmount === 'number' && Number.isFinite(parsedAmount)
            ? parsedAmount
            : undefined,
        momoPhone: typeof body.momoPhone === 'string' ? body.momoPhone : undefined,
        routingOrCode: typeof body.routingOrCode === 'string' ? body.routingOrCode : undefined,
        accountHolderName:
          typeof body.accountHolderName === 'string' ? body.accountHolderName : undefined,
        note: typeof body.note === 'string' ? body.note : undefined
      });
      if (!readiness.charCheck.ok && requestedMode !== 'status') {
        res.status(400).json({
          ...readiness.payload,
          status: 'error',
          ok: false,
          httpStatus: 400,
          serverReady: true,
          preflightPassed: false,
          code: 'INVALID_PAYOUT_CHARACTERS',
          error: readiness.charCheck.error
        });
        return;
      }
      if (!readiness.kycGate.allowed && requestedMode === 'preflight') {
        res.status(403).json({
          ...readiness.payload,
          status: 'error',
          ok: false,
          httpStatus: 403,
          serverReady: true,
          preflightPassed: false,
          code: 'KYC_VERIFICATION_REQUIRED',
          error: readiness.kycGate.reason
        });
        return;
      }
      res.status(200).json(readiness.payload);
      return;
    }

    if (parsedAmount !== undefined && (!Number.isFinite(parsedAmount) || parsedAmount < 0.01)) {
      res.status(400).json({
        status: 'error',
        ok: false,
        httpStatus: 400,
        serverReady: true,
        error: 'Enter a valid withdrawal amount of at least $0.01.'
      });
      return;
    }

    const result = await deps.withPayoutLock(() =>
      deps.executeUnifiedOwnerWithdrawal({
        methodId: typeof body.methodId === 'string' ? body.methodId : undefined,
        amountUsd: parsedAmount,
        sourceScope: typeof body.sourceScope === 'string' ? body.sourceScope : 'all_channels',
        note: typeof body.note === 'string' ? body.note : undefined,
        idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
        viaRevenueHub: false,
        requireLiveGateway: Boolean(body.requireLiveGateway)
      })
    );

    res.status(result.statusCode).json({
      status: result.statusCode >= 200 && result.statusCode < 300 ? 'success' : 'error',
      endpoint: '/api/payouts/live',
      serverReady: true,
      startupState: 'live_ready',
      httpStatus: result.statusCode,
      ...result.body
    });
  });

  router.post('/', handleLiveExecuteOrPreflight);
  router.post('/process', handleLiveExecuteOrPreflight);

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({
      ok: false,
      status: 'error',
      httpStatus: 500,
      serverReady: true,
      error: err instanceof Error ? err.message : 'Unexpected live payout server error.'
    });
  });

  return router;
}
