"use client";

import { useEffect, useState } from "react";

export default function RegisterSW() {
  const [showReload, setShowReload] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(
    null,
  );

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    let cancelled = false;
    let intervalId = 0;
    let registration: ServiceWorkerRegistration | null = null;

    const onUpdateFound = () => {
      const newWorker = registration?.installing;
      console.log("[App] Nueva actualización encontrada");
      if (!newWorker) return;

      const onStateChange = () => {
        if (
          newWorker.state === "installed" &&
          navigator.serviceWorker.controller
        ) {
          console.log("[App] Nueva versión disponible");
          setWaitingWorker(newWorker);
          setShowReload(true);
        }
      };
      newWorker.addEventListener("statechange", onStateChange);
    };

    let refreshing = false;
    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      console.log("[App] Recargando página...");
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      onControllerChange,
    );

    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        if (cancelled) return;
        registration = reg;
        console.log("[App] SW registrado:", reg);
        intervalId = window.setInterval(() => {
          void reg.update();
        }, 60000);
        reg.addEventListener("updatefound", onUpdateFound);
      })
      .catch((error) => console.log("[App] SW registration failed:", error));

    return () => {
      cancelled = true;
      if (intervalId) window.clearInterval(intervalId);
      registration?.removeEventListener("updatefound", onUpdateFound);
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        onControllerChange,
      );
    };
  }, []);

  const reloadPage = () => {
    if (waitingWorker) {
      // Enviar mensaje al SW para que se active inmediatamente
      waitingWorker.postMessage({ type: "SKIP_WAITING" });
    }
  };

  if (!showReload) return null;

  return (
    <div
      style={{
        position: "fixed",
        bottom: "20px",
        left: "50%",
        transform: "translateX(-50%)",
        backgroundColor: "#b6c544",
        color: "white",
        padding: "16px 24px",
        borderRadius: "8px",
        boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        gap: "12px",
        maxWidth: "90%",
        animation: "slideUp 0.3s ease-out",
      }}
    >
      <style jsx global>{`
        @keyframes slideUp {
          from {
            transform: translateX(-50%) translateY(100px);
            opacity: 0;
          }
          to {
            transform: translateX(-50%) translateY(0);
            opacity: 1;
          }
        }
      `}</style>

      <span style={{ flex: 1, fontSize: "14px", fontWeight: "500" }}>
        Nueva versión disponible
      </span>

      <button
        onClick={reloadPage}
        style={{
          backgroundColor: "white",
          color: "#b6c544",
          border: "none",
          padding: "8px 16px",
          borderRadius: "4px",
          fontWeight: "bold",
          cursor: "pointer",
          fontSize: "14px",
        }}
      >
        Actualizar
      </button>
    </div>
  );
}
