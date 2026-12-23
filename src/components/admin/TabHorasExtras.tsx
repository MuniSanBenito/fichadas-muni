"use client";

import { downloadFile, generateRelojLine, rowsToCSV } from "@/lib/export";
import {
  agruparHorasPorEmpleado,
  calcularHorasExtra,
  evaluarExtra,
  formatHoras,
  sumarHoras,
} from "@/lib/jornadas";
import { sdk } from "@/lib/payload/client";
import type { Dependencia, FichadaExtraConDeps } from "@/lib/supabase";
import {
  getMesActualRange,
  getSemanaLunesRange,
  getThisMonthRange,
  getThisWeekRange,
  getTodayRange,
  handleSupabaseError,
  logger,
} from "@/lib/utils";
import type {
  FichadasExtra,
  Media,
  Dependencia as PayloadDependencia,
} from "@/payload-types";
import { AlertCircle, Plus } from "lucide-react";
import type { Where } from "payload";
import { useCallback, useEffect, useState } from "react";
import EditRegistroModal, { type EditTarget } from "./EditRegistroModal";
import ExportButtons, { type ExportAction } from "./ExportButtons";
import ExtraModal from "./ExtraModal";
import ExtrasResumenTable from "./ExtrasResumenTable";
import ExtrasStatsCards from "./ExtrasStatsCards";
import ExtrasTable from "./ExtrasTable";
import FichadasFilters from "./FichadasFilters";
import PaginationBar, { PAGE_SIZE_OPTIONS } from "./PaginationBar";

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

const asDependencia = (
  value: number | PayloadDependencia | null | undefined,
): PayloadDependencia | null =>
  value && typeof value === "object" ? value : null;

const asMedia = (value: number | Media | null | undefined): Media | null =>
  value && typeof value === "object" ? value : null;

const relId = (
  value: number | PayloadDependencia | null | undefined,
): string | null => {
  if (typeof value === "number") return String(value);
  if (value && typeof value === "object") return String(value.id);
  return null;
};

const mapExtra = (doc: FichadasExtra): FichadaExtraConDeps => {
  const depIn = asDependencia(doc.dependenciaEntrada);
  const depOut = asDependencia(doc.dependenciaSalida);
  const fotoIn = asMedia(doc.fotoEntrada);
  const fotoOut = asMedia(doc.fotoSalida);
  return {
    id: String(doc.id),
    documento: doc.documento,
    dependencia_id_entrada: relId(doc.dependenciaEntrada),
    foto_url_entrada: fotoIn?.url ?? null,
    latitud_entrada: doc.latitudEntrada ?? null,
    longitud_entrada: doc.longitudEntrada ?? null,
    fecha_hora_entrada: doc.fechaHoraEntrada,
    dependencia_id_salida: relId(doc.dependenciaSalida),
    foto_url_salida: fotoOut?.url ?? null,
    latitud_salida: doc.latitudSalida ?? null,
    longitud_salida: doc.longitudSalida ?? null,
    fecha_hora_salida: doc.fechaHoraSalida ?? null,
    origen: doc.origen,
    editado_por: doc.editadoPor ?? null,
    editado_at: doc.editadoAt ?? null,
    motivo_edicion: doc.motivoEdicion ?? null,
    created_at: doc.createdAt,
    dependenciaEntrada: depIn ? mapDependencia(depIn) : undefined,
    dependenciaSalida: depOut ? mapDependencia(depOut) : undefined,
  };
};

const depFilter = (depsFilter: string): Where | undefined => {
  if (!depsFilter) return undefined;
  const id = Number(depsFilter);
  return {
    or: [
      { dependenciaEntrada: { equals: id } },
      { dependenciaSalida: { equals: id } },
    ],
  };
};

const TIPO_OPTIONS = [
  { value: "", label: "Todas" },
  { value: "completas", label: "Completas" },
  { value: "en_curso", label: "En curso" },
  { value: "revisar", label: "Requieren revisión" },
];

interface TabHorasExtrasProps {
  refreshKey: number;
}

export default function TabHorasExtras({ refreshKey }: TabHorasExtrasProps) {
  const [extras, setExtras] = useState<FichadaExtraConDeps[]>([]);
  const [displayExtras, setDisplayExtras] = useState<FichadaExtraConDeps[]>([]);
  const [dependencias, setDependencias] = useState<Dependencia[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [itemsPerPage, setItemsPerPage] = useState<number>(
    PAGE_SIZE_OPTIONS[0],
  );
  const [exportingAll, setExportingAll] = useState(false);

  const [searchDni, setSearchDni] = useState("");
  const [selectedDependencia, setSelectedDependencia] = useState("");
  const [selectedTipo, setSelectedTipo] = useState("");
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");

  const [horasSemana, setHorasSemana] = useState(0);
  const [horasMes, setHorasMes] = useState(0);
  const [empleadosMes, setEmpleadosMes] = useState(0);
  const [extrasAbiertas, setExtrasAbiertas] = useState(0);

  const [selectedExtra, setSelectedExtra] =
    useState<FichadaExtraConDeps | null>(null);
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);

  const buildWhere = useCallback((): Where | undefined => {
    const and: Where[] = [];
    if (searchDni) and.push({ documento: { contains: searchDni } });
    const dep = depFilter(selectedDependencia);
    if (dep) and.push(dep);
    if (fechaDesde) {
      and.push({
        fechaHoraEntrada: { greater_than_equal: `${fechaDesde}T00:00:00` },
      });
    }
    if (fechaHasta) {
      and.push({
        fechaHoraEntrada: { less_than_equal: `${fechaHasta}T23:59:59.999` },
      });
    }
    if (selectedTipo === "completas") {
      and.push({ fechaHoraSalida: { exists: true } });
    } else if (selectedTipo === "en_curso") {
      and.push({ fechaHoraSalida: { exists: false } });
    }
    return and.length > 0 ? { and } : undefined;
  }, [searchDni, selectedDependencia, selectedTipo, fechaDesde, fechaHasta]);

  const applyClientFilters = useCallback(
    (data: FichadaExtraConDeps[]) => {
      if (selectedTipo !== "revisar") return data;
      return data.filter((row) => evaluarExtra(row).requiereRevision);
    },
    [selectedTipo],
  );

  useEffect(() => {
    setDisplayExtras(applyClientFilters(extras));
  }, [extras, applyClientFilters]);

  const fetchAllFiltered = async (): Promise<FichadaExtraConDeps[]> => {
    const allRecords: FichadaExtraConDeps[] = [];
    let page = 1;
    let totalPages = 1;
    while (page <= totalPages) {
      const result = await sdk.find({
        collection: "fichadas-extras",
        where: buildWhere(),
        sort: "-fechaHoraEntrada",
        limit: EXPORT_BATCH_SIZE,
        page,
        depth: 1,
      });
      allRecords.push(...result.docs.map(mapExtra));
      totalPages = result.totalPages || 1;
      if (result.docs.length === 0) break;
      page += 1;
    }
    return applyClientFilters(allRecords);
  };

  const loadKpis = async (depsFilter: string) => {
    const semana = getSemanaLunesRange();
    const mes = getMesActualRange();
    const desdeKpi = semana.desde < mes.desde ? semana.desde : mes.desde;
    const dep = depFilter(depsFilter);
    const kpiWhere: Where = {
      and: [
        {
          fechaHoraEntrada: { greater_than_equal: `${desdeKpi}T00:00:00` },
        },
        ...(dep ? [dep] : []),
      ],
    };

    const kpiRows: FichadaExtraConDeps[] = [];
    let page = 1;
    let totalPages = 1;
    while (page <= totalPages) {
      const result = await sdk.find({
        collection: "fichadas-extras",
        where: kpiWhere,
        sort: "-fechaHoraEntrada",
        limit: EXPORT_BATCH_SIZE,
        page,
        depth: 0,
      });
      kpiRows.push(...result.docs.map(mapExtra));
      totalPages = result.totalPages || 1;
      if (result.docs.length === 0) break;
      page += 1;
    }

    const semanaDesde = `${semana.desde}T00:00:00`;
    const mesDesde = `${mes.desde}T00:00:00`;
    const delMes = kpiRows.filter((r) => r.fecha_hora_entrada >= mesDesde);
    const deLaSemana = kpiRows.filter(
      (r) => r.fecha_hora_entrada >= semanaDesde,
    );
    setHorasMes(sumarHoras(delMes));
    setHorasSemana(sumarHoras(deLaSemana));
    setEmpleadosMes(
      new Set(delMes.filter((r) => r.fecha_hora_salida).map((r) => r.documento))
        .size,
    );

    const abiertasWhere: Where = {
      and: [{ fechaHoraSalida: { exists: false } }, ...(dep ? [dep] : [])],
    };
    const abiertasRes = await sdk.find({
      collection: "fichadas-extras",
      where: abiertasWhere,
      limit: 1,
      depth: 0,
    });
    setExtrasAbiertas(abiertasRes.totalDocs || 0);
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
      setDependencias(depsRes.docs.map(mapDependencia));

      if (selectedTipo === "revisar") {
        const revisadas = await fetchAllFiltered();
        setTotalCount(revisadas.length);
        const from = (currentPage - 1) * itemsPerPage;
        setExtras(revisadas.slice(from, from + itemsPerPage));
      } else {
        const result = await sdk.find({
          collection: "fichadas-extras",
          where: buildWhere(),
          sort: "-fechaHoraEntrada",
          limit: itemsPerPage,
          page: currentPage,
          depth: 1,
        });
        setTotalCount(result.totalDocs || 0);
        setExtras(result.docs.map(mapExtra));
      }

      await loadKpis(selectedDependencia);
    } catch (err) {
      logger.error("Error cargando extras:", err);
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
  ]);

  const extraToCsvRow = (e: FichadaExtraConDeps): string[] => {
    const evalE = evaluarExtra(e);
    const estado = evalE.abierta
      ? "En curso"
      : evalE.requiereRevision
        ? "Revisar"
        : "Completa";
    return [
      new Date(e.fecha_hora_entrada).toLocaleDateString("es-AR"),
      e.documento,
      new Date(e.fecha_hora_entrada).toLocaleString("es-AR", { hour12: false }),
      e.fecha_hora_salida
        ? new Date(e.fecha_hora_salida).toLocaleString("es-AR", {
            hour12: false,
          })
        : "",
      formatHoras(calcularHorasExtra(e)),
      e.dependenciaEntrada?.nombre || "N/A",
      e.dependenciaSalida?.nombre || "",
      e.latitud_entrada && e.longitud_entrada
        ? `${e.latitud_entrada}, ${e.longitud_entrada}`
        : "",
      e.latitud_salida && e.longitud_salida
        ? `${e.latitud_salida}, ${e.longitud_salida}`
        : "",
      estado,
    ];
  };

  const csvHeaders = [
    "Fecha",
    "DNI",
    "Entrada",
    "Salida",
    "Horas",
    "Dependencia entrada",
    "Dependencia salida",
    "Ubicación entrada",
    "Ubicación salida",
    "Estado",
  ];

  const exportPageCSV = () => {
    downloadFile(
      rowsToCSV(csvHeaders, displayExtras.map(extraToCsvRow)),
      `extras_pagina_${currentPage}_${new Date().toISOString().split("T")[0]}.csv`,
      "text/csv;charset=utf-8;",
    );
  };

  const exportAllCSV = async () => {
    setExportingAll(true);
    try {
      const all = await fetchAllFiltered();
      downloadFile(
        rowsToCSV(csvHeaders, all.map(extraToCsvRow)),
        `extras_completo_${new Date().toISOString().split("T")[0]}.csv`,
        "text/csv;charset=utf-8;",
      );
    } catch (err) {
      logger.error("Error exportando extras CSV:", err);
      setError("Error al exportar. Intente nuevamente.");
    } finally {
      setExportingAll(false);
    }
  };

  const exportResumenCSV = async () => {
    setExportingAll(true);
    try {
      const all = await fetchAllFiltered();
      const resumen = agruparHorasPorEmpleado(all);
      downloadFile(
        rowsToCSV(
          ["DNI", "Cantidad de fichadas", "Total horas decimal", "Total HH:MM"],
          resumen.map((r) => [
            r.documento,
            String(r.cantidad),
            r.totalHoras.toFixed(2),
            formatHoras(r.totalHoras),
          ]),
        ),
        `extras_resumen_${new Date().toISOString().split("T")[0]}.csv`,
        "text/csv;charset=utf-8;",
      );
    } catch (err) {
      logger.error("Error exportando resumen:", err);
      setError("Error al exportar. Intente nuevamente.");
    } finally {
      setExportingAll(false);
    }
  };

  const extrasToTxt = (rows: FichadaExtraConDeps[]) => {
    const lines: string[] = [];
    const orderedRows = [...rows].sort(
      (a, b) =>
        new Date(a.fecha_hora_entrada).getTime() -
        new Date(b.fecha_hora_entrada).getTime(),
    );
    for (const row of orderedRows) {
      if (!row.fecha_hora_salida) continue;
      lines.push(generateRelojLine(row.fecha_hora_entrada, row.documento));
      lines.push(generateRelojLine(row.fecha_hora_salida, row.documento));
    }
    return lines.join("\n");
  };

  const exportPageTXT = () => {
    downloadFile(
      extrasToTxt(displayExtras),
      `extras_pagina_${currentPage}_${new Date().toISOString().split("T")[0]}.txt`,
      "text/plain;charset=utf-8;",
    );
  };

  const exportAllTXT = async () => {
    setExportingAll(true);
    try {
      const all = await fetchAllFiltered();
      downloadFile(
        extrasToTxt(all),
        `extras_completo_${new Date().toISOString().split("T")[0]}.txt`,
        "text/plain;charset=utf-8;",
      );
    } catch (err) {
      logger.error("Error exportando extras TXT:", err);
      setError("Error al exportar. Intente nuevamente.");
    } finally {
      setExportingAll(false);
    }
  };

  const clearFilters = () => {
    setSearchDni("");
    setSelectedDependencia("");
    setSelectedTipo("");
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
      label: `TXT página (${displayExtras.length})`,
      onClick: exportPageTXT,
      disabled: displayExtras.length === 0,
      variant: "primary",
      icon: "file",
    },
    {
      id: "csv-page",
      label: `CSV página (${displayExtras.length})`,
      onClick: exportPageCSV,
      disabled: displayExtras.length === 0,
      variant: "green",
    },
  ];

  const allActions: ExportAction[] = [
    {
      id: "txt-all",
      label: `Exportar Todo TXT (${totalCount})`,
      onClick: exportAllTXT,
      disabled: exportingAll || totalCount === 0,
      loading: exportingAll,
      variant: "dark",
      icon: "file",
    },
    {
      id: "csv-all",
      label: `CSV detalle (${totalCount})`,
      onClick: exportAllCSV,
      disabled: exportingAll || totalCount === 0,
      loading: exportingAll,
      variant: "blue",
    },
    {
      id: "csv-resumen",
      label: "CSV resumen por empleado",
      onClick: exportResumenCSV,
      disabled: exportingAll,
      loading: exportingAll,
      variant: "green",
    },
  ];

  const resumen = agruparHorasPorEmpleado(displayExtras);

  return (
    <>
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-6 mb-6">
        <ExtrasStatsCards
          horasSemana={formatHoras(horasSemana)}
          horasMes={formatHoras(horasMes)}
          empleadosMes={empleadosMes}
          extrasAbiertas={extrasAbiertas}
          onClickAbiertas={() => setSelectedTipo("en_curso")}
        />
      </div>

      <FichadasFilters
        searchDni={searchDni}
        setSearchDni={setSearchDni}
        selectedDependencia={selectedDependencia}
        setSelectedDependencia={setSelectedDependencia}
        selectedTipo={selectedTipo}
        setSelectedTipo={setSelectedTipo}
        tipoOptions={TIPO_OPTIONS}
        tipoLabel="Estado"
        soloFueraDeRango={false}
        setSoloFueraDeRango={() => undefined}
        showGpsFilter={false}
        fechaDesde={fechaDesde}
        setFechaDesde={setFechaDesde}
        fechaHasta={fechaHasta}
        setFechaHasta={setFechaHasta}
        dependencias={dependencias}
        onClearFilters={clearFilters}
        onQuickFilter={setQuickFilter}
      />

      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-6 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ExportButtons
            pageActions={pageActions}
            allActions={allActions}
            exportingAll={exportingAll}
          />
          <button
            type="button"
            onClick={() => setEditTarget({ kind: "extra" })}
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

      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl overflow-hidden mb-6">
        <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            Fichadas de horas extras
          </h2>
        </div>
        <ExtrasTable
          extras={displayExtras}
          loading={loading}
          onSelectExtra={setSelectedExtra}
          onEditExtra={(e) => setEditTarget({ kind: "extra", registro: e })}
        />
        {!loading && (
          <PaginationBar
            currentPage={currentPage}
            totalCount={totalCount}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={setItemsPerPage}
          />
        )}
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            Resumen por empleado
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Totales de la página actual filtrada (solo fichadas cerradas)
          </p>
        </div>
        <ExtrasResumenTable resumen={resumen} />
      </div>

      <ExtraModal
        extra={selectedExtra}
        onClose={() => setSelectedExtra(null)}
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
