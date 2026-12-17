import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { SAVE_FORMAT_VERSION } from "@/lib/saveFormat";

// saveStorage checks window.indexedDB; give the node test environment one.
beforeAll(() => {
  (globalThis as any).window = globalThis;
});

const save = (over: Record<string, unknown> = {}) => ({
  slotId: 2,
  savedAt: "now",
  player: { name: "Kai", level: 2 },
  playerAvatar: null,
  gameState: { location: "Driftwood Cove" },
  party: [],
  memories: [],
  chatLog: [{ id: "m1", sender: "user", speakerName: "Kai", text: "Hi", timestamp: "" }],
  ...over,
});

async function readStore(name: string): Promise<any[]> {
  const db: IDBDatabase = await new Promise((res, rej) => {
    const r = indexedDB.open("AstraChroniclesSaveDB");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return new Promise((res, rej) => {
    const r = db.transaction(name, "readonly").objectStore(name).getAll();
    r.onsuccess = () => {
      res(r.result);
      db.close();
    };
    r.onerror = () => rej(r.error);
  });
}

describe("saveGameSlot / loadGameSlot (IndexedDB)", () => {
  it("round-trips a save with the format version stamped", async () => {
    const { saveGameSlot, loadGameSlot } = await import("@/lib/saveStorage");
    await saveGameSlot(2, save({ storySummary: { text: "Kai arrived.", throughMessageId: "m1", updatedAt: "" } }) as any);
    const loaded = (await loadGameSlot(2)) as any;
    expect(loaded.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(loaded.storySummary.text).toBe("Kai arrived.");
    expect(loaded.chatLog[0].text).toBe("Hi");
  });

  it("backs up a save from a newer build before overwriting it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { saveGameSlot } = await import("@/lib/saveStorage");
    const db: IDBDatabase = await new Promise((res) => {
      const r = indexedDB.open("AstraChroniclesSaveDB");
      r.onsuccess = () => res(r.result);
    });
    await new Promise<void>((res) => {
      const tx = db.transaction("chronicle_saves", "readwrite");
      tx.objectStore("chronicle_saves").put(save({ slotId: 3, formatVersion: SAVE_FORMAT_VERSION + 1, futureField: "keep me", savedAtISO: "2027-01-01T00:00:00.000Z" }));
      tx.oncomplete = () => res();
    });
    db.close();

    await saveGameSlot(3, save({ slotId: 3 }) as any);

    const backups = await readStore("chronicle_save_backups");
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatchObject({ futureField: "keep me", backupKey: `slot3@v${SAVE_FORMAT_VERSION + 1}@2027-01-01T00:00:00.000Z` });
    const saves = await readStore("chronicle_saves");
    expect(saves.find((s) => s.slotId === 3)).toMatchObject({ formatVersion: SAVE_FORMAT_VERSION });
    expect(saves.find((s) => s.slotId === 3).futureField).toBeUndefined();
    warn.mockRestore();
  });

  it("does not back up ordinary overwrites", async () => {
    const { saveGameSlot } = await import("@/lib/saveStorage");
    await saveGameSlot(2, save() as any);
    await saveGameSlot(2, save() as any);
    expect(await readStore("chronicle_save_backups")).toHaveLength(1); // only the one from the previous test
  });
});
