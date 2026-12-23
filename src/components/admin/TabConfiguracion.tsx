"use client";

import { useEffect, useState } from "react";
import { sdk } from "@/lib/payload/client";
import type { Dependencia } from "@/lib/supabase";
import type { Dependencia as PayloadDependencia } from "@/payload-types";
import { logger } from "@/lib/utils";
import DependenciasManager from "./DependenciasManager";
import ImportRelojFisico from "./ImportRelojFisico";

const mapDependencia = (doc: PayloadDependencia): Dependencia => ({
  id: String(doc.id),
  nombre: doc.nombre,
  codigo: doc.codigo,
  direccion: doc.direccion ?? undefined,
  latitud: doc.latitud ?? undefined,
  longitud: doc.longitud ?? undefined,
  radio_metros: doc.radioMetros ?? undefined,
  created_at: doc.createdAt,
});

interface TabConfiguracionProps {
  refreshKey: number;
}

export default function TabConfiguracion({
  refreshKey,
}: TabConfiguracionProps) {
  const [dependencias, setDependencias] = useState<Dependencia[]>([]);

  const loadDependencias = async () => {
    try {
      const { docs } = await sdk.find({
        collection: "dependencias",
        limit: 100,
        sort: "nombre",
        depth: 0,
      });
      setDependencias(docs.map(mapDependencia));
    } catch (err) {
      logger.error("Error cargando dependencias:", err);
    }
  };

  useEffect(() => {
    loadDependencias();
  }, [refreshKey]);

  return (
    <div className="space-y-6">
      <DependenciasManager />
      <ImportRelojFisico
        dependencias={dependencias}
        onImportComplete={loadDependencias}
      />
    </div>
  );
}
