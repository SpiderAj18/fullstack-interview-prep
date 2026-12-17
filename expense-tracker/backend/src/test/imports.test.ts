import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";

const app = createApp();

async function register(email: string) {
  const response = await request(app).post("/api/v1/auth/register").send({
    email,
    password: "password123",
    name: "Importer",
  });
  expect(response.status).toBe(201);
  return response.body.accessToken as string;
}

async function fixtures(token: string) {
  const accounts = await request(app)
    .get("/api/v1/accounts")
    .set("Authorization", `Bearer ${token}`);
  const bank = await request(app)
    .post("/api/v1/accounts")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "HDFC Import", type: "BANK", openingBalance: "10000.00" });
  const expenseCats = await request(app)
    .get("/api/v1/categories")
    .query({ type: "EXPENSE" })
    .set("Authorization", `Bearer ${token}`);
  const incomeCats = await request(app)
    .get("/api/v1/categories")
    .query({ type: "INCOME" })
    .set("Authorization", `Bearer ${token}`);
  const food = expenseCats.body.categories.find((category: { name: string }) => category.name === "Food");
  const salary = incomeCats.body.categories.find((category: { name: string }) => category.name === "Salary");
  return {
    bankId: bank.body.account.id as string,
    foodId: food.id as string,
    salaryId: salary.id as string,
    opening: accounts.status,
  };
}

function csv(content: string) {
  return Buffer.from(content, "utf8");
}

describe("CSV import", () => {
  it("rejects unauthenticated uploads", async () => {
    const response = await request(app)
      .post("/api/v1/imports")
      .attach("file", csv("Date,Description,Debit,Credit\n"), "stmt.csv");
    expect(response.status).toBe(401);
  });

  it("stages rows without changing balances and commits expenses/income", async () => {
    const token = await register("import-happy@example.com");
    const { bankId } = await fixtures(token);

    const upload = await request(app)
      .post("/api/v1/imports")
      .set("Authorization", `Bearer ${token}`)
      .field("accountId", bankId)
      .attach(
        "file",
        csv(
          `Date,Description,Debit,Credit,Reference\n2026-09-23,Swiggy lunch,250.50,,UTR1\n24/09/2026,Salary,,50000.00,SAL1\n`,
        ),
        "hdfc.csv",
      );

    expect(upload.status).toBe(201);
    const batchId = upload.body.import.id as string;
    expect(upload.body.import.status).toBe("READY");
    expect(upload.body.import.readyCount).toBeGreaterThan(0);

    const before = await request(app)
      .get(`/api/v1/accounts/${bankId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(before.body.account.currentBalance).toBe("10000.00");

    const analyticsBefore = await request(app)
      .get("/api/v1/analytics/summary")
      .query({ accountId: bankId })
      .set("Authorization", `Bearer ${token}`);
    expect(analyticsBefore.body.summary.totalExpenses).toBe("0.00");

    const commit = await request(app)
      .post(`/api/v1/imports/${batchId}/commit`)
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "import-1");
    expect(commit.status).toBe(200);
    expect(commit.body.import.status).toBe("COMMITTED");
    expect(commit.body.import.committedCount).toBe(2);

    const retry = await request(app)
      .post(`/api/v1/imports/${batchId}/commit`)
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "import-1");
    expect(retry.status).toBe(200);
    expect(retry.body.import.committedCount).toBe(2);

    const after = await request(app)
      .get(`/api/v1/accounts/${bankId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(after.body.account.currentBalance).toBe("59749.50");

    const analyticsAfter = await request(app)
      .get("/api/v1/analytics/summary")
      .query({ accountId: bankId })
      .set("Authorization", `Bearer ${token}`);
    expect(analyticsAfter.body.summary.totalExpenses).toBe("250.50");
    expect(analyticsAfter.body.summary.totalIncome).toBe("50000.00");
    expect(analyticsAfter.body.summary.transferVolume).toBe("0.00");
  });

  it("flags duplicates and requires KEEP before committing them", async () => {
    const token = await register("import-dup@example.com");
    const { bankId, foodId } = await fixtures(token);

    await request(app)
      .post("/api/v1/expenses")
      .set("Authorization", `Bearer ${token}`)
      .send({
        amount: "250.50",
        accountId: bankId,
        categoryId: foodId,
        merchant: "Swiggy",
        description: "Swiggy lunch",
        transactionDate: "2026-09-23",
      });

    const upload = await request(app)
      .post("/api/v1/imports")
      .set("Authorization", `Bearer ${token}`)
      .field("accountId", bankId)
      .attach(
        "file",
        csv(`Date,Description,Debit,Credit\n2026-09-23,Swiggy lunch,250.50,\n`),
        "dup.csv",
      );
    expect(upload.body.import.duplicateCount).toBe(1);

    const rows = await request(app)
      .get(`/api/v1/imports/${upload.body.import.id}/rows`)
      .set("Authorization", `Bearer ${token}`);
    const rowId = rows.body.rows[0].id as string;

    const blocked = await request(app)
      .post(`/api/v1/imports/${upload.body.import.id}/commit`)
      .set("Authorization", `Bearer ${token}`);
    expect(blocked.status).toBe(400);

    await request(app)
      .patch(`/api/v1/imports/${upload.body.import.id}/rows/${rowId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ action: "KEEP", categoryId: foodId });

    const commit = await request(app)
      .post(`/api/v1/imports/${upload.body.import.id}/commit`)
      .set("Authorization", `Bearer ${token}`);
    expect(commit.status).toBe(200);
    expect(commit.body.import.committedCount).toBe(1);
  });

  it("blocks cross-user access and invalid files", async () => {
    const tokenA = await register("import-a@example.com");
    const tokenB = await register("import-b@example.com");
    const fixturesA = await fixtures(tokenA);
    await fixtures(tokenB);

    const upload = await request(app)
      .post("/api/v1/imports")
      .set("Authorization", `Bearer ${tokenA}`)
      .field("accountId", fixturesA.bankId)
      .attach(
        "file",
        csv(`Date,Description,Debit,Credit\n2026-09-23,Coffee,10.00,\n`),
        "a.csv",
      );

    const stolen = await request(app)
      .get(`/api/v1/imports/${upload.body.import.id}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(stolen.status).toBe(404);

    const badAccount = await request(app)
      .post("/api/v1/imports")
      .set("Authorization", `Bearer ${tokenB}`)
      .field("accountId", fixturesA.bankId)
      .attach("file", csv(`Date,Description,Debit,Credit\n2026-09-23,Coffee,10.00,\n`), "b.csv");
    expect(badAccount.status).toBe(404);

    const notCsv = await request(app)
      .post("/api/v1/imports")
      .set("Authorization", `Bearer ${tokenA}`)
      .field("accountId", fixturesA.bankId)
      .attach("file", Buffer.from("hello"), "notes.txt");
    expect(notCsv.status).toBe(400);
  });

  it("cancels an uncommitted batch", async () => {
    const token = await register("import-cancel@example.com");
    const { bankId } = await fixtures(token);
    const upload = await request(app)
      .post("/api/v1/imports")
      .set("Authorization", `Bearer ${token}`)
      .field("accountId", bankId)
      .attach(
        "file",
        csv(`Date,Description,Debit,Credit\n2026-09-23,Coffee,10.00,\n`),
        "c.csv",
      );
    const cancel = await request(app)
      .post(`/api/v1/imports/${upload.body.import.id}/cancel`)
      .set("Authorization", `Bearer ${token}`);
    expect(cancel.status).toBe(200);
    expect(cancel.body.import.status).toBe("CANCELLED");
  });
});
