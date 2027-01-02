import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/crypto/credentials";
import { getCurrentDateISO } from "@/lib/domain/money";

const SyncSchema = z.object({
  provider: z.enum(["pluggy", "meupluggy", "sandbox", "manual"]),
  externalItemId: z.string().max(128).nullable().optional(),
  institutionName: z.string().max(80).default("Banco"),
  forceRefresh: z.boolean().optional().default(true),
  monthsBack: z.number().int().min(1).max(12).optional().default(6),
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

interface NormalizedTransaction {
  externalId: string;
  externalAccountId?: string;
  description: string;
  amountCents: number;
  type: "income" | "expense";
  occurredOn: string;
  isCreditCard: boolean;
  installmentNumber: number | null;
  totalInstallments: number | null;
  pluggyCategory: string | null;
}

interface PluggyItemResponse {
  id?: string;
  status?: string;
  executionStatus?: string;
  lastUpdatedAt?: string | null;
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

interface PluggyTransaction {
  id: string;
  description?: string;
  descriptionRaw?: string;
  amount: number;
  date: string;
  type?: "DEBIT" | "CREDIT" | string;
  category?: string | null;
  creditCardMetadata?: {
    installmentNumber?: number | null;
    totalInstallments?: number | null;
    billId?: string | null;
  } | null;
}

function extractDayFromIso(iso: string | null | undefined, fallback: number): number {
  if (!iso) return fallback;
  const match = /^\d{4}-\d{2}-(\d{2})/.exec(iso);
  if (!match) return fallback;
  const day = Number(match[1]);
  return day >= 1 && day <= 31 ? day : fallback;
}

function getDateMonthsAgoISO(monthsBack: number): string {
  const now = new Date();
  now.setMonth(now.getMonth() - monthsBack);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildSandboxTransactions(institutionName: string): NormalizedTransaction[] {
  const today = getCurrentDateISO();
  const slug = institutionName.toLowerCase().replace(/[^a-z0-9]/g, "");
  const stamp = today.replace(/-/g, "");
  return [
    {
      externalId: `sandbox-${slug}-${stamp}-1`,
      description: `IFOOD *PADARIA CENTRAL ${institutionName.toUpperCase()}`,
      amountCents: 3250,
      type: "expense",
      occurredOn: today,
      isCreditCard: false,
      installmentNumber: null,
      totalInstallments: null,
      pluggyCategory: null,
    },
    {
      externalId: `sandbox-${slug}-${stamp}-2`,
      description: "UBER *TRIP HELP.UBER.COM",
      amountCents: 2890,
      type: "expense",
      occurredOn: today,
      isCreditCard: false,
      installmentNumber: null,
      totalInstallments: null,
      pluggyCategory: null,
    },
    {
      externalId: `sandbox-${slug}-${stamp}-3`,
      description: "PIX RECEBIDO CLIENTE FREELA",
      amountCents: 35000,
      type: "income",
      occurredOn: today,
      isCreditCard: false,
      installmentNumber: null,
      totalInstallments: null,
      pluggyCategory: null,
    },
  ];
}

export async function POST(request: Request) {
  try {
    const parsed = SyncSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "Payload de sincronização inválido." }, { status: 400 });
    }

    const { provider, externalItemId, institutionName, forceRefresh, monthsBack } = parsed.data;

    if (provider === "sandbox" || provider === "manual") {
      return NextResponse.json({
        mode: "sandbox",
        accounts: [],
        cards: [],
        transactions: buildSandboxTransactions(institutionName),
        diagnostics: {
          fromDate: getDateMonthsAgoISO(monthsBack),
          refreshTriggered: false,
          itemStatus: "UPDATED",
          lastUpdatedAt: new Date().toISOString(),
        },
      });
    }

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
        { error: "Falha ao autenticar na Pluggy. Confira seu Client ID e Client Secret." },
        { status: 502 }
      );
    }

    const { apiKey } = (await authRes.json()) as { apiKey?: string };
    if (!apiKey) {
      return NextResponse.json({ error: "API key da Pluggy ausente." }, { status: 502 });
    }

    // Step 1: Check item status & trigger fresh bank sync via PATCH /items/{id}
    // so new purchases don't wait 24h for Pluggy's automatic background refresh.
    let itemStatus = "UNKNOWN";
    let lastUpdatedAt: string | null = null;
    let refreshTriggered = false;

    try {
      const itemRes = await fetch(
        `https://api.pluggy.ai/items/${encodeURIComponent(externalItemId)}`,
        { headers: { "X-API-KEY": apiKey } }
      );
      if (itemRes.ok) {
        const itemData = (await itemRes.json()) as PluggyItemResponse;
        itemStatus = itemData.status ?? "UNKNOWN";
        lastUpdatedAt = itemData.lastUpdatedAt ?? null;

        const lastMs = lastUpdatedAt ? Date.parse(lastUpdatedAt) : 0;
        const staleMinutes = lastMs ? (Date.now() - lastMs) / 60000 : 999;

        if (forceRefresh && itemStatus !== "UPDATING" && staleMinutes >= 3) {
          const patchRes = await fetch(
            `https://api.pluggy.ai/items/${encodeURIComponent(externalItemId)}`,
            {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                "X-API-KEY": apiKey,
              },
              body: JSON.stringify({}),
            }
          );
          if (patchRes.ok) {
            refreshTriggered = true;
            // Poll briefly (up to ~6s) so fast Open Finance connectors finish before we read
            for (let waitStep = 0; waitStep < 3; waitStep++) {
              await sleep(2000);
              const pollRes = await fetch(
                `https://api.pluggy.ai/items/${encodeURIComponent(externalItemId)}`,
                { headers: { "X-API-KEY": apiKey } }
              );
              if (pollRes.ok) {
                const polled = (await pollRes.json()) as PluggyItemResponse;
                itemStatus = polled.status ?? itemStatus;
                lastUpdatedAt = polled.lastUpdatedAt ?? lastUpdatedAt;
                if (itemStatus === "UPDATED" || itemStatus === "LOGIN_ERROR" || itemStatus === "OUTDATED") {
                  break;
                }
              }
            }
          } else {
            await patchRes.text().catch(() => undefined);
          }
        }
      } else {
        await itemRes.text().catch(() => undefined);
      }
    } catch {
      // Best-effort refresh; proceed to read available Pluggy data
    }

    // Step 2: Fetch accounts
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

    const fromDate = getDateMonthsAgoISO(monthsBack);
    const toDate = getCurrentDateISO();

    const normalizedAccounts: NormalizedAccount[] = [];
    const normalizedCards: NormalizedCard[] = [];
    const allTxs: NormalizedTransaction[] = [];
    const seenCardKeys = new Set<string>();
    const accountIds = new Set<string>();
    const txErrors: string[] = [];

    for (const acc of rawAccounts) {
      accountIds.add(acc.id);
      const balanceCents = Math.round((acc.balance ?? 0) * 100);
      const isCreditAcc = acc.type === "CREDIT";

      if (isCreditAcc) {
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

      // Fetch full 6-month history with pagination (pageSize=500, up to 5 pages = 2500 txs/account)
      for (let page = 1; page <= 5; page++) {
        const txUrl = `https://api.pluggy.ai/transactions?accountId=${encodeURIComponent(
          acc.id
        )}&from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(
          toDate
        )}&pageSize=500&page=${page}`;
        const txRes = await fetch(txUrl, { headers: { "X-API-KEY": apiKey } });
        if (!txRes.ok) {
          const errText = await txRes.text().catch(() => "");
          txErrors.push(`${acc.name}: HTTP ${txRes.status} ${errText.slice(0, 120)}`);
          break;
        }
        const txData = (await txRes.json()) as {
          results?: PluggyTransaction[];
          totalPages?: number;
        };
        const results = txData.results ?? [];
        for (const t of results) {
          const baseDesc = (t.description || t.descriptionRaw || "Movimentação bancária").trim();
          const instNum = t.creditCardMetadata?.installmentNumber ?? null;
          const instTotal = t.creditCardMetadata?.totalInstallments ?? null;
          const hasInstallmentSuffix =
            instNum &&
            instTotal &&
            instTotal > 1 &&
            !/\d+\s*\/\s*\d+/.test(baseDesc);
          const finalDesc = hasInstallmentSuffix
            ? `${baseDesc} PARC ${instNum}/${instTotal}`
            : baseDesc;

          const isExpense = isCreditAcc
            ? t.amount > 0 && t.type !== "CREDIT"
            : t.type === "DEBIT" || t.amount < 0;

          allTxs.push({
            externalId: t.id,
            externalAccountId: acc.id,
            description: finalDesc,
            amountCents: Math.round(Math.abs(t.amount) * 100),
            type: isExpense ? "expense" : "income",
            occurredOn: (t.date || toDate).slice(0, 10),
            isCreditCard: isCreditAcc,
            installmentNumber: instNum,
            totalInstallments: instTotal,
            pluggyCategory: t.category ?? null,
          });
        }
        const totalPages = txData.totalPages ?? page;
        if (results.length < 500 || page >= totalPages) break;
      }
    }

    // Extra / digital cards returned only by the credit-cards endpoint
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
      diagnostics: {
        fromDate,
        toDate,
        accountsFound: rawAccounts.length,
        transactionsFetched: allTxs.length,
        creditCardTransactionsFetched: allTxs.filter((t) => t.isCreditCard).length,
        refreshTriggered,
        itemStatus,
        lastUpdatedAt,
        txErrors,
      },
    });
  } catch (error) {
    console.error("Erro em /api/open-finance/sync:", error);
    return NextResponse.json({ error: "Erro ao sincronizar banco." }, { status: 500 });
  }
}
