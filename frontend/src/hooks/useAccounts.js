import { useCallback, useEffect, useState } from "react";
import { backend } from "../lib/backend.js";

// The sign-in methods linked to the signed-in user, for example
// "credential" (email and password) and "github".
// status: "loading", "ready", "error"
export default function useAccounts() {
  const [state, setState] = useState({ status: "loading", accounts: [] });

  const load = useCallback(async () => {
    setState((current) => ({ ...current, status: "loading" }));
    const { data, error } = await backend.auth.listAccounts();
    if (error) {
      setState({ status: "error", accounts: [] });
      return;
    }
    setState({ status: "ready", accounts: data?.accounts ?? [] });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { ...state, reload: load };
}
