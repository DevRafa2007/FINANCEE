import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { parseBRLToCents, getCurrentDateISO } from "@/lib/domain/money";

const CaptureSchema = z.object({
  valor: z.union([z.string(), z.number()]).optional(),
  amount: z.union([z.string(), z.number()]).optional(),
  amountCents: z.number().int().optional(),
  estabelecimento: z.string().max(160).optional(),
  descricao: z.string().max(160).optional(),
  description: z.string().max(160).optional(),
  tipo: z.enum(["expense", "income", "gasto", "receita"]).optional(),
  data: z.string().max(32).optional(),
});

function extractToken(request: Request): string | null {
  const headerToken = request.headers.get("x-financee-token");
  if (headerToken?.trim()) return headerToken.trim();
  const auth = request.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const rawToken = extractToken(request);
    if (!rawToken || !rawToken.startsWith("fin_wh_")) {
      return NextResponse.json(
        { error: "Token ausente ou inválido. Envie no header Authorization: Bearer fin_wh_..." },
        { status: 401 }
      );
    }

    const parsed = CaptureSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
    }

    const d = parsed.data;
    let amountCents = 0;
    if (typeof d.amountCents === "number" && d.amountCents > 0) {
      amountCents = Math.round(d.amountCents);
    } else {
      const rawVal = d.valor ?? d.amount;
      if (typeof rawVal === "number") {
        amountCents = Math.round(Math.abs(rawVal) * 100);
      } else if (typeof rawVal === "string") {
        amountCents = Math.abs(parseBRLToCents(rawVal));
      }
    }

    if (amountCents <= 0) {
      return NextResponse.json(
        { error: "Informe um valor positivo em `valor` (ex.: \"45,90\") ou `amount`." },
        { status: 400 }
      );
    }

    const description = (
      d.estabelecimento ||
      d.descricao ||
      d.description ||
      "Compra capturada no celular"
    ).trim();

    const txType =
      d.tipo === "income" || d.tipo === "receita" ? "income" : "expense";

    const dateMatch = d.data ? /^(\d{4}-\d{2}-\d{2})/.exec(d.data.trim()) : null;
    const occurredOn = dateMatch ? dateMatch[1] : getCurrentDateISO();

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
      return NextResponse.json({ error: "Supabase não configurado." }, { status: 503 });
    }

    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const supabase = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await supabase.rpc("ingest_mobile_webhook_tx", {
      p_token_hash: tokenHash,
      p_description: description,
      p_amount_cents: amountCents,
      p_type: txType,
      p_occurred_on: occurredOn,
    });

    if (error) {
      console.error("Erro no RPC ingest_mobile_webhook_tx:", error);
      return NextResponse.json({ error: "Erro ao registrar transação." }, { status: 500 });
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.inserted_id) {
      return NextResponse.json({ error: "Token inválido ou revogado." }, { status: 401 });
    }

    return NextResponse.json({
      ok: true,
      transactionId: row.inserted_id,
      amountCents,
      description,
      occurredOn,
    });
  } catch (error) {
    console.error("Erro em /api/webhooks/mobile-capture:", error);
    return NextResponse.json({ error: "Erro interno ao capturar gasto." }, { status: 500 });
  }
}
