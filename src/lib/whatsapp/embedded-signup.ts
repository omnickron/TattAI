/**
 * "Mit Facebook verbinden" (WhatsApp Embedded Signup, NEEDL as Meta tech provider): the
 * studio logs in with Facebook, picks or creates its WhatsApp business account and number;
 * Meta hands back a code plus the account and number ids. Here the code is exchanged for a
 * business token, the account is subscribed to this instance's webhook, the number is
 * registered for the Cloud API, and everything is stored under Betreiber → Zugänge.
 */
import { randomBytes, randomInt } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { saveIntegrationSetting, setting } from "@/lib/integrations/store";

export class SignupError extends Error {}

export interface SignupConfig {
  appId: string;
  configId: string;
  apiVersion: string;
}

const apiVersion = () =>
  process.env.WHATSAPP_API_VERSION || process.env.META_GRAPH_API_VERSION || "v27.0";

/** What the browser needs to open the Meta dialog; null while not set up. */
export function signupConfig(): SignupConfig | null {
  const appId = setting("SIGNUP_APP_ID");
  const configId = setting("SIGNUP_CONFIG_ID");
  if (!appId || !configId || !setting("SIGNUP_APP_SECRET")) return null;
  return { appId, configId, apiVersion: apiVersion() };
}

type Fetch = typeof fetch;

async function graph<T>(
  f: Fetch,
  path: string,
  init: { method?: string; token?: string; body?: Record<string, string> } = {},
): Promise<T> {
  const res = await f(`https://graph.facebook.com/${apiVersion()}${path}`, {
    method: init.method ?? "GET",
    headers: {
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: { message?: string; code?: number };
  };
  if (!res.ok || data.error) {
    const e = data.error;
    throw new SignupError(
      `Meta meldet: ${e?.message ?? `HTTP ${res.status}`}${e?.code ? ` (Fehler ${e.code})` : ""}`,
    );
  }
  return data;
}

const idOk = (v: string) => /^\d{5,30}$/.test(v);

export async function completeEmbeddedSignup(
  deps: {
    prisma: PrismaClient;
    user: { id: string; name: string };
    appUrl: string;
    fetch?: Fetch;
  },
  input: { code: string; wabaId: string; phoneNumberId: string },
): Promise<{ registered: boolean; note?: string }> {
  const f = deps.fetch ?? fetch;
  const appId = setting("SIGNUP_APP_ID");
  const secret = setting("SIGNUP_APP_SECRET");
  if (!appId || !secret) throw new SignupError("„Mit Facebook verbinden“ ist nicht eingerichtet.");
  if (!input.code || !idOk(input.wabaId) || !idOk(input.phoneNumberId))
    throw new SignupError("Meta hat keine vollständigen Daten geliefert. Bitte erneut versuchen.");

  // 1. Code → business token (system user of the studio's business, does not expire)
  const qs = new URLSearchParams({ client_id: appId, client_secret: secret, code: input.code });
  const { access_token: token } = await graph<{ access_token: string }>(
    f,
    `/oauth/access_token?${qs}`,
  );

  // 2. Webhooks of this account go to this instance (one app serves several instances)
  const verifyToken = setting("WHATSAPP_VERIFY_TOKEN") || randomBytes(18).toString("base64url");
  if (!setting("WHATSAPP_VERIFY_TOKEN"))
    await saveIntegrationSetting(deps.prisma, "WHATSAPP_VERIFY_TOKEN", verifyToken, deps.user);
  // The webhook checks signatures with the app secret: from now on that of the signup app
  await saveIntegrationSetting(deps.prisma, "WHATSAPP_APP_ID", appId, deps.user);
  await saveIntegrationSetting(deps.prisma, "WHATSAPP_APP_SECRET", secret, deps.user);
  await graph(f, `/${input.wabaId}/subscribed_apps`, {
    method: "POST",
    token,
    body: {
      override_callback_uri: `${deps.appUrl.replace(/\/$/, "")}/api/webhooks/whatsapp`,
      verify_token: verifyToken,
    },
  });

  // 3. Register the number for the Cloud API (fails harmlessly if it already is)
  const pin = setting("WHATSAPP_REGISTRATION_PIN") || String(randomInt(100000, 1000000));
  let registered = true;
  let note: string | undefined;
  try {
    await graph(f, `/${input.phoneNumberId}/register`, {
      method: "POST",
      token,
      body: { messaging_product: "whatsapp", pin },
    });
    await saveIntegrationSetting(deps.prisma, "WHATSAPP_REGISTRATION_PIN", pin, deps.user);
  } catch (err) {
    registered = false;
    note = err instanceof Error ? err.message : String(err);
  }

  // 4. Store the connection; sample mode off
  await saveIntegrationSetting(deps.prisma, "WHATSAPP_ACCESS_TOKEN", token, deps.user);
  await saveIntegrationSetting(
    deps.prisma,
    "WHATSAPP_BUSINESS_ACCOUNT_ID",
    input.wabaId,
    deps.user,
  );
  await saveIntegrationSetting(
    deps.prisma,
    "WHATSAPP_PHONE_NUMBER_ID",
    input.phoneNumberId,
    deps.user,
  );
  await saveIntegrationSetting(deps.prisma, "WHATSAPP_MOCK", "false", deps.user);
  return { registered, note };
}
