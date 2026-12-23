import { enforcePublicWriteRateLimit } from "../lib/payload/rateLimit";
import type { CollectionConfig } from "payload";

export const FichadasExtrasCollection: CollectionConfig = {
  slug: "fichadas-extras",
  access: {
    read: () => true,
    create: () => true,
    update: () => true,
    delete: ({ req: { user } }) => Boolean(user),
  },
  admin: {
    useAsTitle: "documento",
  },
  hooks: {
    beforeChange: [
      ({ req, data, operation, originalDoc }) => {
        if (operation === "create" || operation === "update") {
          enforcePublicWriteRateLimit(
            req,
            data?.documento ?? originalDoc?.documento,
          );
        }
        return data;
      },
    ],
  },
  timestamps: true,
  fields: [
    { name: "documento", type: "text", required: true, index: true },
    {
      name: "dependenciaEntrada",
      type: "relationship",
      relationTo: "dependencias",
      required: true,
      index: true,
    },
    { name: "fotoEntrada", type: "upload", relationTo: "media" },
    { name: "latitudEntrada", type: "number" },
    { name: "longitudEntrada", type: "number" },
    {
      name: "fechaHoraEntrada",
      type: "date",
      required: true,
      index: true,
      admin: {
        date: { pickerAppearance: "dayAndTime" },
      },
    },
    {
      name: "dependenciaSalida",
      type: "relationship",
      relationTo: "dependencias",
      index: true,
    },
    { name: "fotoSalida", type: "upload", relationTo: "media" },
    { name: "latitudSalida", type: "number" },
    { name: "longitudSalida", type: "number" },
    {
      name: "fechaHoraSalida",
      type: "date",
      admin: {
        date: { pickerAppearance: "dayAndTime" },
      },
    },
    {
      name: "origen",
      type: "text",
      required: true,
      defaultValue: "App",
    },
    { name: "editadoPor", type: "text" },
    {
      name: "editadoAt",
      type: "date",
      admin: {
        date: { pickerAppearance: "dayAndTime" },
      },
    },
    { name: "motivoEdicion", type: "textarea" },
  ],
};
