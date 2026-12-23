import type { CollectionConfig } from "payload";

export const DependenciasCollection: CollectionConfig = {
  slug: "dependencias",
  access: {
    read: () => true,
    create: () => true,
    update: () => true,
    delete: () => true,
  },
  admin: {
    useAsTitle: "nombre",
  },
  timestamps: true,
  fields: [
    { name: "nombre", type: "text", required: true },
    { name: "codigo", type: "text", required: true, unique: true, index: true },
    { name: "direccion", type: "text" },
    { name: "latitud", type: "number" },
    { name: "longitud", type: "number" },
    {
      name: "radioMetros",
      type: "number",
      defaultValue: 100,
    },
  ],
};
