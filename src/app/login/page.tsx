"use client";

import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, Home, LoaderCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const form = new FormData(event.currentTarget);
      const email = String(form.get("email") ?? "").trim();
      const password = String(form.get("password") ?? "");
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) throw signInError;
      window.location.replace("/");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível entrar.");
    } finally {
      setBusy(false);
    }
  }

  return (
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
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-ios-red">{error}</p>}
          <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-ios-blue py-3.5 font-semibold text-white disabled:opacity-60">
            {busy ? <LoaderCircle className="animate-spin" size={18} /> : <>Entrar <ArrowRight size={17} /></>}
          </button>
        </form>
      </section>
    </main>
  );
}
