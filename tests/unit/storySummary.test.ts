import { describe, expect, it } from "vitest";
import {
  HISTORY_WINDOW,
  SUMMARY_BATCH_MAX,
  SUMMARY_BATCH_MIN,
  SUMMARY_MAX_CHARS,
  cleanSummaryText,
  isSummaryStale,
  planSummaryUpdate,
  storySummaryPromptBlock,
  summaryForPrompt,
  type StorySummary,
} from "@/lib/storySummary";

const log = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `m${i}`, speakerName: i % 2 ? "Mira" : "Kai", text: `line ${i}` }));
const summary = (through: string): StorySummary => ({ text: "Earlier: Kai met Mira.", throughMessageId: through, updatedAt: "" });

describe("planSummaryUpdate", () => {
  it("waits until enough messages have left the prompt window", () => {
    expect(planSummaryUpdate(log(HISTORY_WINDOW + SUMMARY_BATCH_MIN - 1), null)).toBeNull();
    const plan = planSummaryUpdate(log(HISTORY_WINDOW + SUMMARY_BATCH_MIN), null);
    expect(plan?.messages).toHaveLength(SUMMARY_BATCH_MIN);
    expect(plan?.throughMessageId).toBe(`m${SUMMARY_BATCH_MIN - 1}`);
    expect(plan?.previousSummary).toBe("");
  });

  it("adds only messages after the ones already covered", () => {
    const chat = log(HISTORY_WINDOW + 30);
    expect(planSummaryUpdate(chat, summary("m20"))).toBeNull(); // only 9 new older messages
    const plan = planSummaryUpdate(log(HISTORY_WINDOW + 40), summary("m20"));
    expect(plan?.messages[0].text).toBe("line 21");
    expect(plan?.previousSummary).toBe("Earlier: Kai met Mira.");
  });

  it("catches up a long backlog in capped batches", () => {
    const plan = planSummaryUpdate(log(HISTORY_WINDOW + 100), null);
    expect(plan?.messages).toHaveLength(SUMMARY_BATCH_MAX);
  });

  it("rebuilds from scratch after a rewind past the covered message", () => {
    const rewound = log(HISTORY_WINDOW + 5); // m0..m28; summary covered m60
    const plan = planSummaryUpdate(rewound, summary("m60"));
    expect(plan?.previousSummary).toBe("");
    expect(plan?.messages).toHaveLength(5);
  });

  it("ignores messages still being written", () => {
    const chat = [...log(HISTORY_WINDOW + SUMMARY_BATCH_MIN - 1), { id: "p", text: "…", isPending: true }];
    expect(planSummaryUpdate(chat, null)).toBeNull();
  });
});

describe("stale summaries", () => {
  it("are not sent with a turn", () => {
    expect(isSummaryStale(log(10), summary("m60"))).toBe(true);
    expect(summaryForPrompt(log(10), summary("m60"))).toBe("");
    expect(summaryForPrompt(log(10), summary("m3"))).toBe("Earlier: Kai met Mira.");
    expect(summaryForPrompt(log(10), null)).toBe("");
  });
});

describe("cleanSummaryText", () => {
  it("strips headings, bullets and bold, and caps length at a sentence", () => {
    expect(cleanSummaryText("## Story so far\n- **Kai** met Mira.\n\n\n\n- They argued.")).toBe("Kai met Mira.\n\nThey argued.");
    const long = "Kai walked on. ".repeat(400);
    const out = cleanSummaryText(long);
    expect(out.length).toBeLessThanOrEqual(SUMMARY_MAX_CHARS);
    expect(out.endsWith(".")).toBe(true);
  });
});

describe("storySummaryPromptBlock", () => {
  it("is empty without a summary, so prompts stay unchanged", () => {
    expect(storySummaryPromptBlock("")).toBe("");
    expect(storySummaryPromptBlock(undefined)).toBe("");
    expect(storySummaryPromptBlock(42)).toBe("");
    expect(storySummaryPromptBlock("Kai met Mira.")).toContain("STORY SO FAR");
  });
});
