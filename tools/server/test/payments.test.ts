import assert from "node:assert/strict";
import { test } from "node:test";
import type { Tx } from "../src/bank.ts";
import { ibanWarning, matchBill, sameName, transactionsForPayment } from "../src/payments.ts";

// Made-up names and IBANs.
const IBAN_A = "DE00 1111 1111 1111 1111 11";
const IBAN_B = "DE00 2222 2222 2222 2222 22";

const day = (ago: number) => new Date(Date.now() - ago * 86400_000).toISOString().slice(0, 10);
const tx = (counterparty: string, counterpartyIban: string, ago: number, amount = -50): Tx =>
  ({ id: `${counterparty}-${ago}`, account: "acc", date: day(ago), amount, currency: "EUR", counterparty, counterpartyIban, text: "" }) as Tx;

/** A bank that has `all`, and notes the reads. */
function fakeBank(all: Tx[], refuseBefore = "") {
  const reads: string[] = [];
  const read = async ({ from }: { from: string }) => {
    reads.push(from);
    if (from < refuseBefore) throw new Error("period too long");
    return { transactions: all.filter((t) => t.date >= from) };
  };
  return { reads, read };
}

test("a shared city, legal form or generic word is not the same payee", () => {
  assert.ok(!sameName("Verband Handel und Industrie zu Berlin", "Musterwohnen Berlin GmbH"));
  assert.ok(!sameName("Beispiel Service GmbH", "Muster Service GmbH"));
  assert.ok(!sameName("Wasserwerke München", "Wasserwerke Köln"));
  assert.ok(!sameName("Muster Muenchen AG", "Beispiel München AG"));
  const w = ibanWarning(IBAN_A, "Verband Handel und Industrie zu Berlin", [tx("Musterwohnen Berlin GmbH", IBAN_B, 30)]);
  assert.match(w!, /^No earlier payment to this IBAN/);
});

test("a shared city and the same amount don't make a bill paid", () => {
  const r = matchBill({ payee: "Verband Handel Berlin", amount: 50 }, [tx("Musterwohnen Berlin GmbH", IBAN_B, 3)]);
  assert.equal(r.status, "possible");
});

test("a changed IBAN of the same payee still warns", () => {
  for (const [now, before] of [
    ["Musterstrom Berlin GmbH", "MUSTERSTROM VERTRIEB"],
    ["Verband Handel und Industrie zu Berlin", "Verband Handel und Industrie zu Berlin"],
    ["Wasserwerke München GmbH", "Wasserwerke Muenchen"],
    ["Wasserwerke München", "Wasserwerke München Kundenservice"],
  ]) {
    const w = ibanWarning(IBAN_A, now!, [tx(before!, IBAN_B, 30)]);
    assert.match(w ?? "", /went to another IBAN \(DE00 2222/, `${now} / ${before}`);
  }
});

test("a payment two weeks before the invoice counts as history, not for the paid check", async () => {
  const bank = fakeBank([tx("Musterstrom GmbH", IBAN_A, 24)]);
  const { bill, history } = await transactionsForPayment(day(10), bank.read);
  assert.equal(ibanWarning(IBAN_A, "Musterstrom GmbH", history), undefined);
  assert.deepEqual(bill, []);
  assert.equal(bank.reads.length, 1);
});

test("a changed IBAN is found in payments long before the invoice", async () => {
  const { history } = await transactionsForPayment(day(10), fakeBank([tx("Musterstrom GmbH", IBAN_B, 200)]).read);
  assert.match(ibanWarning(IBAN_A, "Musterstrom GmbH", history)!, /went to another IBAN/);
});

test("the paid check still works when the bank refuses the long period", async () => {
  const bank = fakeBank([tx("Musterstrom GmbH", IBAN_A, 5), tx("Musterstrom GmbH", IBAN_A, 60)], day(90));
  const { bill } = await transactionsForPayment(day(10), bank.read);
  assert.equal(bill.length, 1);
  assert.equal(bank.reads.length, 2);
});
