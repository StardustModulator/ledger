export type Stub = {
  gross: bigint;
  federalWh: bigint;
  stateWh: bigint;
  localWh: bigint;
  ficaSs: bigint;
  ficaMedicare: bigint;
  net: bigint;
};

/**
 * True when Social Security or Medicare tax was withheld. Nonresident F-1 students are generally
 * exempt from FICA, so any amount here is worth raising with payroll.
 */
export const ficaFlag = (stub: Pick<Stub, "ficaSs" | "ficaMedicare">): boolean =>
  stub.ficaSs > 0n || stub.ficaMedicare > 0n;

export type StubTotals = Stub & { count: number; fica: bigint; flagged: number };

export function sumStubs(stubs: Stub[]): StubTotals {
  const totals: StubTotals = {
    count: stubs.length,
    gross: 0n,
    federalWh: 0n,
    stateWh: 0n,
    localWh: 0n,
    ficaSs: 0n,
    ficaMedicare: 0n,
    net: 0n,
    fica: 0n,
    flagged: 0,
  };
  for (const s of stubs) {
    totals.gross += s.gross;
    totals.federalWh += s.federalWh;
    totals.stateWh += s.stateWh;
    totals.localWh += s.localWh;
    totals.ficaSs += s.ficaSs;
    totals.ficaMedicare += s.ficaMedicare;
    totals.net += s.net;
    totals.fica += s.ficaSs + s.ficaMedicare;
    if (ficaFlag(s)) totals.flagged++;
  }
  return totals;
}
