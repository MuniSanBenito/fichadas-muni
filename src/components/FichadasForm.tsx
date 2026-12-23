"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Camera from "./Camera";
import FichadaSuccess from "./FichadaSuccess";
import { sdk } from "@/lib/payload/client";
import {
  supabase,
  type FichadaInsert,
  type Dependencia,
  type TipoFichada,
  type TipoJornada,
} from "@/lib/supabase";
import {
  validarUbicacionParaDependencia,
  encontrarDependenciaMasCercanaDeLista,
  calcularDistancia,
  clasificarLecturaGps,
  debeAdoptarLectura,
  esPrecisionUsable,
  lecturaGpsResuelta,
} from "@/lib/gpsConfig";
import {
  sanitizeDNI,
  isValidDNI,
  handleSupabaseError,
  logger,
} from "@/lib/utils";
import {
  getEstadoEmpleado,
  validarAccion,
  type EstadoEmpleado,
} from "@/lib/jornadas";
import { APP_VERSION } from "@/lib/version";
import {
  MapPin,
  AlertCircle,
  AlertTriangle,
  Building2,
  LogIn,
  LogOut,
  Clock,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Tipos locales
// ---------------------------------------------------------------------------

interface FichadaExitosa {
  tipoFichada: TipoFichada;
  tipoJornada: TipoJornada;
  dependenciaNombre: string;
}

type DependenciaForm = Dependencia & { payloadId: number };

// Etapas de progreso durante el submit para dar feedback claro al usuario
type SubmitStage = "afinando" | "subiendo" | "guardando";

const supabaseIdPorCodigo: Record<string, string> = {
  "edificio-municipal": "e73b69ad-f814-4a66-93fc-69d5a17cb62c",
  "accion-social-3era-edad-y-disc-y-naf":
    "332d9a04-24d9-4dba-beac-65c6f5298ad8",
  costurero: "e9e7dab2-7bc8-4151-bb07-873bb65404c9",
  nido: "01541f71-7bbd-4d3d-b286-c9d7e9261f2a",
  "biblioteca-punto-digital": "df43c4ed-12f1-4c34-beec-b85ec361beab",
  "comedor-san-pedro": "64712d71-450f-4d4b-9add-7dfbe3a7c6a9",
  "jardin-la-tunas": "b187c0d1-8e7e-49e5-b86b-df357f0ffbe4",
  "mariposita-1": "87a3eb48-abdc-4b17-ab29-5073769a4679",
  "mariposita-2": "3d08077c-c783-41cf-a9c0-4dcdf78946a5",
  "comedor-accion-social": "1c8f9703-3a7e-4f06-85b5-0451b5d4657a",
  "juzgado-y-transito": "9befe6c2-ecaa-4cf3-a24a-1574017ea284",
  "honorable-concejo-deliberante": "72497437-b025-463e-bca1-777e969fe610",
  "parques-y-paseos": "bf4c1c91-f1e6-48ea-99a4-2a993814cd14",
  "horno-corralon-municipal": "22d99166-43d8-4077-bb48-5cc31aa86322",
  "centro-comunitario-11": "27bc318b-13a4-479f-b566-7d5cf1758add",
  cic: "df544547-839d-437b-85bb-f4f0740ec57b",
  "parque-vieytes": "33ff87dc-0889-45e7-ad5d-3aa8c4db759a",
  "polideportivo-raul-alfonsin": "f8239117-06b5-4c09-8418-e156d9502e64",
  "predio-av-marizza": "49f41919-aaf3-449f-afed-b99b0655d827",
  "plaza-ex-combatientes-y-heroes-de-malvinas":
    "7dc0c576-316e-4e1d-ae58-5fb8d5706acf",
  "plaza-solvencia": "16668346-f3c6-4055-b579-d743e042455e",
  "plaza-rotonda-san-pedro": "f8378bfe-b91c-45e7-a4c2-bfd775dff1b3",
  senger: "f4fa6427-a9ad-442e-9f50-9eecd72385de",
  "barrio-mutual-modelo": "1b886f38-4b63-46fc-953a-c03ab47934f4",
  "plaza-el-triangulo": "c177df13-3121-4927-8659-75eafa71e67e",
  "altos-del-este": "7822d036-5ca8-43d1-bde7-948c750d4623",
  "gimnasio-vital": "5b17d5ef-4e85-4478-8870-14fb7c1e1637",
  "Parque-ambiental": "4dc6063b-6188-4caf-901b-c58d5d45a2c8",
};

type LecturaGps = { lat: number; lng: number; accuracy: number | null };

type ValidacionUbicacion = {
  permitido: boolean;
  mensaje: string;
  clasificacion: "valida" | "fuera" | "imprecisa";
};

// ---------------------------------------------------------------------------
// Constantes de GPS por plataforma (definidas fuera del componente para
// evitar recrearlas en cada render)
// ---------------------------------------------------------------------------

const GPS_OPTIONS_HIGH_IOS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 120000,
  maximumAge: 0,
};
const GPS_OPTIONS_HIGH_ANDROID: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 120000,
  maximumAge: 0,
};
const GPS_OPTIONS_HIGH_DESKTOP: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 15000,
  maximumAge: 0,
};
const GPS_OPTIONS_AL_GUARDAR: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 12000,
  maximumAge: 0,
};

// ---------------------------------------------------------------------------
// Detección de plataforma (ejecutada una sola vez fuera del componente)
// ---------------------------------------------------------------------------

const detectDevice = () => {
  if (typeof window === "undefined")
    return { isIOS: false, isAndroid: false, isMobile: false };
  const ua = navigator.userAgent.toLowerCase();
  return {
    isIOS:
      /iphone|ipad|ipod/.test(ua) ||
      (ua.includes("mac") && "ontouchend" in document),
    isAndroid: /android/i.test(ua),
    isMobile:
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
        navigator.userAgent,
      ),
  };
};

const DEVICE_INFO = detectDevice();

function mensajePermisoUbicacion(): string {
  let errorMsg =
    "🚫 Necesitamos acceso a tu ubicación para verificar que estés en una dependencia municipal. ";
  if (DEVICE_INFO.isIOS) {
    errorMsg +=
      "Ve a Configuración > Privacidad > Servicios de ubicación > Safari y selecciona 'Mientras se usa la app'.";
  } else if (DEVICE_INFO.isAndroid) {
    errorMsg +=
      "Toca el ícono de candado/info en la barra de direcciones y permite el acceso a la ubicación.";
  } else {
    errorMsg +=
      "Por favor, habilita los permisos de ubicación en tu navegador y presiona 'Reintentar GPS'.";
  }
  return errorMsg;
}

function evaluarUbicacion(
  lectura: LecturaGps,
  dependencia: Dependencia | null,
  lista: Dependencia[],
): ValidacionUbicacion | null {
  if (!dependencia && lista.length === 0) return null;
  if (dependencia) {
    if (dependencia.latitud == null || dependencia.longitud == null) {
      const validation = validarUbicacionParaDependencia(lectura, {
        nombre: dependencia.nombre,
        latitud: dependencia.latitud,
        longitud: dependencia.longitud,
        radio_metros: dependencia.radio_metros,
      });
      return { ...validation, clasificacion: "valida" };
    }
    const clasificacion = clasificarLecturaGps({
      distanciaMetros: calcularDistancia(
        lectura.lat,
        lectura.lng,
        dependencia.latitud,
        dependencia.longitud,
      ),
      accuracyMetros: lectura.accuracy,
      radioMetros: dependencia.radio_metros || 100,
      nombre: dependencia.nombre,
    });
    return {
      permitido: clasificacion.clasificacion === "valida",
      mensaje: clasificacion.mensaje,
      clasificacion: clasificacion.clasificacion,
    };
  }

  const cercana = encontrarDependenciaMasCercanaDeLista(lectura, lista);
  if (!cercana) {
    return {
      permitido: false,
      mensaje: "No se encontró ninguna dependencia cercana",
      clasificacion: "fuera",
    };
  }
  const clasificacion = clasificarLecturaGps({
    distanciaMetros: cercana.distancia,
    accuracyMetros: lectura.accuracy,
    radioMetros: cercana.radio_metros || 100,
    nombre: cercana.nombre,
  });
  return {
    permitido: clasificacion.clasificacion === "valida",
    mensaje: clasificacion.mensaje,
    clasificacion: clasificacion.clasificacion,
  };
}

function lecturaResueltaPara(
  lectura: LecturaGps,
  dependencia: Dependencia | null,
  lista: Dependencia[],
): boolean {
  if (dependencia?.latitud != null && dependencia.longitud != null) {
    return lecturaGpsResuelta({
      distanciaMetros: calcularDistancia(
        lectura.lat,
        lectura.lng,
        dependencia.latitud,
        dependencia.longitud,
      ),
      accuracyMetros: lectura.accuracy,
      radioMetros: dependencia.radio_metros || 100,
      nombre: dependencia.nombre,
    });
  }
  if (dependencia) return esPrecisionUsable(lectura.accuracy);
  if (lista.length === 0) return false;
  const cercana = encontrarDependenciaMasCercanaDeLista(lectura, lista);
  if (!cercana) return esPrecisionUsable(lectura.accuracy);
  return lecturaGpsResuelta({
    distanciaMetros: cercana.distancia,
    accuracyMetros: lectura.accuracy,
    radioMetros: cercana.radio_metros || 100,
    nombre: cercana.nombre,
  });
}

function mensajeErrorCarga(err: unknown): string {
  const crudo =
    err instanceof Error
      ? err.message
      : typeof err === "object" &&
          err !== null &&
          "message" in err &&
          typeof err.message === "string"
        ? err.message
        : "";
  if (/failed to fetch|networkerror|load failed|abort/i.test(crudo)) {
    return "No se pudieron cargar las dependencias. Revisá la conexión e intentá de nuevo.";
  }
  const mensaje = handleSupabaseError(err);
  if (
    mensaje === "Error desconocido" ||
    mensaje === "Error al procesar la solicitud. Intenta nuevamente."
  ) {
    return "No se pudieron cargar las dependencias. Revisá la conexión e intentá de nuevo.";
  }
  return mensaje;
}

async function borrarFotoHuerfana(fileName: string) {
  const { error } = await supabase.storage
    .from("fotos-fichadas")
    .remove([fileName]);
  if (error) {
    logger.error("No se pudo borrar la foto huérfana:", error);
  }
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

export default function FichadasForm() {
  const [documento, setDocumento] = useState("");
  // photoBlob almacena la imagen YA comprimida (WebP) lista para subir
  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);
  // photoPreview es la ObjectURL del blob comprimido; se revoca al reemplazar
  const [photoPreview, setPhotoPreview] = useState<string>("");
  const [loading, setLoading] = useState(false);
  // Etapa actual del proceso de envío para mensajes granulares
  const [submitStage, setSubmitStage] = useState<SubmitStage | null>(null);
  const [fichadaExitosa, setFichadaExitosa] = useState<FichadaExitosa | null>(
    null,
  );
  const [error, setError] = useState("");
  const [alerta, setAlerta] = useState("");
  const [estadoEmpleado, setEstadoEmpleado] = useState<EstadoEmpleado | null>(
    null,
  );
  const [dependencia, setDependencia] = useState<DependenciaForm | null>(null);
  const [dependencias, setDependencias] = useState<DependenciaForm[]>([]);
  const [tipoFichada, setTipoFichada] = useState<TipoFichada>("entrada");
  const [tipoJornada, setTipoJornada] = useState<TipoJornada>("normal");
  const [location, setLocation] = useState<LecturaGps | null>(null);
  const [locationValidation, setLocationValidation] = useState<{
    permitido: boolean;
    mensaje: string;
    clasificacion: "valida" | "fuera" | "imprecisa";
  } | null>(null);
  const [gpsPermissionDenied, setGpsPermissionDenied] = useState(false);

  // Ref para bloquear doble submit: más confiable que useState porque no
  // depende del ciclo de render para actualizarse sincrónicamente
  const isSubmittingRef = useRef(false);

  // Ref para rastrear si el componente sigue montado y cancelar operaciones
  // asíncronas cuando se desmonte (evita setState en componente desmontado)
  const isMountedRef = useRef(true);

  // Ref para cancelar el retry de GPS si se desmonta antes del timeout
  const gpsRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const afinarTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const afinarEsperaRef = useRef<((value: LecturaGps) => void) | null>(null);
  const locationRef = useRef<LecturaGps | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const watchGenRef = useRef(0);
  const gpsPermissionDeniedRef = useRef(false);
  const dependenciaManualRef = useRef(false);
  const refrescoManualRef = useRef(false);
  const refrescoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dependenciaRef = useRef<DependenciaForm | null>(null);
  const dependenciasRef = useRef<DependenciaForm[]>([]);
  const photoPreviewRef = useRef("");
  dependenciaRef.current = dependencia;
  dependenciasRef.current = dependencias;
  photoPreviewRef.current = photoPreview;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (gpsRetryTimerRef.current !== null) {
        clearTimeout(gpsRetryTimerRef.current);
        gpsRetryTimerRef.current = null;
      }
      if (afinarTimerRef.current !== null) {
        clearTimeout(afinarTimerRef.current);
        afinarTimerRef.current = null;
      }
      if (refrescoTimerRef.current !== null) {
        clearTimeout(refrescoTimerRef.current);
        refrescoTimerRef.current = null;
      }
      afinarEsperaRef.current = null;
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []);

  // ---------------------------------------------------------------------------
  // GPS — watchPosition de alta precisión.
  // La primera lectura de un celular con datos flojos suele ser la de la red
  // (kilómetros). Se queda la de menor error y se sigue escuchando hasta que
  // afine, incluso si en el medio conectan WiFi. No hay fallback a baja
  // precisión: ese camino devolvía el punto de la torre y lo dejaba clavado.
  // ---------------------------------------------------------------------------

  const lecturaActualResuelta = useCallback((lectura: LecturaGps) => {
    return lecturaResueltaPara(
      lectura,
      dependenciaRef.current,
      dependenciasRef.current,
    );
  }, []);

  const cortarWatch = useCallback(() => {
    if (watchIdRef.current === null) return;
    watchGenRef.current += 1;
    navigator.geolocation.clearWatch(watchIdRef.current);
    watchIdRef.current = null;
  }, []);

  const adoptarLectura = useCallback(
    (next: LecturaGps): LecturaGps => {
      if (!isMountedRef.current) return locationRef.current ?? next;
      const prev = locationRef.current;
      const manual = refrescoManualRef.current;
      if (!debeAdoptarLectura(next, prev, { refrescoManual: manual })) {
        return prev ?? next;
      }
      if (manual) refrescoManualRef.current = false;
      locationRef.current = next;
      logger.log("✅ Ubicación obtenida:", next);
      setLocation(next);
      const veniaDePermiso = gpsPermissionDeniedRef.current;
      gpsPermissionDeniedRef.current = false;
      setGpsPermissionDenied(false);
      if (veniaDePermiso) setError("");
      const resuelta = lecturaActualResuelta(next);
      if (resuelta) cortarWatch();
      if (resuelta && afinarEsperaRef.current) {
        const done = afinarEsperaRef.current;
        afinarEsperaRef.current = null;
        done(next);
      }
      return next;
    },
    [cortarWatch, lecturaActualResuelta],
  );

  const iniciarWatch = useCallback(
    (opciones?: { forceRefresh?: boolean }) => {
      if (!navigator.geolocation) {
        logger.error("Geolocalización no disponible");
        setError(
          "⚠️ Tu navegador no soporta geolocalización. Por favor usa Chrome, Firefox o Safari.",
        );
        setGpsPermissionDenied(true);
        return;
      }

      if (gpsRetryTimerRef.current !== null) {
        clearTimeout(gpsRetryTimerRef.current);
        gpsRetryTimerRef.current = null;
      }
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }

      const platform = DEVICE_INFO.isIOS
        ? "iOS"
        : DEVICE_INFO.isAndroid
          ? "Android"
          : "Desktop";
      logger.log(`🔄 Solicitando ubicación GPS... (${platform})`);

      const geoOptions = DEVICE_INFO.isIOS
        ? GPS_OPTIONS_HIGH_IOS
        : DEVICE_INFO.isAndroid
          ? GPS_OPTIONS_HIGH_ANDROID
          : GPS_OPTIONS_HIGH_DESKTOP;

      if (refrescoTimerRef.current !== null) {
        clearTimeout(refrescoTimerRef.current);
        refrescoTimerRef.current = null;
      }
      if (opciones?.forceRefresh) {
        refrescoManualRef.current = true;
      }

      const gen = ++watchGenRef.current;
      if (opciones?.forceRefresh) {
        // Si en 20 s no hubo un punto nuevo, el fix anterior ya estaba resuelto:
        // se corta la escucha para no dejar el GPS prendido.
        refrescoTimerRef.current = setTimeout(() => {
          refrescoTimerRef.current = null;
          if (!isMountedRef.current || gen !== watchGenRef.current) return;
          if (!refrescoManualRef.current) return;
          const actual = locationRef.current;
          if (!actual || !lecturaActualResuelta(actual)) return;
          refrescoManualRef.current = false;
          cortarWatch();
        }, 20000);
      }
      watchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          if (!isMountedRef.current || gen !== watchGenRef.current) return;
          adoptarLectura({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracy: Number.isFinite(position.coords.accuracy)
              ? position.coords.accuracy
              : null,
          });
        },
        (err) => {
          if (!isMountedRef.current || gen !== watchGenRef.current) return;
          logger.error("❌ Error GPS:", err.message, "Código:", err.code);

          if (err.code === 1) {
            if (watchIdRef.current !== null) {
              navigator.geolocation.clearWatch(watchIdRef.current);
              watchIdRef.current = null;
            }
            gpsPermissionDeniedRef.current = true;
            setGpsPermissionDenied(true);
            setError(mensajePermisoUbicacion());
            return;
          }

          // TIMEOUT o POSITION_UNAVAILABLE no cierran la escucha: si ya hay un
          // punto, aunque sea grosero, el mismo watch lo reemplaza cuando afina
          // (por ejemplo al conectar el WiFi). Solo se reabre si no llegó nada.
          if (locationRef.current) return;
          if (gpsRetryTimerRef.current !== null) return;
          gpsRetryTimerRef.current = setTimeout(() => {
            gpsRetryTimerRef.current = null;
            if (!isMountedRef.current || gpsPermissionDeniedRef.current) return;
            if (locationRef.current) return;
            iniciarWatch();
          }, 4000);
        },
        geoOptions,
      );
    },
    [adoptarLectura, cortarWatch, lecturaActualResuelta],
  );

  const afinarAntesDeGuardar = useCallback(
    (actual: LecturaGps) =>
      new Promise<LecturaGps>((resolve) => {
        let settled = false;
        const finish = (value: LecturaGps) => {
          if (settled) return;
          settled = true;
          if (afinarEsperaRef.current === finish)
            afinarEsperaRef.current = null;
          if (afinarTimerRef.current !== null) {
            clearTimeout(afinarTimerRef.current);
            afinarTimerRef.current = null;
          }
          resolve(value);
        };
        afinarEsperaRef.current = finish;
        afinarTimerRef.current = setTimeout(
          () => finish(locationRef.current ?? actual),
          GPS_OPTIONS_AL_GUARDAR.timeout ?? 12000,
        );
        navigator.geolocation.getCurrentPosition(
          (position) => {
            const chosen = adoptarLectura({
              lat: position.coords.latitude,
              lng: position.coords.longitude,
              accuracy: Number.isFinite(position.coords.accuracy)
                ? position.coords.accuracy
                : null,
            });
            if (lecturaActualResuelta(chosen)) finish(chosen);
          },
          () => {
            // El watch sigue escuchando. Cierra la espera una lectura resuelta o el timeout.
          },
          GPS_OPTIONS_AL_GUARDAR,
        );
      }),
    [adoptarLectura, lecturaActualResuelta],
  );

  // ---------------------------------------------------------------------------
  // Carga de dependencias desde Payload.
  // El id sigue siendo el UUID de Supabase (via codigo) porque el insert
  // todavía escribe ahí. El siguiente paso saca este mapa.
  // ---------------------------------------------------------------------------

  const loadDependencias = useCallback(async () => {
    try {
      const { docs } = await sdk.find({
        collection: "dependencias",
        limit: 100,
        sort: "nombre",
        depth: 0,
      });
      const mapped: DependenciaForm[] = [];
      for (const doc of docs) {
        const supabaseId = supabaseIdPorCodigo[doc.codigo];
        if (!supabaseId) {
          logger.warn("Dependencia Payload sin UUID Supabase:", doc.codigo);
          continue;
        }
        mapped.push({
          id: supabaseId,
          payloadId: doc.id,
          nombre: doc.nombre,
          codigo: doc.codigo,
          direccion: doc.direccion ?? undefined,
          latitud: doc.latitud ?? undefined,
          longitud: doc.longitud ?? undefined,
          radio_metros: doc.radioMetros ?? undefined,
          created_at: doc.createdAt,
        });
      }
      if (isMountedRef.current) setDependencias(mapped);
    } catch (err) {
      if (!isMountedRef.current) return;
      const mensaje = mensajeErrorCarga(err);
      // warn, no error: el aviso ya queda en el formulario y console.error
      // abre el overlay de Next.
      logger.warn("Error cargando dependencias:", mensaje);
      setError(mensaje);
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Efecto inicial: cargar dependencias y escuchar el GPS mientras la
  // pantalla está abierta. Un fallo de la primera lectura no corta la escucha.
  // ---------------------------------------------------------------------------

  useEffect(() => {
    loadDependencias();

    // Pequeño delay en iOS para asegurar que el contexto de página esté listo
    const delay = DEVICE_INFO.isIOS ? 500 : 0;
    const timeoutId = setTimeout(() => iniciarWatch(), delay);

    return () => clearTimeout(timeoutId);
  }, [iniciarWatch, loadDependencias]);

  // Al volver a la pestaña (por ejemplo después de conectar el WiFi) se pide
  // de nuevo si la lectura todavía no está resuelta.
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState !== "visible") return;
      if (gpsPermissionDeniedRef.current) return;
      const actual = locationRef.current;
      if (actual && lecturaActualResuelta(actual)) return;
      iniciarWatch();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [iniciarWatch, lecturaActualResuelta]);

  // Auto-seleccionar la dependencia más cercana. Si el usuario no eligió a mano,
  // una lectura mejor (WiFi / GPS afinado) puede corregir la dependencia.
  useEffect(() => {
    if (!location || dependencias.length === 0) return;
    if (dependenciaManualRef.current) return;

    const dependenciaCercana = encontrarDependenciaMasCercanaDeLista(
      location,
      dependencias,
    );
    if (!dependenciaCercana) return;
    if (dependencia?.id === dependenciaCercana.id) return;

    const dependenciaCompleta = dependencias.find(
      (d) => d.id === dependenciaCercana.id,
    );
    if (dependenciaCompleta) {
      setDependencia(dependenciaCompleta);
      logger.log(
        `📍 Auto-seleccionada: ${dependenciaCercana.nombre} (${dependenciaCercana.distancia}m)`,
      );
    }
  }, [location, dependencias, dependencia]);

  // Aviso si hay jornada abierta: no bloquea, solo informa
  useEffect(() => {
    const dniSanitizado = sanitizeDNI(documento);
    if (!isValidDNI(dniSanitizado)) {
      setEstadoEmpleado(null);
      setAlerta("");
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const estado = await getEstadoEmpleado(dniSanitizado);
        if (!cancelled && isMountedRef.current) {
          setEstadoEmpleado(estado);
        }
      } catch (err) {
        logger.error("Error consultando estado del empleado:", err);
        if (!cancelled && isMountedRef.current) {
          setEstadoEmpleado(null);
          setAlerta("");
        }
      }
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [documento]);

  useEffect(() => {
    if (!estadoEmpleado) {
      setAlerta("");
      return;
    }
    const validacion = validarAccion(estadoEmpleado, tipoJornada, tipoFichada);
    setAlerta(validacion.alerta || "");
  }, [estadoEmpleado, tipoJornada, tipoFichada]);

  // Validar contra la dependencia elegida o, si no hay, contra la lista cargada.
  useEffect(() => {
    if (!location) {
      setLocationValidation(null);
      return;
    }
    const validation = evaluarUbicacion(location, dependencia, dependencias);
    setLocationValidation(validation);
    if (!validation) return;
    logger.log("📍 Validación GPS:", validation);
    if (
      validation.clasificacion === "imprecisa" &&
      watchIdRef.current === null &&
      !gpsPermissionDeniedRef.current
    ) {
      iniciarWatch();
    }
  }, [location, dependencia, dependencias, iniciarWatch]);

  // ---------------------------------------------------------------------------
  // Captura de foto — recibe la imagen ya optimizada (WebP 640px) desde Camera
  // Revoca la ObjectURL anterior para evitar memory leaks
  // ---------------------------------------------------------------------------

  const handlePhotoCapture = useCallback(
    (blob: Blob) => {
      // Revocar URL previa si existe para liberar memoria
      if (photoPreview) {
        URL.revokeObjectURL(photoPreview);
      }

      if (!isMountedRef.current) return;

      const previewUrl = URL.createObjectURL(blob);
      setPhotoBlob(blob);
      setPhotoPreview(previewUrl);
    },
    [photoPreview], // depende de photoPreview para revocar la URL anterior
  );

  // Limpiar foto y revocar ObjectURL al descartar
  const handleDiscardPhoto = useCallback(() => {
    if (photoPreview) {
      URL.revokeObjectURL(photoPreview);
    }
    setPhotoBlob(null);
    setPhotoPreview("");
  }, [photoPreview]);

  // Cleanup final de la ObjectURL al desmontar el componente
  useEffect(() => {
    return () => {
      if (photoPreviewRef.current) {
        URL.revokeObjectURL(photoPreviewRef.current);
      }
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Submit del formulario
  // Protegido contra doble submit con isSubmittingRef (síncrono) + loading (UI)
  // La imagen ya viene comprimida desde handlePhotoCapture
  // ---------------------------------------------------------------------------

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();

      // Bloqueo doble submit: la ref es síncrona, no depende del ciclo de render
      if (isSubmittingRef.current) return;

      const dniSanitizado = sanitizeDNI(documento);
      if (!isValidDNI(dniSanitizado)) {
        setError("Por favor ingresá un DNI válido (7 u 8 dígitos)");
        return;
      }
      if (!dependencia) {
        setError("Por favor seleccioná una dependencia");
        return;
      }
      if (!photoBlob) {
        setError("Por favor tomá una foto");
        return;
      }
      if (!locationRef.current) {
        setError("Esperando ubicación GPS...");
        return;
      }

      // Marcar como en progreso antes de cualquier await
      isSubmittingRef.current = true;
      setLoading(true);
      setError("");

      try {
        let coords = locationRef.current;
        if (!lecturaActualResuelta(coords)) {
          setSubmitStage("afinando");
          coords = await afinarAntesDeGuardar(coords);
        }

        setSubmitStage("subiendo");

        const isWebP = photoBlob.type === "image/webp";
        const ext = isWebP ? "webp" : "jpg";
        const contentType = isWebP ? "image/webp" : "image/jpeg";
        // El nombre sale del tipo elegido: tipoPersistido depende del estado,
        // que se consulta en paralelo con la subida.
        const jornadaTag =
          tipoJornada === "extra" ? `extra-${tipoFichada}` : tipoFichada;
        const fileName = `${Date.now()}-${dniSanitizado}-${jornadaTag}.${ext}`;

        let tipoPersistido: TipoFichada = tipoFichada;

        if (tipoJornada === "extra") {
          const [mediaSettled, estadoSettled] = await Promise.allSettled([
            sdk.create({
              collection: "media",
              data: {},
              file: new File([photoBlob], fileName, { type: contentType }),
            }),
            getEstadoEmpleado(dniSanitizado),
          ]);

          if (mediaSettled.status === "rejected") throw mediaSettled.reason;
          if (estadoSettled.status === "rejected") throw estadoSettled.reason;

          const media = mediaSettled.value;
          const estado = estadoSettled.value;
          const validacion = validarAccion(estado, tipoJornada, tipoFichada);
          if (validacion.alerta) {
            setAlerta(validacion.alerta);
          }

          const extraComoEntrada =
            tipoFichada === "salida" && !estado.extraAbierta;
          tipoPersistido = extraComoEntrada ? "entrada" : tipoFichada;

          setSubmitStage("guardando");

          if (tipoPersistido === "entrada") {
            logger.log("Enviando fichada extra (entrada) a Payload");
            await sdk.create({
              collection: "fichadas-extras",
              data: {
                documento: dniSanitizado,
                dependenciaEntrada: dependencia.payloadId,
                fotoEntrada: media.id,
                latitudEntrada: coords.lat,
                longitudEntrada: coords.lng,
                fechaHoraEntrada: new Date().toISOString(),
                origen: "App",
              },
            });
          } else {
            const extraId = Number(estado.extraAbierta!.id);
            const abierta = await sdk.findByID({
              collection: "fichadas-extras",
              id: extraId,
              depth: 0,
            });
            if (abierta.fechaHoraSalida) {
              setError(
                "La fichada de horas extras ya fue cerrada. Actualizá e intentá de nuevo.",
              );
              return;
            }
            logger.log("Cerrando fichada extra en Payload", extraId);
            await sdk.update({
              collection: "fichadas-extras",
              id: extraId,
              data: {
                dependenciaSalida: dependencia.payloadId,
                fotoSalida: media.id,
                latitudSalida: coords.lat,
                longitudSalida: coords.lng,
                fechaHoraSalida: new Date().toISOString(),
              },
            });
          }
        } else {
          const [uploadSettled, estadoSettled] = await Promise.allSettled([
            supabase.storage
              .from("fotos-fichadas")
              .upload(fileName, photoBlob, { contentType }),
            getEstadoEmpleado(dniSanitizado),
          ]);

          if (uploadSettled.status === "rejected") throw uploadSettled.reason;
          if (uploadSettled.value.error) throw uploadSettled.value.error;

          if (estadoSettled.status === "rejected") {
            await borrarFotoHuerfana(fileName);
            throw estadoSettled.reason;
          }

          const estado = estadoSettled.value;
          const validacion = validarAccion(estado, tipoJornada, tipoFichada);
          if (validacion.alerta) {
            setAlerta(validacion.alerta);
          }

          const { data: urlData } = supabase.storage
            .from("fotos-fichadas")
            .getPublicUrl(fileName);

          setSubmitStage("guardando");

          const fichadaData: FichadaInsert = {
            dependencia_id: dependencia.id,
            documento: dniSanitizado,
            tipo: tipoPersistido,
            foto_url: urlData.publicUrl,
            latitud: coords.lat,
            longitud: coords.lng,
          };

          logger.log("Enviando fichada:", fichadaData);

          try {
            const { error: insertError } = await supabase
              .from("fichadas")
              .insert([fichadaData]);
            if (insertError) throw insertError;
          } catch (insertErr) {
            await borrarFotoHuerfana(fileName);
            throw insertErr;
          }
        }

        // Éxito: revocar ObjectURL y limpiar estado
        if (photoPreview) URL.revokeObjectURL(photoPreview);

        setFichadaExitosa({
          tipoFichada: tipoPersistido,
          tipoJornada,
          dependenciaNombre: dependencia.nombre,
        });

        // Resetear formulario para la próxima fichada
        setDocumento("");
        setPhotoBlob(null);
        setPhotoPreview("");
        setDependencia(null);
        dependenciaManualRef.current = false;
        refrescoManualRef.current = false;
        setTipoFichada("entrada");
        setTipoJornada("normal");
        setAlerta("");
        setEstadoEmpleado(null);
        const lecturaGuardada = locationRef.current;
        if (
          lecturaGuardada &&
          !lecturaResueltaPara(
            lecturaGuardada,
            null,
            dependenciasRef.current,
          ) &&
          watchIdRef.current === null
        ) {
          iniciarWatch();
        }
      } catch (err) {
        setError(handleSupabaseError(err));
        logger.error("Error al registrar fichada:", err);
      } finally {
        // Siempre desbloquear, incluso en error
        isSubmittingRef.current = false;
        setLoading(false);
        setSubmitStage(null);
      }
    },
    [
      documento,
      dependencia,
      photoBlob,
      photoPreview,
      tipoFichada,
      tipoJornada,
      afinarAntesDeGuardar,
      lecturaActualResuelta,
      iniciarWatch,
    ],
  );

  // ---------------------------------------------------------------------------
  // Mensaje del botón de submit según etapa
  // ---------------------------------------------------------------------------

  const submitButtonLabel = () => {
    if (!loading) return "Registrar Fichada";
    switch (submitStage) {
      case "afinando":
        return "Afinando ubicación...";
      case "subiendo":
        return "Subiendo foto...";
      case "guardando":
        return "Guardando fichada...";
      default:
        return "Registrando fichada...";
    }
  };

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  if (fichadaExitosa) {
    return (
      <FichadaSuccess
        tipoFichada={fichadaExitosa.tipoFichada}
        tipoJornada={fichadaExitosa.tipoJornada}
        dependenciaNombre={fichadaExitosa.dependenciaNombre}
        onVolver={() => setFichadaExitosa(null)}
      />
    );
  }

  const botonActualizarUbicacion = (
    <button
      type="button"
      onClick={() => iniciarWatch({ forceRefresh: true })}
      disabled={loading}
      className="mt-3 w-full bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white px-4 py-2 rounded-lg transition flex items-center justify-center gap-2 text-sm font-medium"
    >
      <MapPin className="w-4 h-4" />
      Actualizar ubicación
    </button>
  );

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 py-8 px-4">
      <div className="max-w-lg mx-auto">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-6 space-y-6">
          {/* Header */}
          <div className="text-center space-y-2">
            <div className="flex justify-center">
              <div className="bg-[#b6c544] p-3 rounded-full">
                <Building2 className="w-8 h-8 text-white" />
              </div>
            </div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
              Registro de Fichada
            </h1>
            {dependencia && (
              <p className="text-gray-600 dark:text-gray-400">
                {dependencia.nombre}
              </p>
            )}
          </div>

          {/* Aviso de jornada abierta: no bloquea el registro */}
          {alerta && (
            <div className="bg-amber-50 border border-amber-400 text-amber-800 dark:bg-amber-900/20 dark:border-amber-500 dark:text-amber-300 px-4 py-3 rounded-lg flex items-start gap-2">
              <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" />
              <span>{alerta}</span>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded-lg flex items-center gap-2">
              <AlertCircle className="w-5 h-5" />
              <span>{error}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Documento */}
            <div>
              <label
                htmlFor="documento"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
              >
                Documento (DNI)
              </label>
              <input
                type="text"
                id="documento"
                value={documento}
                onChange={(e) => setDocumento(sanitizeDNI(e.target.value))}
                placeholder="Ingrese su DNI"
                maxLength={8}
                className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-700 dark:text-white"
                disabled={loading}
                required
              />
            </div>

            {/* Selector de tipo de jornada */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                Tipo de jornada
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setTipoJornada("normal")}
                  disabled={loading}
                  className={`flex items-center justify-center gap-2 px-4 py-4 rounded-lg border-2 transition ${
                    tipoJornada === "normal"
                      ? "bg-[#f0f9e6] border-[#b6c544] text-[#076633] dark:bg-[#b6c544]/20 dark:border-[#b6c544] dark:text-[#b6c544]"
                      : "bg-white border-gray-300 text-gray-700 hover:border-gray-400 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300"
                  }`}
                >
                  <Building2 className="w-5 h-5" />
                  <span className="font-semibold">Jornada Normal</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTipoJornada("extra")}
                  disabled={loading}
                  className={`flex items-center justify-center gap-2 px-4 py-4 rounded-lg border-2 transition ${
                    tipoJornada === "extra"
                      ? "bg-[#7bcbe2]/15 border-[#7bcbe2] text-[#076633] dark:bg-[#7bcbe2]/20 dark:border-[#7bcbe2] dark:text-[#7bcbe2]"
                      : "bg-white border-gray-300 text-gray-700 hover:border-gray-400 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300"
                  }`}
                >
                  <Clock className="w-5 h-5" />
                  <span className="font-semibold">Horas Extras</span>
                </button>
              </div>
            </div>

            {/* Selector de Tipo de Fichada */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                Tipo de Fichada
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setTipoFichada("entrada")}
                  disabled={loading}
                  className={`flex items-center justify-center gap-2 px-4 py-4 rounded-lg border-2 transition ${
                    tipoFichada === "entrada"
                      ? "bg-green-50 border-green-500 text-green-700 dark:bg-green-900/20 dark:border-green-500 dark:text-green-400"
                      : "bg-white border-gray-300 text-gray-700 hover:border-gray-400 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300"
                  }`}
                >
                  <LogIn className="w-5 h-5" />
                  <span className="font-semibold">Entrada</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTipoFichada("salida")}
                  disabled={loading}
                  className={`flex items-center justify-center gap-2 px-4 py-4 rounded-lg border-2 transition ${
                    tipoFichada === "salida"
                      ? "bg-orange-50 border-orange-500 text-orange-700 dark:bg-orange-900/20 dark:border-orange-500 dark:text-orange-400"
                      : "bg-white border-gray-300 text-gray-700 hover:border-gray-400 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300"
                  }`}
                >
                  <LogOut className="w-5 h-5" />
                  <span className="font-semibold">Salida</span>
                </button>
              </div>
            </div>

            {/* Selector de Dependencia */}
            <div>
              <label
                htmlFor="dependencia"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
              >
                Dependencia
              </label>
              <select
                id="dependencia"
                value={dependencia?.id || ""}
                onChange={(e) => {
                  const selected = dependencias.find(
                    (d) => d.id === e.target.value,
                  );
                  dependenciaManualRef.current = Boolean(selected);
                  setDependencia(selected || null);
                }}
                className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-700 dark:text-white"
                disabled={loading}
                required
              >
                <option value="">Seleccione una dependencia</option>
                {dependencias.map((dep) => (
                  <option key={dep.id} value={dep.id}>
                    {dep.nombre}
                  </option>
                ))}
              </select>
            </div>

            {/* Cámara */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Foto (obligatorio)
              </label>
              {!photoPreview ? (
                <Camera onCapture={handlePhotoCapture} disabled={loading} />
              ) : (
                <div className="space-y-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photoPreview}
                    alt="Foto capturada"
                    className="w-full rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={handleDiscardPhoto}
                    className="w-full bg-gray-600 hover:bg-gray-700 text-white px-4 py-2 rounded-lg transition"
                    disabled={loading}
                  >
                    Tomar otra foto
                  </button>
                </div>
              )}
            </div>

            {/* Location Status */}
            <div className="space-y-3">
              {location && locationValidation?.clasificacion === "valida" ? (
                <div className="bg-green-50 dark:bg-green-900/20 border border-green-300 dark:border-green-700 rounded-lg p-3 flex items-start gap-2">
                  <MapPin className="w-5 h-5 text-green-600 dark:text-green-400 flex-shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="text-green-700 dark:text-green-300 font-medium text-sm">
                      ✓ Ubicación válida
                    </p>
                    <p className="text-green-600 dark:text-green-400 text-xs mt-1">
                      {locationValidation.mensaje}
                    </p>
                  </div>
                </div>
              ) : location &&
                locationValidation?.clasificacion === "imprecisa" ? (
                <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-300 dark:border-blue-700 rounded-lg p-3">
                  <div className="flex items-start gap-2">
                    <MapPin className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <p className="text-blue-700 dark:text-blue-300 font-medium text-sm">
                        Ubicación poco precisa
                      </p>
                      <p className="text-blue-600 dark:text-blue-400 text-xs mt-1">
                        {locationValidation.mensaje}
                      </p>
                    </div>
                  </div>
                  {botonActualizarUbicacion}
                </div>
              ) : location && locationValidation?.clasificacion === "fuera" ? (
                <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-300 dark:border-yellow-700 rounded-lg p-3">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-5 h-5 text-yellow-600 dark:text-yellow-400 flex-shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <p className="text-yellow-700 dark:text-yellow-300 font-medium text-sm">
                        ⚠️ Advertencia: Estás fuera del rango
                      </p>
                      <p className="text-yellow-600 dark:text-yellow-400 text-xs mt-1">
                        {locationValidation.mensaje}
                      </p>
                      <p className="text-yellow-600 dark:text-yellow-400 text-xs mt-2 italic">
                        Podés fichar igual, pero tu ubicación quedará
                        registrada.
                      </p>
                    </div>
                  </div>
                  {botonActualizarUbicacion}
                </div>
              ) : gpsPermissionDenied ? (
                <div className="bg-orange-50 dark:bg-orange-900/20 border border-orange-300 dark:border-orange-700 rounded-lg p-3">
                  <div className="flex items-start gap-2 mb-3">
                    <AlertCircle className="w-5 h-5 text-orange-600 dark:text-orange-400 flex-shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <p className="text-orange-700 dark:text-orange-300 font-medium text-sm">
                        ⚠️ Permisos de ubicación necesarios
                      </p>
                      <p className="text-orange-600 dark:text-orange-400 text-xs mt-1">
                        Debes habilitar la ubicación para fichar. Asegúrate de:
                      </p>
                      <ul className="text-orange-600 dark:text-orange-400 text-xs mt-2 ml-4 list-disc space-y-1">
                        <li>Tener GPS/ubicación activado en tu dispositivo</li>
                        <li>
                          Dar permisos de ubicación a este sitio en el navegador
                        </li>
                        <li>
                          Estar en BIBLIOTECA, CIC o NIDO (a menos de 100m)
                        </li>
                      </ul>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      gpsPermissionDeniedRef.current = false;
                      setGpsPermissionDenied(false);
                      setError("");
                      iniciarWatch();
                    }}
                    className="w-full bg-orange-600 hover:bg-orange-700 text-white px-4 py-2 rounded-lg transition flex items-center justify-center gap-2 text-sm font-medium"
                  >
                    <MapPin className="w-4 h-4" />
                    Reintentar GPS
                  </button>
                </div>
              ) : (
                <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-300 dark:border-blue-700 rounded-lg p-3">
                  <div className="flex items-center gap-2">
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                    <span className="text-blue-700 dark:text-blue-300 text-sm">
                      Obteniendo ubicación GPS...
                    </span>
                  </div>
                  <p className="text-blue-600 dark:text-blue-400 text-xs mt-2">
                    Con datos flojos tarda. El WiFi del lugar lo acelera.
                  </p>
                  {botonActualizarUbicacion}
                </div>
              )}
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={
                loading || !dependencia || !documento || !photoBlob || !location
              }
              className="w-full bg-[#b6c544] hover:bg-[#9fb338] disabled:bg-gray-400 text-white font-medium py-4 rounded-lg transition-colors flex items-center justify-center gap-2 text-lg shadow-lg hover:shadow-xl"
            >
              {loading ? (
                <>
                  <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                  {submitButtonLabel()}
                </>
              ) : (
                "Registrar Fichada"
              )}
            </button>

            {/* Indicador de qué falta */}
            {(!documento || !dependencia || !photoBlob || !location) && (
              <div className="text-sm text-gray-500 dark:text-gray-400 space-y-2">
                <div className="text-center">
                  {!documento && "⚠ Falta: DNI • "}
                  {!dependencia && "⚠ Falta: Dependencia • "}
                  {!photoBlob && "⚠ Falta: Foto • "}
                  {!location && "⚠ Falta: Ubicación GPS"}
                </div>
                {gpsPermissionDenied && (
                  <div className="text-orange-600 dark:text-orange-400 font-medium text-center bg-orange-50 dark:bg-orange-900/20 p-2 rounded border border-orange-200 dark:border-orange-800">
                    🔒 Habilita los permisos de ubicación para continuar
                  </div>
                )}
              </div>
            )}

            {/* Advertencia adicional si está fuera de rango pero puede fichar */}
            {documento &&
              dependencia &&
              photoBlob &&
              location &&
              locationValidation?.clasificacion === "fuera" && (
                <div className="text-sm text-yellow-700 dark:text-yellow-300 text-center bg-yellow-50 dark:bg-yellow-900/20 p-3 rounded-lg border border-yellow-200 dark:border-yellow-800">
                  ⚠️ <strong>Importante:</strong> Tu ubicación actual quedará
                  registrada aunque estés fuera del rango permitido.
                </div>
              )}
            {documento &&
              dependencia &&
              photoBlob &&
              location &&
              locationValidation?.clasificacion === "imprecisa" && (
                <div className="text-sm text-blue-700 dark:text-blue-300 text-center bg-blue-50 dark:bg-blue-900/20 p-3 rounded-lg border border-blue-200 dark:border-blue-800">
                  Si registrás ahora, se guarda este punto aproximado. Con WiFi
                  suele afinar en unos segundos.
                </div>
              )}
          </form>

          {dependencias.length === 0 && !error && (
            <div className="text-center text-sm text-gray-500 dark:text-gray-400">
              <AlertCircle className="w-5 h-5 mx-auto mb-2" />
              Cargando dependencias...
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="text-center mt-6 space-y-2">
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Municipalidad de San Benito
          </p>
          <a
            href="/admin"
            className="inline-block text-sm text-[#076633] hover:text-[#054d26] dark:text-[#b6c544] hover:underline font-medium"
          >
            Acceso Recursos Humanos →
          </a>
          <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">
            v{APP_VERSION}
          </p>
        </div>
      </div>
    </div>
  );
}
