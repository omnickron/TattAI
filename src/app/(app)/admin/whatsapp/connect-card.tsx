"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Card, CardTitle } from "@/components/ui";
import type { SignupConfig } from "@/lib/whatsapp/embedded-signup";
import { completeSignupAction } from "./signup-actions";

type FBLoginResponse = { authResponse?: { code?: string } | null };
declare global {
  interface Window {
    FB?: {
      init(opts: object): void;
      login(cb: (r: FBLoginResponse) => void, opts: object): void;
    };
    fbAsyncInit?: () => void;
  }
}

/** "Mit Facebook verbinden": WhatsApp Embedded Signup in Meta's popup. */
export function ConnectCard({
  config,
  connected,
}: {
  config: SignupConfig;
  connected: { phoneNumberId: string } | null;
}) {
  const [ready, setReady] = useState(false);
  const [confirm, setConfirm] = useState(!connected);
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const session = useRef<{ wabaId?: string; phoneNumberId?: string }>({});

  useEffect(() => {
    window.fbAsyncInit = () => {
      window.FB!.init({
        appId: config.appId,
        autoLogAppEvents: true,
        xfbml: false,
        version: config.apiVersion,
      });
      setReady(true);
    };
    if (window.FB) window.fbAsyncInit();
    else if (!document.getElementById("facebook-jssdk")) {
      const s = document.createElement("script");
      s.id = "facebook-jssdk";
      s.src = "https://connect.facebook.net/de_DE/sdk.js";
      s.async = true;
      s.crossOrigin = "anonymous";
      document.body.appendChild(s);
    }
    // Meta reports the chosen account and number via postMessage
    const onMessage = (e: MessageEvent) => {
      if (!/(^|\.)facebook\.com$/.test(new URL(e.origin).hostname)) return;
      try {
        const data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if (data?.type !== "WA_EMBEDDED_SIGNUP") return;
        if (data.event === "FINISH" || data.event === "FINISH_ONLY_WABA") {
          session.current = {
            wabaId: data.data?.waba_id,
            phoneNumberId: data.data?.phone_number_id,
          };
        } else if (data.event === "CANCEL") {
          setState({ ok: false, message: "Abgebrochen." });
        }
      } catch {
        // other messages from Facebook
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [config.appId, config.apiVersion]);

  const connect = () => {
    setState(null);
    session.current = {};
    window.FB!.login(
      (r) => {
        const code = r.authResponse?.code;
        if (!code) return setState({ ok: false, message: "Verbinden abgebrochen." });
        // The session message can arrive a moment after the login callback
        setTimeout(() => {
          const { wabaId, phoneNumberId } = session.current;
          if (!wabaId || !phoneNumberId)
            return setState({
              ok: false,
              message:
                "Meta hat kein WhatsApp-Konto mit Nummer gemeldet. Bitte den Ablauf bis zum Ende durchgehen.",
            });
          start(async () => setState(await completeSignupAction({ code, wabaId, phoneNumberId })));
        }, 800);
      },
      {
        config_id: config.configId,
        response_type: "code",
        override_default_response_type: true,
        extras: { setup: {}, sessionInfoVersion: "3" },
      },
    );
  };

  return (
    <Card className="mb-4">
      <CardTitle>WhatsApp-Nummer verbinden</CardTitle>
      <p className="mb-3 text-sm text-ink-soft">
        Meldet euch mit Facebook an und wählt euer WhatsApp-Business-Konto und die Nummer – NEEDL
        richtet den Rest selbst ein.
        {connected && " Aktuell ist bereits eine Nummer verbunden."}
      </p>
      {connected && (
        <label className="mb-3 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={confirm}
            onChange={(e) => setConfirm(e.target.checked)}
            className="mt-1"
          />
          <span>
            Ich weiß, dass die neue Verbindung die bisherige ersetzt. Vorlagen müssen für die neue
            Nummer ggf. neu angelegt werden.
          </span>
        </label>
      )}
      <Button type="button" onClick={connect} disabled={!ready || !confirm || pending}>
        {pending ? "Wird eingerichtet …" : "Mit Facebook verbinden"}
      </Button>
      {state && (
        <p
          role="status"
          className={state.ok ? "mt-3 text-sm text-emerald-700" : "mt-3 text-sm text-red-600"}
        >
          {state.message}
        </p>
      )}
    </Card>
  );
}
