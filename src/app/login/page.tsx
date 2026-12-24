"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Script from "next/script";
import { ArrowRight, Home, LoaderCircle, ShieldCheck } from "lucide-react";

declare global {
  interface Window {
    grecaptcha?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          "expired-callback": () => void;
          "error-callback": () => void;
        },
      ) => number;
      reset: (widgetId?: number) => void;
    };
  }
}

export default function LoginPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaReady, setCaptchaReady] = useState(false);
  const captchaContainer = useRef<HTMLDivElement>(null);
  const captchaWidget = useRef<number | null>(null);
  const siteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

  useEffect(() => {
    const reason = new URLSearchParams(window.location.search).get("error");
    if (reason === "configuration") {
      setError("Configure o Supabase e APP_OWNER_EMAIL no arquivo .env.local.");
    } else if (reason === "session") {
      setError("Sua sessão expirou ou não pôde ser validada. Entre novamente.");
    } else if (reason === "unauthorized") {
      setError("Este app é privado e esta conta não está autorizada.");
    }
  }, []);

  function renderCaptcha() {
    if (!siteKey || !captchaContainer.current || !window.grecaptcha || captchaWidget.current !== null) return;
    captchaWidget.current = window.grecaptcha.render(captchaContainer.current, {
      sitekey: siteKey,
      callback: (token) => {
        setCaptchaToken(token);
        setError("");
      },
      "expired-callback": () => setCaptchaToken(""),
      "error-callback": () => {
        setCaptchaToken("");
        setError("O reCAPTCHA não carregou. Verifique a conexão e tente novamente.");
      },
    });
    setCaptchaReady(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!captchaToken) {
      setError("Confirme o reCAPTCHA antes de entrar.");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData(event.currentTarget);
      const email = String(form.get("email") ?? "").trim();
      const password = String(form.get("password") ?? "");
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, captchaToken }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Não foi possível entrar.");
      window.location.replace("/");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível entrar.");
    } finally {
      setCaptchaToken("");
      if (captchaWidget.current !== null) window.grecaptcha?.reset(captchaWidget.current);
      setBusy(false);
    }
  }

  return (
    <>
    {siteKey && <Script
      src="https://www.google.com/recaptcha/api.js?render=explicit"
      strategy="afterInteractive"
      onReady={renderCaptcha}
      onError={() => setError("Não foi possível carregar o reCAPTCHA. Verifique a conexão e tente novamente.")}
    />}
    <main className="flex min-h-[100svh] items-center justify-center px-5 py-10">
      <section className="w-full max-w-md rounded-[28px] bg-white p-7 shadow-card sm:p-9">
        <div className="mb-7 flex items-center gap-3">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-ios-blue text-white">
            <Home size={25} />
          </div>
          <div>
            <p className="text-xl font-bold tracking-tight">LarEmDia</p>
            <p className="text-sm text-gray-500">Seu app pessoal de casa.</p>
          </div>
        </div>

        <h1 className="mb-1 text-lg font-semibold">Acesso privado</h1>
        <p className="mb-5 text-sm text-gray-500">Entre com a conta autorizada pelo proprietário do app.</p>
        <form onSubmit={submit} className="space-y-4">
          <label className="block text-sm font-medium">
            E-mail
            <input name="email" type="email" autoComplete="username" required className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 outline-none focus:border-ios-blue" />
          </label>
          <label className="block text-sm font-medium">
            Senha
            <input name="password" type="password" autoComplete="current-password" required className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 outline-none focus:border-ios-blue" />
          </label>
          <div className="space-y-2">
            {siteKey ? (
              <>
                <div ref={captchaContainer} className="min-h-[78px]" />
                {!captchaReady && <p className="text-xs text-gray-500">Carregando verificação…</p>}
              </>
            ) : (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-ios-red">
                Configure NEXT_PUBLIC_RECAPTCHA_SITE_KEY no .env.local.
              </p>
            )}
            <p className="flex items-center gap-1.5 text-xs text-gray-500"><ShieldCheck size={14} /> Verificação anti-robô do Google reCAPTCHA</p>
          </div>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-ios-red">{error}</p>}
          <button disabled={busy || !captchaToken} className="flex w-full items-center justify-center gap-2 rounded-xl bg-ios-blue py-3.5 font-semibold text-white disabled:opacity-60">
            {busy ? <LoaderCircle className="animate-spin" size={18} /> : <>Entrar <ArrowRight size={17} /></>}
          </button>
        </form>
      </section>
    </main>
    </>
  );
}
