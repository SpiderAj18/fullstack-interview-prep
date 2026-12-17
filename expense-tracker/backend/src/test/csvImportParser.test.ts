import { describe, expect, it } from "vitest";
import {
  classifyDirection,
  detectMapping,
  normalizeRow,
  parseCsvBuffer,
  parseMoneyCell,
  parseStatementDate,
} from "../services/csvImportParser";

describe("csvImportParser", () => {
  it("parses quoted commas and dates", () => {
    const csv = Buffer.from(
      `Date,Description,Debit,Credit\n23/09/2026,"Lunch, Swiggy",250.50,\n24/09/2026,Salary,,50000.00\n`,
    );
    const table = parseCsvBuffer(csv, 100);
    expect(table.headers).toEqual(["Date", "Description", "Debit", "Credit"]);
    expect(table.records[0]?.Description).toBe("Lunch, Swiggy");
    const mapping = detectMapping(table.headers);
    expect(mapping).toMatchObject({
      date: "Date",
      description: "Description",
      debit: "Debit",
      credit: "Credit",
    });
    const row = normalizeRow({
      rowNumber: 1,
      record: table.records[0]!,
      mapping: mapping!,
      accountId: "acc_1",
    });
    expect(row.direction).toBe("DEBIT");
    expect(row.amount?.toFixed(2)).toBe("250.50");
    expect(row.transactionDate?.toISOString().slice(0, 10)).toBe("2026-09-23");
  });

  it("rejects invalid utf-8", () => {
    expect(() => parseCsvBuffer(Buffer.from([0xff, 0xfe, 0x00]), 10)).toThrow();
  });

  it("parses debit/credit and signed amounts", () => {
    const debit = classifyDirection({
      mapping: { date: "Date", description: "Description", debit: "Debit", credit: "Credit" },
      record: { Debit: "10.00", Credit: "" },
    });
    expect(debit).toEqual({ direction: "DEBIT", amount: expect.anything() });

    const signed = classifyDirection({
      mapping: { date: "Date", description: "Description", amount: "Amount" },
      record: { Amount: "-12.50" },
    });
    expect(signed).toMatchObject({ direction: "DEBIT" });
  });

  it("parses Indian money and DMY dates", () => {
    expect(parseMoneyCell("₹1,234.50")?.amount.toFixed(2)).toBe("1234.50");
    expect(parseStatementDate("14/10/2026")?.toISOString().slice(0, 10)).toBe("2026-10-14");
    expect(parseStatementDate("2026-10-14")?.toISOString().slice(0, 10)).toBe("2026-10-14");
    expect(parseStatementDate("31/02/2026")).toBeNull();
  });
});
