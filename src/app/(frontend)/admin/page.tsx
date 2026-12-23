"use client";

import { Suspense } from "react";
import AdminPanel from "@/components/AdminPanel";
import AdminLogin from "@/components/AdminLogin";
import { useAuth } from "@/hooks/useAuth";

function AdminGate() {
  const { isAuthenticated, isLoading, signIn, signOut } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#b6c544] mx-auto mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">
            Verificando sesión...
          </p>
        </div>
      </div>
    );
  }

  return isAuthenticated ? (
    <AdminPanel onLogout={signOut} />
  ) : (
    <AdminLogin onLogin={signIn} />
  );
}

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#b6c544]"></div>
        </div>
      }
    >
      <AdminGate />
    </Suspense>
  );
}
