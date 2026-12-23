import { enforcePublicWriteRateLimit } from "../lib/payload/rateLimit";
import type { CollectionConfig } from "payload";

export const FichadasCollection: CollectionConfig = {
  slug: "fichadas",
  access: {
    read: () => true,
    create: () => true,
    update: ({ req: { user } }) => Boolean(user),
    delete: ({ req: { user } }) => Boolean(user),
  },
  admin: {
    useAsTitle: "documento",
  },
  hooks: {
    beforeChange: [
      ({ req, data, operation }) => {
        if (operation === "create") {
          enforcePublicWriteRateLimit(req, data?.documento);
        }
        return data;
      },
    ],
  },
  timestamps: true,
  fields: [
    {
      name: "dependencia",
      type: "relationship",
      relationTo: "dependencias",
      required: true,
      index: true,
    },
    { name: "documento", type: "text", required: true, index: true },
    {
      name: "tipo",
      type: "select",
      required: true,
      defaultValue: "entrada",
      options: [
        { label: "Entrada", value: "entrada" },
        { label: "Salida", value: "salida" },
      ],
    },
    { name: "foto", type: "upload", relationTo: "media" },
    { name: "latitud", type: "number" },
    { name: "longitud", type: "number" },
    {
      name: "fechaHora",
      type: "date",
      required: true,
      index: true,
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
