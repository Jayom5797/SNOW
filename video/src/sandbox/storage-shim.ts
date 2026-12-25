// A sandboxed frame without allow-same-origin has no storage: reading window.localStorage throws a SecurityError. Remotion's Player reads it
// (its remembered volume) and would log an error each time. This gives the frame a stand-in that lives in memory and is gone when the frame
// is. It must be the FIRST import of the sandbox page, before any library reads storage.
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(String(key)) ?? null,
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => void data.delete(String(key)),
    setItem: (key: string, value: string) => void data.set(String(key), String(value)),
  } as Storage;
}
for (const name of ["localStorage", "sessionStorage"] as const) {
  try {
    void window[name];
  } catch {
    Object.defineProperty(window, name, { value: memoryStorage(), configurable: true });
  }
}
export {};