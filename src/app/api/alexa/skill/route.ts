import type { IncomingHttpHeaders } from "node:http";
import { SkillRequestSignatureVerifier, TimestampVerifier } from "ask-sdk-express-adapter";
import { NextResponse } from "next/server";
import { handleAlexaSkillRequest } from "@/lib/alexa-skill";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

type AlexaEnvelope = {
  session?: {
    application?: { applicationId?: string };
    attributes?: Record<string, unknown>;
  };
  context?: {
    System?: { application?: { applicationId?: string } };
  };
  request?: {
    type?: string;
    intent?: {
      name?: string;
      slots?: Record<string, { value?: string }>;
    };
  };
};

function speechResponse(text: string, shouldEndSession = true) {
  return {
    version: "1.0",
    response: {
      outputSpeech: { type: "PlainText", text },
      shouldEndSession,
    },
  };
}

export async function POST(request: Request) {
  const skillId = process.env.ALEXA_SKILL_ID?.trim();
  if (!skillId) {
    return NextResponse.json({ error: "ALEXA_SKILL_ID não está configurado." }, { status: 503 });
  }

  const rawBody = await request.text();
  const headers: IncomingHttpHeaders = {
    "signature-256": request.headers.get("signature-256") ?? request.headers.get("signature") ?? undefined,
    signaturecertchainurl: request.headers.get("signaturecertchainurl") ?? undefined,
  };
  try {
    await new SkillRequestSignatureVerifier().verify(rawBody, headers);
  } catch (error) {
    console.error("Alexa request signature verification failed", error);
    return NextResponse.json({ error: "Assinatura ou horário da requisição Alexa inválidos." }, { status: 401 });
  }
  try {
    await new TimestampVerifier().verify(rawBody);
  } catch (error) {
    console.error("Alexa request timestamp verification failed", error);
    return NextResponse.json({ error: "Assinatura ou horário da requisição Alexa inválidos." }, { status: 401 });
  }

  let envelope: AlexaEnvelope;
  try {
    envelope = JSON.parse(rawBody) as AlexaEnvelope;
  } catch {
    return NextResponse.json({ error: "Requisição Alexa não contém JSON válido." }, { status: 400 });
  }

  const applicationId =
    envelope.session?.application?.applicationId ??
    envelope.context?.System?.application?.applicationId;
  if (applicationId !== skillId) {
    return NextResponse.json({ error: "Esta requisição não pertence à skill LarEmDia." }, { status: 403 });
  }

  try {
    return NextResponse.json(await handleAlexaSkillRequest(createAdminClient(), envelope));
  } catch (error) {
    console.error("Alexa skill service is unavailable", error);
    return NextResponse.json(speechResponse("Não consegui acessar o LarEmDia. Confira as variáveis de servidor e tente novamente.", true));
  }
}
