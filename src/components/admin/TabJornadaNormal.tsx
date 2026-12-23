"use client";

import {
  downloadFile,
  generateCSVContent,
  generateTXTContent,
  rowsToCSV,
} from "@/lib/export";
import { calcularDistancia } from "@/lib/gpsConfig";
import { emparejarJornadas, formatHoras, type Jornada } from "@/lib/jornadas";
import { sdk } from "@/lib/payload/client";
import type { Dependencia, FichadaConDependencia } from "@/lib/supabase";
import {
  getThisMonthRange,
  getThisWeekRange,
  getTodayRange,
  handleSupabaseError,
  logger,
} from "@/lib/utils";
import type {
  Media,
  Dependencia as PayloadDependencia,
  Fichada as PayloadFichada,
} from "@/payload-types";
import { AlertCircle, Clock, List, Plus } from "lucide-react";
import type { Where } from "payload";
import { useCallback, useEffect, useState } from "react";
import EditRegistroModal, { type EditTarget } from "./EditRegistroModal";
import ExportButtons, { type ExportAction } from "./ExportButtons";
import FichadaModal from "./FichadaModal";
import FichadasFilters from "./FichadasFilters";
import FichadasTable from "./FichadasTable";
import JornadasTable from "./JornadasTable";
import PaginationBar, { PAGE_SIZE_OPTIONS } from "./PaginationBar";
import StatsCards from "./StatsCards";

const EXPORT_BATCH_SIZE = 1000;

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

const mapFichada = (doc: PayloadFichada): FichadaConDependencia => {
  const depDoc =
    doc.dependencia && typeof doc.dependencia === "object"
      ? doc.dependencia
      : null;
  const fotoDoc =
    doc.foto && typeof doc.foto === "object" ? (doc.foto as Media) : null;
  const dependencia = depDoc ? mapDependencia(depDoc) : undefined;
  return {
    id: String(doc.id),
    dependencia_id:
      dependencia?.id ??
      (typeof doc.dependencia === "number" ? String(doc.dependencia) : ""),
    documento: doc.documento,
    tipo: doc.tipo,
    foto_url: fotoDoc?.url ?? undefined,
    latitud: doc.latitud ?? undefined,
    longitud: doc.longitud ?? undefined,
    fecha_hora: doc.fechaHora,
    origen: doc.origen,
    created_at: doc.createdAt,
    editado_por: doc.editadoPor ?? null,
    editado_at: doc.editadoAt ?? null,
    motivo_edicion: doc.motivoEdicion ?? null,
    dependencia,
  };
};

interface TabJornadaNormalProps {
  refreshKey: number;
}

export default function TabJornadaNormal({
  refreshKey,
}: TabJornadaNormalProps) {
  const [fichadas, setFichadas] = useState<FichadaConDependencia[]>([]);
  const [displayFichadas, setDisplayFichadas] = useState<
    FichadaConDependencia[]
  >([]);
  const [dependencias, setDependencias] = useState<Dependencia[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [vista, setVista] = useState<"eventos" | "jornadas">("eventos");
  const [jornadas, setJornadas] = useState<Jornada[]>([]);

  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [itemsPerPage, setItemsPerPage] = useState<number>(
    PAGE_SIZE_OPTIONS[0],
  );
  const [exportingAll, setExportingAll] = useState(false);

  const [searchDni, setSearchDni] = useState("");
  const [selectedDependencia, setSelectedDependencia] = useState("");
  const [selectedTipo, setSelectedTipo] = useState("");
  const [soloFueraDeRango, setSoloFueraDeRango] = useState(false);
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");

  const [selectedFichada, setSelectedFichada] =
    useState<FichadaConDependencia | null>(null);
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);

  const calcularDistanciaDependencia = useCallback(
    (
      fichada: FichadaConDependencia,
    ): { distancia: number; valida: boolean } | null => {
      if (
        !fichada.latitud ||
        !fichada.longitud ||
        !fichada.dependencia?.latitud ||
        !fichada.dependencia?.longitud
      ) {
        return null;
      }
      const distancia = calcularDistancia(
        fichada.latitud,
        fichada.longitud,
        fichada.dependencia.latitud,
        fichada.dependencia.longitud,
      );
      const radioPermitido = fichada.dependencia.radio_metros || 100;
      return {
        distancia: Math.round(distancia),
        valida: distancia <= radioPermitido,
      };
    },
    [],
  );

  const buildWhere = useCallback((): Where | undefined => {
    const and: Where[] = [];
    if (searchDni) and.push({ documento: { contains: searchDni } });
    if (selectedDependencia) {
      and.push({ dependencia: { equals: Number(selectedDependencia) } });
    }
    if (selectedTipo) and.push({ tipo: { equals: selectedTipo } });
    if (fechaDesde) {
      and.push({ fechaHora: { greater_than_equal: `${fechaDesde}T00:00:00` } });
    }
    if (fechaHasta) {
      and.push({
        fechaHora: { less_than_equal: `${fechaHasta}T23:59:59.999` },
      });
    }
    return and.length > 0 ? { and } : undefined;
  }, [searchDni, selectedDependencia, selectedTipo, fechaDesde, fechaHasta]);

  const applyClientFilters = useCallback(
    (data: FichadaConDependencia[]) => {
      if (!soloFueraDeRango) return data;
      return data.filter((f) => {
        const distanciaInfo = calcularDistanciaDependencia(f);
        return distanciaInfo && !distanciaInfo.valida;
      });
    },
    [soloFueraDeRango, calcularDistanciaDependencia],
  );

  useEffect(() => {
    setDisplayFichadas(applyClientFilters(fichadas));
  }, [fichadas, applyClientFilters]);

  const fetchAllFiltered = async (): Promise<FichadaConDependencia[]> => {
    const allRecords: FichadaConDependencia[] = [];
    let page = 1;
    let totalPages = 1;
    while (page <= totalPages) {
      const result = await sdk.find({
        collection: "fichadas",
        where: buildWhere(),
        sort: "-fechaHora",
        limit: EXPORT_BATCH_SIZE,
        page,
        depth: 1,
      });
      allRecords.push(...result.docs.map(mapFichada));
      totalPages = result.totalPages || 1;
      if (result.docs.length === 0) break;
      page += 1;
    }
    return allRecords;
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const depsRes = await sdk.find({
        collection: "dependencias",
        limit: 100,
        sort: "nombre",
        depth: 0,
      });
      const depData = depsRes.docs.map(mapDependencia);
      setDependencias(depData);

      if (vista === "jornadas") {
        const all = await fetchAllFiltered();
        setFichadas(all);
        setTotalCount(all.length);
        setJornadas(emparejarJornadas(all));
      } else {
        const result = await sdk.find({
          collection: "fichadas",
          where: buildWhere(),
          sort: "-fechaHora",
          limit: itemsPerPage,
          page: currentPage,
          depth: 1,
        });
        setTotalCount(result.totalDocs || 0);
        setFichadas(result.docs.map(mapFichada));
        setJornadas([]);
      }
    } catch (err) {
      logger.error("Error cargando datos:", err);
      setError(handleSupabaseError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentPage,
    itemsPerPage,
    searchDni,
    selectedDependencia,
    selectedTipo,
    fechaDesde,
    fechaHasta,
    vista,
    buildWhere,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchDni,
    selectedDependencia,
    selectedTipo,
    fechaDesde,
    fechaHasta,
    itemsPerPage,
    vista,
  ]);

  const exportToCSV = () => {
    downloadFile(
      generateCSVContent(displayFichadas),
      `fichadas_pagina_${currentPage}_${new Date().toISOString().split("T")[0]}.csv`,
      "text/csv;charset=utf-8;",
    );
  };

  const exportToTXT = () => {
    downloadFile(
      generateTXTContent(displayFichadas),
      `fichadas_pagina_${currentPage}_${new Date().toISOString().split("T")[0]}.txt`,
      "text/plain;charset=utf-8;",
    );
  };

  const exportAllCSV = async () => {
    setExportingAll(true);
    try {
      const allData = await fetchAllFiltered();
      downloadFile(
        generateCSVContent(allData),
        `fichadas_completo_${new Date().toISOString().split("T")[0]}.csv`,
        "text/csv;charset=utf-8;",
      );
    } catch (err) {
      logger.error("Error exportando CSV:", err);
      setError("Error al exportar. Intente nuevamente.");
    } finally {
      setExportingAll(false);
    }
  };

  const exportAllTXT = async () => {
    setExportingAll(true);
    try {
      const allData = await fetchAllFiltered();
      downloadFile(
        generateTXTContent(allData),
        `fichadas_completo_${new Date().toISOString().split("T")[0]}.txt`,
        "text/plain;charset=utf-8;",
      );
    } catch (err) {
      logger.error("Error exportando TXT:", err);
      setError("Error al exportar. Intente nuevamente.");
    } finally {
      setExportingAll(false);
    }
  };

  const exportJornadasCSV = async () => {
    setExportingAll(true);
    try {
      const allData =
        vista === "jornadas" ? fichadas : await fetchAllFiltered();
      const paired = emparejarJornadas(allData);
      const headers = [
        "DNI",
        "Fecha",
        "Entrada",
        "Salida",
        "Horas",
        "Supera 7hs",
        "Estado",
      ];
      const rows = paired.map((j) => [
        j.documento,
        new Date(j.entrada.fecha_hora).toLocaleDateString("es-AR"),
        new Date(j.entrada.fecha_hora).toLocaleTimeString("es-AR", {
          hour12: false,
        }),
        j.salida
          ? new Date(j.salida.fecha_hora).toLocaleTimeString("es-AR", {
              hour12: false,
            })
          : "",
        j.horas != null ? formatHoras(j.horas) : "",
        j.excedeLimite ? "Sí" : "No",
        j.incompleta ? "Sin salida" : "Completa",
      ]);
      downloadFile(
        rowsToCSV(headers, rows),
        `jornadas_${new Date().toISOString().split("T")[0]}.csv`,
        "text/csv;charset=utf-8;",
      );
    } catch (err) {
      logger.error("Error exportando jornadas:", err);
      setError("Error al exportar. Intente nuevamente.");
    } finally {
      setExportingAll(false);
    }
  };

  const clearFilters = () => {
    setSearchDni("");
    setSelectedDependencia("");
    setSelectedTipo("");
    setSoloFueraDeRango(false);
    setFechaDesde("");
    setFechaHasta("");
  };

  const setQuickFilter = (filterType: "hoy" | "semana" | "mes") => {
    const range =
      filterType === "hoy"
        ? getTodayRange()
        : filterType === "semana"
          ? getThisWeekRange()
          : getThisMonthRange();
    setFechaDesde(range.desde);
    setFechaHasta(range.hasta);
  };

  const pageActions: ExportAction[] = [
    {
      id: "txt-page",
      label: `TXT página (${displayFichadas.length})`,
      onClick: exportToTXT,
      disabled: displayFichadas.length === 0,
      variant: "primary",
      icon: "file",
    },
    {
      id: "csv-page",
      label: `CSV página (${displayFichadas.length})`,
      onClick: exportToCSV,
      disabled: displayFichadas.length === 0,
      variant: "green",
    },
  ];

  const allActions: ExportAction[] = [
    {
      id: "txt-all",
      label: `Exportar Todo TXT (${totalCount} registros)`,
      onClick: exportAllTXT,
      disabled: exportingAll || totalCount === 0,
      loading: exportingAll,
      variant: "dark",
      icon: "file",
    },
    {
      id: "csv-all",
      label: `Exportar Todo CSV (${totalCount} registros)`,
      onClick: exportAllCSV,
      disabled: exportingAll || totalCount === 0,
      loading: exportingAll,
      variant: "blue",
    },
    {
      id: "csv-jornadas",
      label: "CSV Jornadas",
      onClick: exportJornadasCSV,
      disabled: exportingAll,
      loading: exportingAll,
      variant: "green",
    },
  ];

  const displayedJornadas = soloFueraDeRango
    ? jornadas.filter((j) => {
        const entrada = {
          ...j.entrada,
          dependencia: dependencias.find(
            (d) => d.id === j.entrada.dependencia_id,
          ),
        };
        const info = calcularDistanciaDependencia(entrada);
        return info && !info.valida;
      })
    : jornadas;

  return (
    <>
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-6 mb-6">
        <StatsCards
          totalFichadas={totalCount}
          entradas={displayFichadas.filter((f) => f.tipo === "entrada").length}
          salidas={displayFichadas.filter((f) => f.tipo === "salida").length}
          dependencias={dependencias.length}
        />
      </div>

      <FichadasFilters
        searchDni={searchDni}
        setSearchDni={setSearchDni}
        selectedDependencia={selectedDependencia}
        setSelectedDependencia={setSelectedDependencia}
        selectedTipo={selectedTipo}
        setSelectedTipo={setSelectedTipo}
        soloFueraDeRango={soloFueraDeRango}
        setSoloFueraDeRango={setSoloFueraDeRango}
        fechaDesde={fechaDesde}
        setFechaDesde={setFechaDesde}
        fechaHasta={fechaHasta}
        setFechaHasta={setFechaHasta}
        dependencias={dependencias}
        onClearFilters={clearFilters}
        onQuickFilter={setQuickFilter}
      />

      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-6 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <ExportButtons
            pageActions={vista === "eventos" ? pageActions : []}
            allActions={allActions}
            exportingAll={exportingAll}
          />
          <button
            type="button"
            onClick={() => setEditTarget({ kind: "normal" })}
            className="flex items-center gap-2 bg-[#076633] hover:bg-[#054d26] text-white px-4 py-2 rounded-lg text-sm"
          >
            <Plus className="w-4 h-4" />
            Nuevo registro manual
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded-lg mb-6 flex items-center gap-2">
          <AlertCircle className="w-5 h-5" />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-6 pt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setVista("eventos")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg border-2 text-sm font-semibold transition ${
              vista === "eventos"
                ? "bg-[#f0f9e6] border-[#b6c544] text-[#076633] dark:bg-[#b6c544]/20 dark:border-[#b6c544] dark:text-[#b6c544]"
                : "bg-white border-gray-300 text-gray-700 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300"
            }`}
          >
            <List className="w-4 h-4" />
            Eventos
          </button>
          <button
            type="button"
            onClick={() => setVista("jornadas")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg border-2 text-sm font-semibold transition ${
              vista === "jornadas"
                ? "bg-[#f0f9e6] border-[#b6c544] text-[#076633] dark:bg-[#b6c544]/20 dark:border-[#b6c544] dark:text-[#b6c544]"
                : "bg-white border-gray-300 text-gray-700 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300"
            }`}
          >
            <Clock className="w-4 h-4" />
            Jornadas
          </button>
        </div>

        {vista === "eventos" ? (
          <FichadasTable
            fichadas={displayFichadas}
            loading={loading}
            onSelectFichada={setSelectedFichada}
            onEditFichada={(f) =>
              setEditTarget({ kind: "normal", registro: f })
            }
          />
        ) : (
          <JornadasTable
            jornadas={displayedJornadas}
            dependencias={dependencias}
            loading={loading}
            onSelectEntrada={(j) =>
              setSelectedFichada({
                ...j.entrada,
                dependencia: dependencias.find(
                  (d) => d.id === j.entrada.dependencia_id,
                ),
              })
            }
            onSelectSalida={(j) => {
              if (!j.salida) return;
              setSelectedFichada({
                ...j.salida,
                dependencia: dependencias.find(
                  (d) => d.id === j.salida?.dependencia_id,
                ),
              });
            }}
          />
        )}

        {vista === "eventos" && !loading && (
          <PaginationBar
            currentPage={currentPage}
            totalCount={totalCount}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={setItemsPerPage}
          />
        )}
      </div>

      <FichadaModal
        fichada={selectedFichada}
        onClose={() => setSelectedFichada(null)}
      />
      <EditRegistroModal
        target={editTarget}
        dependencias={dependencias}
        onClose={() => setEditTarget(null)}
        onSaved={loadData}
      />
    </>
  );
}
