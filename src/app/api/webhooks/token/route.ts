import { NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { createClient } from "@/lib/supabase/server";

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ authenticated: false, hasToken: false });
    }

    const { data } = await supabase
      .from("user_webhook_tokens")
      .select("token_prefix, default_account_id, is_active, last_used_at, created_at")
      .eq("user_id", user.id)
      .maybeSingle();

    return NextResponse.json({
      authenticated: true,
      hasToken: Boolean(data?.is_active),
      tokenPrefix: data?.token_prefix ?? null,
      defaultAccountId: data?.default_account_id ?? null,
      lastUsedAt: data?.last_used_at ?? null,
    });
  } catch (error) {
    console.error("Erro em GET /api/webhooks/token:", error);
    return NextResponse.json({ error: "Erro ao consultar token." }, { status: 500 });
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
        { error: "Entre na sua conta real para gerar seu webhook pessoal." },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as { defaultAccountId?: string | null };
    const rawToken = `fin_wh_${randomBytes(24).toString("hex")}`;
    const tokenHash = sha256(rawToken);
    const tokenPrefix = `${rawToken.slice(0, 12)}••••${rawToken.slice(-4)}`;

    const { error } = await supabase.from("user_webhook_tokens").upsert(
      {
        user_id: user.id,
        token_hash: tokenHash,
        token_prefix: tokenPrefix,
        default_account_id: body.defaultAccountId ?? null,
        is_active: true,
      },
      { onConflict: "user_id" }
    );

    if (error) {
      console.error("Erro ao gerar webhook token:", error);
      return NextResponse.json({ error: "Erro ao salvar token." }, { status: 500 });
    }

    return NextResponse.json({
      token: rawToken,
      tokenPrefix,
      message: "Token gerado! Copie agora — ele não será exibido novamente por segurança.",
    });
  } catch (error) {
    console.error("Erro em POST /api/webhooks/token:", error);
    return NextResponse.json({ error: "Erro interno ao gerar token." }, { status: 500 });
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

    await supabase.from("user_webhook_tokens").delete().eq("user_id", user.id);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("Erro em DELETE /api/webhooks/token:", error);
    return NextResponse.json({ error: "Erro ao revogar token." }, { status: 500 });
  }
}
