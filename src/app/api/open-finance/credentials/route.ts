import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { encryptSecret, maskClientId } from "@/lib/crypto/credentials";

const SaveCredsSchema = z.object({
  clientId: z.string().trim().min(6, "Client ID inválido").max(200),
  clientSecret: z.string().trim().min(6, "Client Secret inválido").max(300),
});

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const hasGlobalServerPluggy = Boolean(
      process.env.PLUGGY_CLIENT_ID && process.env.PLUGGY_CLIENT_SECRET
    );

    if (!user) {
      return NextResponse.json({
        authenticated: false,
        hasPersonalCredentials: false,
        hasGlobalServerPluggy,
        clientIdMasked: null,
      });
    }

    const { data } = await supabase
      .from("user_open_finance_credentials")
      .select("client_id_masked, updated_at")
      .eq("user_id", user.id)
      .maybeSingle();

    return NextResponse.json({
      authenticated: true,
      hasPersonalCredentials: Boolean(data),
      hasGlobalServerPluggy,
      clientIdMasked: data?.client_id_masked ?? null,
      updatedAt: data?.updated_at ?? null,
    });
  } catch (error) {
    console.error("Erro em GET /api/open-finance/credentials:", error);
    return NextResponse.json({ error: "Erro ao verificar credenciais." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Entre na sua conta real (não Modo Demo) para salvar suas chaves Pluggy." },
        { status: 401 }
      );
    }

    const parsed = SaveCredsSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
        { status: 400 }
      );
    }

    // Validate credentials against Pluggy API before storing them
    const verifyRes = await fetch("https://api.pluggy.ai/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientId: parsed.data.clientId,
        clientSecret: parsed.data.clientSecret,
      }),
    });

    if (!verifyRes.ok) {
      return NextResponse.json(
        {
          error:
            "A Pluggy recusou esse Client ID / Client Secret. Confira se copiou corretamente do Pluggy Passport.",
        },
        { status: 400 }
      );
    }

    const clientIdEncrypted = encryptSecret(parsed.data.clientId);
    const clientSecretEncrypted = encryptSecret(parsed.data.clientSecret);
    const clientIdMasked = maskClientId(parsed.data.clientId);

    const { error } = await supabase.from("user_open_finance_credentials").upsert(
      {
        user_id: user.id,
        provider: "meupluggy",
        client_id_masked: clientIdMasked,
        client_id_encrypted: clientIdEncrypted,
        client_secret_encrypted: clientSecretEncrypted,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );

    if (error) {
      console.error("Erro ao salvar credenciais Pluggy:", error);
      return NextResponse.json({ error: "Erro ao salvar credenciais no banco." }, { status: 500 });
    }

    return NextResponse.json({
      saved: true,
      clientIdMasked,
      message: "Credenciais Pluggy validadas e salvas com criptografia na sua conta!",
    });
  } catch (error) {
    console.error("Erro em POST /api/open-finance/credentials:", error);
    return NextResponse.json({ error: "Erro interno ao validar credenciais." }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    }

    await supabase.from("user_open_finance_credentials").delete().eq("user_id", user.id);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("Erro em DELETE /api/open-finance/credentials:", error);
    return NextResponse.json({ error: "Erro ao remover credenciais." }, { status: 500 });
  }
}
