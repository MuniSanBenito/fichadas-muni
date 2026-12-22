import type { CollectionConfig } from "payload";

export const MediaCollection: CollectionConfig = {
  slug: "media",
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
