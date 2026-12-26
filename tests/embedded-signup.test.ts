import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetIntegrationCache, saveIntegrationSetting, setting } from "@/lib/integrations/store";
import { completeEmbeddedSignup, signupConfig } from "@/lib/whatsapp/embedded-signup";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
const user = { id: "u1", name: "Admin" };

beforeEach(async () => {
  await resetDatabase(prisma);
  resetIntegrationCache();
});
afterAll(() => prisma.$disconnect());

function fakeMeta(fail?: string) {
  const calls: { url: string; body?: unknown; auth?: string }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, body, auth: (init?.headers as Record<string, string>)?.authorization });
    if (fail && url.includes(fail))
      return new Response(JSON.stringify({ error: { message: "Nope", code: 100 } }), {
        status: 400,
      });
    if (url.includes("/oauth/access_token")) return Response.json({ access_token: "BIZ-TOKEN" });
    return Response.json({ success: true });
  }) as typeof fetch;
  return { f, calls };
}

async function setUp() {
  await saveIntegrationSetting(prisma, "SIGNUP_APP_ID", "1512152487721569", user);
  await saveIntegrationSetting(prisma, "SIGNUP_APP_SECRET", "app-secret", user);
  await saveIntegrationSetting(prisma, "SIGNUP_CONFIG_ID", "1060126743077624", user);
}

const input = { code: "CODE", wabaId: "111222333", phoneNumberId: "444555666" };

describe("Mit Facebook verbinden", () => {
  it("is offered only when app id, secret and configuration are set", async () => {
    expect(signupConfig()).toBeNull();
    await setUp();
    expect(signupConfig()).toMatchObject({
      appId: "1512152487721569",
      configId: "1060126743077624",
    });
  });

  it("exchanges the code, subscribes the webhook, registers the number and stores it", async () => {
    await setUp();
    const { f, calls } = fakeMeta();
    const r = await completeEmbeddedSignup(
      { prisma, user, appUrl: "https://me.example.de/", fetch: f },
      input,
    );
    expect(r.registered).toBe(true);
    expect(calls[0].url).toContain("client_secret=app-secret");
    expect(calls[1].url).toMatch(/\/111222333\/subscribed_apps$/);
    expect(calls[1].body).toMatchObject({
      override_callback_uri: "https://me.example.de/api/webhooks/whatsapp",
      verify_token: setting("WHATSAPP_VERIFY_TOKEN"),
    });
    expect(calls[1].auth).toBe("Bearer BIZ-TOKEN");
    expect(calls[2].body).toMatchObject({
      messaging_product: "whatsapp",
      pin: setting("WHATSAPP_REGISTRATION_PIN"),
    });
    expect(setting("WHATSAPP_ACCESS_TOKEN")).toBe("BIZ-TOKEN");
    expect(setting("WHATSAPP_PHONE_NUMBER_ID")).toBe("444555666");
    expect(setting("WHATSAPP_BUSINESS_ACCOUNT_ID")).toBe("111222333");
    expect(setting("WHATSAPP_APP_SECRET")).toBe("app-secret");
    expect(setting("WHATSAPP_MOCK")).toBe("false");
    // Token is stored encrypted
    const row = await prisma.integrationSetting.findUniqueOrThrow({
      where: { key: "WHATSAPP_ACCESS_TOKEN" },
    });
    expect(row.value).not.toContain("BIZ-TOKEN");
  });

  it("still connects when the number is already registered, and stops on a bad code", async () => {
    await setUp();
    const reg = await completeEmbeddedSignup(
      { prisma, user, appUrl: "https://x", fetch: fakeMeta("/register").f },
      input,
    );
    expect(reg).toMatchObject({ registered: false });
    expect(setting("WHATSAPP_PHONE_NUMBER_ID")).toBe("444555666");
    resetIntegrationCache();
    await resetDatabase(prisma);
    await setUp();
    await expect(
      completeEmbeddedSignup(
        { prisma, user, appUrl: "https://x", fetch: fakeMeta("/oauth/").f },
        input,
      ),
    ).rejects.toThrow("Meta meldet: Nope");
    expect(setting("WHATSAPP_ACCESS_TOKEN")).toBeUndefined();
  });
});
