import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/crypto/credentials";
import { getCurrentDateISO } from "@/lib/domain/money";

const SyncSchema = z.object({
  provider: z.enum(["pluggy", "meupluggy", "sandbox", "manual"]),
  externalItemId: z.string().max(128).nullable().optional(),
  institutionName: z.string().max(80).default("Banco"),
});

interface NormalizedAccount {
  externalId: string;
  name: string;
  type: "checking" | "savings" | "investment" | "credit_card";
  balanceCents: number;
}

interface NormalizedCard {
  externalAccountId: string;
  name: string;
  bankName: string;
  lastFour: string;
  creditLimitCents: number;
  closingDay: number;
  dueDay: number;
  balanceCents: number;
}

interface PluggyCreditCard {
  id: string;
  accountId?: string | null;
  account_id?: string | null;
  name?: string;
  number?: string | null;
  balance?: number | null;
  creditLimit?: number | null;
  creditData?: {
    creditLimit?: number | null;
    balanceCloseDate?: string | null;
    balanceDueDate?: string | null;
  } | null;
  balanceCloseDate?: string | null;
  balanceDueDate?: string | null;
}

interface NormalizedTransaction {
  externalId: string;
  externalAccountId?: string;
  description: string;
  amountCents: number;
  type: "income" | "expense";
  occurredOn: string;
}

interface PluggyAccount {
  id: string;
  type: "BANK" | "CREDIT" | string;
  subtype?: string;
  name: string;
  number?: string;
  balance: number;
  creditData?: {
    creditLimit?: number | null;
    availableCreditLimit?: number | null;
    balanceCloseDate?: string | null;
    balanceDueDate?: string | null;
  } | null;
}

interface PluggyTransaction {
  id: string;
  description?: string;
  descriptionRaw?: string;
  amount: number;
  date: string;
  type?: "DEBIT" | "CREDIT" | string;
  creditCardMetadata?: {
    installmentNumber?: number | null;
    totalInstallments?: number | null;
  } | null;
}

function extractDayFromIso(iso: string | null | undefined, fallback: number): number {
  if (!iso) return fallback;
  const match = /^\d{4}-\d{2}-(\d{2})/.exec(iso);
  if (!match) return fallback;
  const day = Number(match[1]);
  return day >= 1 && day <= 31 ? day : fallback;
}

function buildSandboxTransactions(institutionName: string): NormalizedTransaction[] {
  const today = getCurrentDateISO();
  const slug = institutionName.toLowerCase().replace(/[^a-z0-9]/g, "");
  const stamp = today.replace(/-/g, "");
  return [
    {
      externalId: `sandbox-${slug}-${stamp}-1`,
      description: `PIX ENVIADO PADARIA CENTRAL ${institutionName.toUpperCase()}`,
      amountCents: 3250,
      type: "expense",
      occurredOn: today,
    },
    {
      externalId: `sandbox-${slug}-${stamp}-2`,
      description: "UBER *TRIP HELP.UBER.COM",
      amountCents: 2890,
      type: "expense",
      occurredOn: today,
    },
    {
      externalId: `sandbox-${slug}-${stamp}-3`,
      description: "PIX RECEBIDO CLIENTE FREELA",
      amountCents: 35000,
      type: "income",
      occurredOn: today,
    },
  ];
}

export async function POST(request: Request) {
  try {
    const parsed = SyncSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "Payload de sincronização inválido." }, { status: 400 });
    }

    const { provider, externalItemId, institutionName } = parsed.data;

    // Sandbox/manual providers return synthetic data only and never touch Pluggy secrets
    if (provider === "sandbox" || provider === "manual") {
      return NextResponse.json({
        mode: "sandbox",
        accounts: [],
        cards: [],
        transactions: buildSandboxTransactions(institutionName),
      });
    }

    // Real Pluggy / MeuPluggy sync requires verified Supabase authentication AND item ownership
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Entre na sua conta real (não Modo Demo) para sincronizar com a Pluggy." },
        { status: 401 }
      );
    }

    if (!externalItemId) {
      return NextResponse.json({ error: "ID da conexão (itemId) da Pluggy ausente." }, { status: 400 });
    }

    const { data: ownedConnection } = await supabase
      .from("bank_connections")
      .select("id")
      .eq("user_id", user.id)
      .eq("external_item_id", externalItemId)
      .maybeSingle();

    if (!ownedConnection) {
      return NextResponse.json({ error: "Conexão bancária não pertence ao usuário." }, { status: 403 });
    }

    // Priority 1: Logged-in user's personal encrypted Pluggy Passport credentials (zero code for end users!)
    let clientId = "";
    let clientSecret = "";

    const { data: userCreds } = await supabase
      .from("user_open_finance_credentials")
      .select("client_id_encrypted, client_secret_encrypted")
      .eq("user_id", user.id)
      .maybeSingle();

    if (userCreds?.client_id_encrypted && userCreds?.client_secret_encrypted) {
      try {
        clientId = decryptSecret(userCreds.client_id_encrypted);
        clientSecret = decryptSecret(userCreds.client_secret_encrypted);
      } catch (decErr) {
        console.error("Erro ao descriptografar credenciais Pluggy do usuário:", decErr);
        return NextResponse.json(
          { error: "Erro ao ler suas credenciais salvas. Salve-as novamente na aba Bancos." },
          { status: 500 }
        );
      }
    } else {
      // Priority 2: Global server Pluggy credentials (if configured on the host)
      clientId = process.env.PLUGGY_CLIENT_ID || "";
      clientSecret = process.env.PLUGGY_CLIENT_SECRET || "";
    }

    if (!clientId || !clientSecret) {
      return NextResponse.json(
        {
          error:
            "Configure seu Client ID e Client Secret do Pluggy Passport na tela Bancos para sincronizar bancos reais.",
        },
        { status: 503 }
      );
    }

    const authRes = await fetch("https://api.pluggy.ai/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId, clientSecret }),
    });

    if (!authRes.ok) {
      return NextResponse.json(
        { error: "Falha ao autenticar na Pluggy. Confira PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET." },
        { status: 502 }
      );
    }

    const { apiKey } = (await authRes.json()) as { apiKey?: string };
    if (!apiKey) {
      return NextResponse.json({ error: "API key da Pluggy ausente." }, { status: 502 });
    }

    const accRes = await fetch(
      `https://api.pluggy.ai/accounts?itemId=${encodeURIComponent(externalItemId)}`,
      { headers: { "X-API-KEY": apiKey } }
    );
    if (!accRes.ok) {
      return NextResponse.json(
        { error: "Falha ao buscar contas na Pluggy. Verifique se o itemId está correto e ativo." },
        { status: 502 }
      );
    }

    const accData = (await accRes.json()) as { results?: PluggyAccount[] };
    const rawAccounts = accData.results ?? [];

    // Credit card metadata endpoint (best effort): fills brand/number/limit for
    // cards when the account payload has no number, and exposes extra/digital
    // cards that are not listed as regular accounts.
    let creditCards: PluggyCreditCard[] = [];
    try {
      const ccRes = await fetch(
        `https://api.pluggy.ai/credit-cards?itemId=${encodeURIComponent(externalItemId)}`,
        { headers: { "X-API-KEY": apiKey } }
      );
      if (ccRes.ok) {
        const ccJson = (await ccRes.json()) as
          | { results?: PluggyCreditCard[] }
          | PluggyCreditCard[];
        if (Array.isArray(ccJson)) {
          creditCards = ccJson;
        } else if (Array.isArray(ccJson.results)) {
          creditCards = ccJson.results;
        }
      } else {
        await ccRes.text().catch(() => undefined);
      }
    } catch {
      creditCards = [];
    }
    const ccByAccountId = new Map<string, PluggyCreditCard>();
    for (const cc of creditCards) {
      const accId = cc.accountId || cc.account_id;
      if (accId) ccByAccountId.set(accId, cc);
    }

    const normalizedAccounts: NormalizedAccount[] = [];
    const normalizedCards: NormalizedCard[] = [];
    const allTxs: NormalizedTransaction[] = [];
    const seenCardKeys = new Set<string>();
    const accountIds = new Set<string>();

    for (const acc of rawAccounts) {
      accountIds.add(acc.id);
      const balanceCents = Math.round((acc.balance ?? 0) * 100);

      if (acc.type === "CREDIT") {
        const cc = ccByAccountId.get(acc.id);
        const numberRaw = String(acc.number ?? cc?.number ?? "").replace(/\D/g, "");
        const lastFourRaw = numberRaw.slice(-4);
        const limitRaw =
          acc.creditData?.creditLimit ??
          cc?.creditLimit ??
          cc?.creditData?.creditLimit ??
          0;
        const card: NormalizedCard = {
          externalAccountId: acc.id,
          name: acc.name || cc?.name || `Cartão ${institutionName}`,
          bankName: institutionName,
          lastFour: lastFourRaw.length === 4 ? lastFourRaw : "0000",
          creditLimitCents: Math.max(0, Math.round(limitRaw * 100)),
          closingDay: extractDayFromIso(
            acc.creditData?.balanceCloseDate ??
              cc?.creditData?.balanceCloseDate ??
              cc?.balanceCloseDate,
            25
          ),
          dueDay: extractDayFromIso(
            acc.creditData?.balanceDueDate ?? cc?.creditData?.balanceDueDate ?? cc?.balanceDueDate,
            5
          ),
          balanceCents: Math.max(
            0,
            Math.abs(balanceCents) || Math.abs(Math.round((cc?.balance ?? 0) * 100))
          ),
        };
        const key = `${card.lastFour}::${card.name.toLowerCase()}`;
        seenCardKeys.add(key);
        normalizedCards.push(card);
      } else {
        const sub = (acc.subtype ?? "").toUpperCase();
        const mappedType: NormalizedAccount["type"] =
          sub === "SAVINGS_ACCOUNT" ? "savings" : "checking";
        normalizedAccounts.push({
          externalId: acc.id,
          name: acc.name || `Conta ${institutionName}`,
          type: mappedType,
          balanceCents,
        });
      }

      for (let page = 1; page <= 12; page++) {
        const txRes = await fetch(
          `https://api.pluggy.ai/transactions?accountId=${encodeURIComponent(acc.id)}&pageSize=100&page=${page}`,
          { headers: { "X-API-KEY": apiKey } }
        );
        if (!txRes.ok) {
          await txRes.text().catch(() => undefined);
          break;
        }
        const txData = (await txRes.json()) as { results?: PluggyTransaction[] };
        const results = txData.results ?? [];
        for (const t of results) {
          const baseDesc = (t.description || t.descriptionRaw || "Movimentação bancária").trim();
          const instNum = t.creditCardMetadata?.installmentNumber;
          const instTotal = t.creditCardMetadata?.totalInstallments;
          const hasInstallmentSuffix =
            instNum &&
            instTotal &&
            instTotal > 1 &&
            !/\d+\s*\/\s*\d+/.test(baseDesc);
          const finalDesc = hasInstallmentSuffix
            ? `${baseDesc} PARC ${instNum}/${instTotal}`
            : baseDesc;

          const isExpense =
            acc.type === "CREDIT"
              ? t.amount > 0 && t.type !== "CREDIT"
              : t.type === "DEBIT" || t.amount < 0;

          allTxs.push({
            externalId: t.id,
            externalAccountId: acc.id,
            description: finalDesc,
            amountCents: Math.round(Math.abs(t.amount) * 100),
            type: isExpense ? "expense" : "income",
            occurredOn: (t.date || getCurrentDateISO()).slice(0, 10),
          });
        }
        if (results.length < 100) break;
      }
    }

    // Extra / digital cards returned only by the credit-cards endpoint.
    for (const cc of creditCards) {
      const accId = cc.accountId || cc.account_id || "";
      if (accId && accountIds.has(accId)) continue;
      const numberRaw = String(cc.number ?? "").replace(/\D/g, "");
      const lastFourRaw = numberRaw.slice(-4);
      const card: NormalizedCard = {
        externalAccountId: accId || cc.id,
        name: cc.name || `Cartão ${institutionName}`,
        bankName: institutionName,
        lastFour: lastFourRaw.length === 4 ? lastFourRaw : "0000",
        creditLimitCents: Math.max(
          0,
          Math.round((cc.creditLimit ?? cc.creditData?.creditLimit ?? 0) * 100)
        ),
        closingDay: extractDayFromIso(
          cc.creditData?.balanceCloseDate ?? cc.balanceCloseDate,
          25
        ),
        dueDay: extractDayFromIso(cc.creditData?.balanceDueDate ?? cc.balanceDueDate, 5),
        balanceCents: Math.max(0, Math.abs(Math.round((cc.balance ?? 0) * 100))),
      };
      const key = `${card.lastFour}::${card.name.toLowerCase()}`;
      if (seenCardKeys.has(key)) continue;
      seenCardKeys.add(key);
      normalizedCards.push(card);
    }

    return NextResponse.json({
      mode: "pluggy",
      accounts: normalizedAccounts,
      cards: normalizedCards,
      transactions: allTxs,
    });
  } catch (error) {
    console.error("Erro em /api/open-finance/sync:", error);
    return NextResponse.json({ error: "Erro ao sincronizar banco." }, { status: 500 });
  }
}
