import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/crypto/credentials";

const RequestSchema = z.object({
  itemId: z.string().min(1).max(128).optional(),
});

export async function POST(request: Request) {
  try {
    const body = RequestSchema.safeParse(await request.json().catch(() => ({})));
    if (!body.success) {
      return NextResponse.json({ error: "Parâmetros inválidos." }, { status: 400 });
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    let clientId = "";
    let clientSecret = "";

    // Priority 1: personal encrypted Pluggy credentials saved by the user
    if (user) {
      const { data: userCreds } = await supabase
        .from("user_open_finance_credentials")
        .select("client_id_encrypted, client_secret_encrypted")
        .eq("user_id", user.id)
        .maybeSingle();
      if (userCreds?.client_id_encrypted && userCreds?.client_secret_encrypted) {
        try {
          clientId = decryptSecret(userCreds.client_id_encrypted);
          clientSecret = decryptSecret(userCreds.client_secret_encrypted);
        } catch {
          return NextResponse.json(
            { error: "Erro ao ler suas credenciais salvas. Salve-as novamente na aba Bancos." },
            { status: 500 }
          );
        }
      }
    }

    // Priority 2: global server credentials
    if (!clientId || !clientSecret) {
      clientId = process.env.PLUGGY_CLIENT_ID || "";
      clientSecret = process.env.PLUGGY_CLIENT_SECRET || "";
    }

    if (!clientId || !clientSecret) {
      return NextResponse.json({
        mode: "sandbox",
        accessToken: null,
        message:
          "Modo Sandbox gratuito ativo. Para conectar bancos reais grátis, configure PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET do MeuPluggy.",
      });
    }

    if (!user) {
      return NextResponse.json({ error: "Autenticação necessária." }, { status: 401 });
    }

    if (body.data.itemId) {
      const { data: ownedConnection } = await supabase
        .from("bank_connections")
        .select("id")
        .eq("user_id", user.id)
        .eq("external_item_id", body.data.itemId)
        .maybeSingle();

      if (!ownedConnection) {
        return NextResponse.json({ error: "Conexão bancária não encontrada." }, { status: 403 });
      }
    }

    const authRes = await fetch("https://api.pluggy.ai/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId, clientSecret }),
    });

    if (!authRes.ok) {
      return NextResponse.json(
        { error: "Falha ao autenticar na Pluggy. Verifique as credenciais." },
        { status: 502 }
      );
    }

    const authJson = (await authRes.json()) as { apiKey?: string };
    if (!authJson.apiKey) {
      return NextResponse.json({ error: "Token da Pluggy ausente." }, { status: 502 });
    }

    const webhookUrl = process.env.NEXT_PUBLIC_APP_URL
      ? `${process.env.NEXT_PUBLIC_APP_URL}/api/open-finance/webhook`
      : undefined;

    const connectRes = await fetch("https://api.pluggy.ai/connect_token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-KEY": authJson.apiKey,
      },
      body: JSON.stringify({
        itemId: body.data.itemId,
        options: {
          clientUserId: user.id,
          webhookUrl,
        },
      }),
    });

    if (!connectRes.ok) {
      return NextResponse.json(
        { error: "Não foi possível gerar o Connect Token da Pluggy." },
        { status: 502 }
      );
    }

    const connectJson = (await connectRes.json()) as { accessToken?: string };
    return NextResponse.json({
      mode: "pluggy",
      accessToken: connectJson.accessToken ?? null,
    });
  } catch (error) {
    console.error("Erro em /api/open-finance/connect-token:", error);
    return NextResponse.json({ error: "Erro interno ao conectar Open Finance." }, { status: 500 });
  }
}
