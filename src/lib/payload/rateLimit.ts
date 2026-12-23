import { APIError, type PayloadRequest } from "payload";

// Una instancia Coolify = un proceso Node = este Map vale para todos.
// Al reiniciar el contenedor los contadores vuelven a 0.
// No sirve si algún día hay 2 réplicas (cada una tendría su Map).

// Tope grueso anti-flood. Una fichada pública = 2 hits (foto + fila).
// 300/min ≈ 150 fichadas/min: pico de oficina en la misma IP pública.
const IP_LIMIT = 300;
const IP_WINDOW_MS = 60_000;

// Tope fino por persona. La foto (media) NO manda DNI, solo fichada/extra.
// 8/5 min cubre entrada+salida extra, fotos aparte, y algún reintento.
const DNI_LIMIT = 8;
const DNI_WINDOW_MS = 5 * 60_000;

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

// Un solo warn: si Traefik no manda IP, no spamear logs en cada fichada.
let warnedMissingIp = false;

const clientIp = (req: PayloadRequest): string | null => {
  // Coolify/Traefik suele mandar la IP real acá. Cloudflare, si hay, primero.
  const real =
    req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip");

  if (real?.trim()) {
    return real.trim();
  }

  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);

    // El cliente puede mentir el primer valor; el proxy agrega el real al final.
    const last = parts[parts.length - 1];
    if (last) {
      return last;
    }
  }

  return null;
};

const hit = (key: string, limit: number, windowMs: number) => {
  const now = Date.now();
  const current = buckets.get(key);

  // Ventana fija: al vencer se abre otra, no es sliding window.
  if (!current || now >= current.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }

  current.count += 1;
  if (current.count > limit) {
    // isPublic=true para que el form muestre este texto (no un 500 genérico).
    throw new APIError(
      "Demasiados intentos. Esperá un momento e intentá de nuevo.",
      429,
      null,
      true,
    );
  }
};

export const enforcePublicWriteRateLimit = (
  req: PayloadRequest,
  documento?: string | null,
) => {
  // Admin / import reloj / /payload: no limitar a RRHH.
  if (req.user) {
    return;
  }

  // Seed y scripts getPayload: no hay IP de cliente.
  if (req.payloadAPI === "local") {
    return;
  }

  let ip = clientIp(req);
  if (!ip) {
    // Fail-closed: sin header igual hay tope (todas esas requests juntas).
    if (!warnedMissingIp) {
      warnedMissingIp = true;
      console.warn(
        "[rateLimit] no llegó IP del proxy (X-Real-IP / X-Forwarded-For). Se agrupa como unknown.",
      );
    }
    ip = "unknown";
  }

  hit(`ip:${ip}`, IP_LIMIT, IP_WINDOW_MS);
  // Media create no pasa documento: solo cuenta IP.
  if (documento) {
    hit(`dni:${documento}`, DNI_LIMIT, DNI_WINDOW_MS);
  }
};
