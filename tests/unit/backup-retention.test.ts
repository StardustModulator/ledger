import { describe, expect, test } from "vitest";
// @ts-expect-error — plain .mjs script without type declarations
import { needsMonthlyCopy, selectForDeletion } from "../../scripts/backup-upload.mjs";

const name = (date: string) => `ledger-${date}T0815Z.dump.age`;
const days = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    name(new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)),
  );

describe("backup retention", () => {
  test("keeps the newest N and deletes the rest, oldest first", () => {
    const all = days(35);
    expect(selectForDeletion(all, 30)).toEqual(all.slice(0, 5));
    expect(selectForDeletion([...all].reverse(), 30)).toEqual(all.slice(0, 5));
    expect(selectForDeletion(days(30), 30)).toEqual([]);
    expect(selectForDeletion([], 12)).toEqual([]);
  });

  test("never touches files that are not backups", () => {
    expect(selectForDeletion([...days(3), "notes.txt", "ledger-something-else"], 1)).toEqual(
      days(3).slice(0, 2),
    );
  });

  test("refuses a nonsensical keep count", () => {
    expect(() => selectForDeletion(days(3), 0)).toThrow();
  });

  test("one monthly copy per calendar month", () => {
    expect(needsMonthlyCopy(name("2027-02-01"), [name("2027-01-01")])).toBe(true);
    expect(needsMonthlyCopy(name("2027-02-02"), [name("2027-02-01")])).toBe(false);
    expect(needsMonthlyCopy("junk", [])).toBe(false);
  });
});
