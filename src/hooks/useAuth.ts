"use client";

import { useState, useEffect, useCallback } from "react";
import { sdk } from "@/lib/payload/client";
import { logger } from "@/lib/utils";
import type { User } from "@/payload-types";

export interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
}

const unauthenticated: AuthState = {
  user: null,
  isAuthenticated: false,
  isLoading: false,
  error: null,
};

export function useAuth() {
  const [state, setState] = useState<AuthState>({
    ...unauthenticated,
    isLoading: true,
  });

  const checkSession = useCallback(async () => {
    try {
      const me = await sdk.me({ collection: "users" });
      if (me.user) {
        setState({
          user: me.user,
          isAuthenticated: true,
          isLoading: false,
          error: null,
        });
        return;
      }
      setState(unauthenticated);
    } catch (error) {
      logger.error("Error al verificar sesión:", error);
      setState(unauthenticated);
    }
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    setState((prev) => ({ ...prev, isLoading: true, error: null }));

    try {
      const result = await sdk.login({
        collection: "users",
        data: { email, password },
      });

      setState({
        user: result.user,
        isAuthenticated: true,
        isLoading: false,
        error: null,
      });

      return { success: true as const };
    } catch (error: unknown) {
      logger.error("Error de autenticación:", error);

      const raw = error instanceof Error ? error.message : "";
      let errorMessage = "Error al iniciar sesión";
      if (
        raw.toLowerCase().includes("invalid") ||
        raw.toLowerCase().includes("credentials") ||
        raw.toLowerCase().includes("incorrect")
      ) {
        errorMessage = "Email o contraseña incorrectos";
      } else if (raw) {
        errorMessage = raw;
      }

      setState({
        ...unauthenticated,
        error: errorMessage,
      });

      return { success: false as const, error: errorMessage };
    }
  }, []);

  const signOut = useCallback(async () => {
    setState((prev) => ({ ...prev, isLoading: true }));

    try {
      await sdk.request({
        method: "POST",
        path: "/users/logout",
      });
      setState(unauthenticated);
      return { success: true as const };
    } catch (error) {
      logger.error("Error al cerrar sesión:", error);
      setState((prev) => ({
        ...prev,
        isLoading: false,
        error: "Error al cerrar sesión",
      }));
      return { success: false as const };
    }
  }, []);

  const clearError = useCallback(() => {
    setState((prev) => ({ ...prev, error: null }));
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  return {
    ...state,
    signIn,
    signOut,
    clearError,
    checkSession,
  };
}

export default useAuth;
