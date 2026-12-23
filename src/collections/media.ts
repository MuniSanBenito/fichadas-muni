import type { CollectionConfig } from "payload";

export const MediaCollection: CollectionConfig = {
  slug: "media",
  access: {
    read: () => true,
    create: () => true,
  },
  labels: {
    singular: "Media",
    plural: "Media",
  },
  dbName: "media",
  upload: {
    crop: false,
    mimeTypes: ["image/*"],
    disableLocalStorage: true,
  },

  fields: [],
};
