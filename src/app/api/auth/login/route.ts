import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type CaptchaVerification = {
  success: boolean;
  hostname?: string;
  action?: string;
  score?: number;
};

export async function POST(request: Request) {
  const secret = process.env.RECAPTCHA_SECRET_KEY;
  const ownerEmail = process.env.APP_OWNER_EMAIL?.trim().toLowerCase();
  if (!secret || !ownerEmail) {
    return NextResponse.json({ error: "O login não está configurado no servidor." }, { status: 503 });
  }

  let body: { email?: unknown; password?: unknown; captchaToken?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Requisição inválida." }, { status: 400 });
  }

  if (
    typeof body.email !== "string" ||
    typeof body.password !== "string" ||
    typeof body.captchaToken !== "string" ||
    !body.email.trim() ||
    !body.password ||
    !body.captchaToken ||
    body.captchaToken.length > 4096
  ) {
    return NextResponse.json({ error: "Preencha e-mail, senha e reCAPTCHA." }, { status: 400 });
  }

  try {
    const verification = await fetch("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: body.captchaToken }),
      cache: "no-store",
    });
    if (!verification.ok) {
      return NextResponse.json({ error: "Não foi possível validar o reCAPTCHA. Tente novamente." }, { status: 502 });
    }

    const captcha = await verification.json() as CaptchaVerification;
    const requestHostname = new URL(request.url).hostname.toLowerCase();
    if (
      !captcha.success ||
      captcha.hostname?.toLowerCase() !== requestHostname ||
      captcha.action !== "login" ||
      typeof captcha.score !== "number" ||
      !Number.isFinite(captcha.score) ||
      captcha.score < 0.5 ||
      captcha.score > 1
    ) {
      return NextResponse.json({ error: "A verificação reCAPTCHA falhou. Tente novamente." }, { status: 400 });
    }

    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: body.email.trim(),
      password: body.password,
    });
    if (error || !data.user) {
      return NextResponse.json({ error: "E-mail ou senha inválidos." }, { status: 401 });
    }

    if (data.user.email?.trim().toLowerCase() !== ownerEmail) {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
      return NextResponse.json({ error: "Esta conta não está autorizada a usar o app." }, { status: 403 });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Falha ao entrar. Tente novamente." }, { status: 500 });
  }
}
