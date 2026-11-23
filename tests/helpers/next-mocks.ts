import { vi } from "vitest";

/** In-memory stand-ins for `next/headers` so server code can run under Vitest. */
export const jar = new Map<string, string>();
export const requestHeaders = new Map<string, string>([
  ["x-real-ip", "203.0.113.7"],
  ["user-agent", "vitest"],
]);

export function resetRequest() {
  jar.clear();
  requestHeaders.clear();
  requestHeaders.set("x-real-ip", "203.0.113.7");
  requestHeaders.set("user-agent", "vitest");
}

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string, opts?: { maxAge?: number }) => {
      if (opts?.maxAge === 0 || value === "") jar.delete(name);
      else jar.set(name, value);
    },
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => ({ get: (name: string) => requestHeaders.get(name.toLowerCase()) ?? null }),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
