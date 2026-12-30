import { describe, expect, it } from "vitest";
import {
  applyLabelRules,
  detectInternalTransferPairs,
  parseCSV,
  parseOFX,
} from "../ofx-csv";

describe("ofx-csv domain engine", () => {
  describe("parseOFX", () => {
    it("parses SGML-style OFX 1.x bank statements with timezone dates", () => {
      const sgmlOfx = `
OFXHEADER:100
<OFX>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <STMTRS>
        <BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>DEBIT
            <DTPOSTED>20260512100000[-3:BRT]
            <TRNAMT>-89.90
            <FITID>FIT-001
            <MEMO>IFOOD *IFOOD RESTAURANTE
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>CREDIT
            <DTPOSTED>20260505080000[-3:BRT]
            <TRNAMT>4500.00
            <FITID>FIT-002
            <NAME>SALARIO ACME LTDA
          </STMTTRN>
        </BANKTRANLIST>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
</OFX>`;

      const txs = parseOFX(sgmlOfx);
      expect(txs).toEqual([
        {
          externalId: "FIT-001",
          occurredOn: "2026-05-12",
          amountCents: -8990,
          type: "expense",
          bankDescription: "IFOOD *IFOOD RESTAURANTE",
        },
        {
          externalId: "FIT-002",
          occurredOn: "2026-05-05",
          amountCents: 450000,
          type: "income",
          bankDescription: "SALARIO ACME LTDA",
        },
      ]);
    });

    it("parses XML-style OFX 2.x and handles positive DEBIT amounts", () => {
      const xmlOfx = `
<OFX>
  <STMTTRN>
    <TRNTYPE>DEBIT</TRNTYPE>
    <DTPOSTED>20260601</DTPOSTED>
    <TRNAMT>120.50</TRNAMT>
    <NAME>SPOTIFY</NAME>
    <MEMO>ASSINATURA MENSAL</MEMO>
  </STMTTRN>
</OFX>`;

      const txs = parseOFX(xmlOfx);
      expect(txs).toHaveLength(1);
      expect(txs[0]).toMatchObject({
        occurredOn: "2026-06-01",
        amountCents: -12050,
        type: "expense",
        bankDescription: "SPOTIFY - ASSINATURA MENSAL",
      });
      expect(txs[0].externalId.length).toBeGreaterThan(0);
    });
  });

  describe("parseCSV", () => {
    it("parses semicolon-delimited Brazilian CSV (Inter / Itaú style)", () => {
      const brCsv = `\uFEFFData;Descrição;Valor
15/05/2026;"SUPERMERCADO EXTRA, LOJA 04";"-342,80"
05/05/2026;PIX RECEBIDO CLIENTE;1.250,00`;

      const txs = parseCSV(brCsv);
      expect(txs).toHaveLength(2);
      expect(txs[0]).toMatchObject({
        occurredOn: "2026-05-15",
        amountCents: -34280,
        type: "expense",
        bankDescription: "SUPERMERCADO EXTRA, LOJA 04",
      });
      expect(txs[1]).toMatchObject({
        occurredOn: "2026-05-05",
        amountCents: 125000,
        type: "income",
        bankDescription: "PIX RECEBIDO CLIENTE",
      });
    });

    it("parses comma-delimited Nubank-style CSV with ISO dates and identifiers", () => {
      const nubankCsv = `date,title,amount,identificador
2026-05-10,Uber *Trip,-28.50,nu-1001
2026-05-11,Transferencia Recebida,500.00,nu-1002`;

      const txs = parseCSV(nubankCsv);
      expect(txs).toEqual([
        {
          externalId: "nu-1001",
          occurredOn: "2026-05-10",
          amountCents: -2850,
          type: "expense",
          bankDescription: "Uber *Trip",
        },
        {
          externalId: "nu-1002",
          occurredOn: "2026-05-11",
          amountCents: 50000,
          type: "income",
          bankDescription: "Transferencia Recebida",
        },
      ]);
    });

    it("returns empty array for empty or invalid CSV", () => {
      expect(parseCSV("")).toEqual([]);
      expect(parseCSV("ColA,ColB\n1,2")).toEqual([]);
    });
  });

  describe("applyLabelRules", () => {
    const rules = [
      {
        matchPattern: "inactive",
        matchType: "contains" as const,
        targetLabel: "Ignorado",
        categoryId: "cat-0",
        isActive: false,
      },
      {
        matchPattern: "uber",
        matchType: "starts_with" as const,
        targetLabel: "Uber / Transporte",
        categoryId: "cat-transport",
        isActive: true,
      },
      {
        matchPattern: "cafe",
        matchType: "contains" as const,
        targetLabel: "Cafeteria",
        categoryId: "cat-food",
        isActive: true,
      },
      {
        matchPattern: "spotify br",
        matchType: "exact" as const,
        targetLabel: "Spotify",
        categoryId: null,
        isActive: true,
      },
    ];

    it("matches active rules across starts_with, contains (accent-insensitive), and exact", () => {
      expect(applyLabelRules("UBER *TRIP HELP.UBER.COM", rules)).toEqual({
        userLabel: "Uber / Transporte",
        categoryId: "cat-transport",
      });

      expect(applyLabelRules("PADARIA CAFÉ DO CENTRO", rules)).toEqual({
        userLabel: "Cafeteria",
        categoryId: "cat-food",
      });

      expect(applyLabelRules("SPOTIFY BR", rules)).toEqual({
        userLabel: "Spotify",
        categoryId: null,
      });

      expect(applyLabelRules("INACTIVE MERCHANT", rules)).toBeNull();
      expect(applyLabelRules("UNKNOWN SHOP", rules)).toBeNull();
    });
  });

  describe("detectInternalTransferPairs", () => {
    it("pairs opposite-sign equal amounts across different accounts within 2 days", () => {
      const txs = [
        {
          id: "tx-1",
          accountId: "acc-nubank",
          amountCents: -100000,
          type: "expense",
          occurredOn: "2026-05-10",
        },
        {
          id: "tx-2",
          accountId: "acc-inter",
          amountCents: 100000,
          type: "income",
          occurredOn: "2026-05-11", // 1 day gap
        },
        {
          id: "tx-3",
          accountId: "acc-nubank",
          amountCents: 100000,
          type: "income",
          occurredOn: "2026-05-10", // same account as tx-1 -> must NOT pair
        },
        {
          id: "tx-4",
          accountId: "acc-itau",
          amountCents: -50000,
          type: "expense",
          occurredOn: "2026-05-01",
        },
        {
          id: "tx-5",
          accountId: "acc-inter",
          amountCents: 50000,
          type: "income",
          occurredOn: "2026-05-05", // 4 days gap -> must NOT pair
        },
      ];
      const snapshot = structuredClone(txs);

      const pairs = detectInternalTransferPairs(txs);
      expect(txs).toEqual(snapshot);
      expect(pairs).toEqual([["tx-1", "tx-2"]]);
    });

    it("also pairs unsigned positive amounts when types are opposite", () => {
      const txs = [
        {
          id: "out-1",
          accountId: "acc-a",
          amountCents: 75000,
          type: "expense",
          occurredOn: "2026-05-20",
        },
        {
          id: "in-1",
          accountId: "acc-b",
          amountCents: 75000,
          type: "income",
          occurredOn: "2026-05-20",
        },
      ];

      expect(detectInternalTransferPairs(txs)).toEqual([["out-1", "in-1"]]);
    });
  });
});
