import { ProvisioningError } from '../provisioningCore';

/**
 * Pluggable transactional email delivery adapter for VetanOS invitations.
 *
 * Security invariant:
 * - Action links (`passwordResetLink`, `emailVerificationLink`) exist ONLY in memory
 *   during delivery and are NEVER persisted to Firestore, auditLogs, or callable responses.
 * - If no email webhook transport (`VETANOS_EMAIL_WEBHOOK_URL`) is configured in the
 *   runtime environment, fails loudly with `failed-precondition` rather than silently
 *   succeeding or logging raw OOB links.
 */

export interface InvitationEmailPayload {
  toEmail: string;
  employeeName: string;
  tenantName: string;
  passwordSetupLink: string;
  emailVerificationLink: string;
  expiresAtIso: string;
}

export type EmailDeliveryAdapter = (payload: InvitationEmailPayload) => Promise<void>;

export function createWebhookEmailDeliveryAdapter(
  explicitApiKey?: string
): EmailDeliveryAdapter {
  return async (payload: InvitationEmailPayload) => {
    const webhookUrl = process.env.VETANOS_EMAIL_WEBHOOK_URL?.trim();
    if (!webhookUrl) {
      throw new ProvisioningError(
        'failed-precondition',
        'Transactional email delivery is not configured (VETANOS_EMAIL_WEBHOOK_URL is missing). Configure an email provider before sending live employee invitations.'
      );
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const apiKey = (explicitApiKey ?? process.env.VETANOS_EMAIL_WEBHOOK_KEY)?.trim();
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        template: 'vetanos-employee-invitation',
        to: payload.toEmail,
        variables: {
          employeeName: payload.employeeName,
          tenantName: payload.tenantName,
          passwordSetupLink: payload.passwordSetupLink,
          emailVerificationLink: payload.emailVerificationLink,
          expiresAtIso: payload.expiresAtIso,
        },
      }),
    });

    if (!res.ok) {
      throw new ProvisioningError(
        'internal',
        `Transactional email provider rejected delivery with HTTP ${res.status}.`
      );
    }
  };
}
