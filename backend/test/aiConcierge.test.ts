import assert from "node:assert/strict";
import { test } from "node:test";
import { parseItemPhrases } from "../src/routes/aiConciergeController.js";

test("parses the example natural-language cart into product phrases", () => {
  assert.deepEqual(
    parseItemPhrases(
      "1kg fresh tomatoes, lavash bread, and milk from the cheapest nearby supermarket",
    ),
    [
      { phrase: "1kg fresh tomatoes", quantity: 1 },
      { phrase: "lavash bread", quantity: 1 },
      { phrase: "milk", quantity: 1 },
    ],
  );
});

test("parses explicit item counts and rejects empty item intent", () => {
  assert.deepEqual(
    parseItemPhrases("2 bottles of milk and 3 lavash bread"),
    [
      { phrase: "2 bottles of milk", quantity: 2 },
      { phrase: "3 lavash bread", quantity: 3 },
    ],
  );
  assert.throws(() => parseItemPhrases("cheapest nearby supermarket"));
});

test("splits multilingual shopping requests without loading a client model", () => {
  assert.deepEqual(parseItemPhrases("молоко и хлеб", "ru"), [
    { phrase: "молоко", quantity: 1 },
    { phrase: "хлеб", quantity: 1 },
  ]);
  assert.deepEqual(parseItemPhrases("lait et pain", "fr"), [
    { phrase: "lait", quantity: 1 },
    { phrase: "pain", quantity: 1 },
  ]);
  assert.deepEqual(parseItemPhrases("կաթ և հաց", "hy"), [
    { phrase: "կաթ", quantity: 1 },
    { phrase: "հաց", quantity: 1 },
  ]);
});
