import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { z } from "zod";

const WebhookSchema = z.object({
  event: z.string().min(1).max(128),
  itemId: z.string().max(128).optional(),
  eventId: z.string().max(128).optional(),
});

function verifySecret(headerVal: string | null, expected: string): boolean {
  if (!headerVal) return false;
  const a = Buffer.from(headerVal);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  try {
    // Fail-closed: never accept webhook calls unless PLUGGY_WEBHOOK_SECRET is configured
    const webhookSecret = process.env.PLUGGY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return NextResponse.json(
        { error: "Webhook Open Finance não configurado no servidor." },
        { status: 503 }
      );
    }

    const provided = request.headers.get("x-pluggy-webhook-secret");
    if (!verifySecret(provided, webhookSecret)) {
      return NextResponse.json({ error: "Assinatura inválida." }, { status: 401 });
    }

    const parsed = WebhookSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "Evento inválido." }, { status: 400 });
    }

    return NextResponse.json({
      received: true,
      event: parsed.data.event,
      itemId: parsed.data.itemId ?? null,
    });
  } catch (error) {
    console.error("Erro em /api/open-finance/webhook:", error);
    return NextResponse.json({ error: "Erro interno no webhook." }, { status: 500 });
  }
}
