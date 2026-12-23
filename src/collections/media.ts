import { enforcePublicWriteRateLimit } from "../lib/payload/rateLimit";
import type { CollectionConfig } from "payload";

export const MediaCollection: CollectionConfig = {
  slug: "media",
  access: {
    read: () => true,
    create: () => true,
    update: ({ req: { user } }) => Boolean(user),
    delete: ({ req: { user } }) => Boolean(user),
  },
  labels: {
    singular: "Media",
    plural: "Media",
  },
  dbName: "media",
  hooks: {
    beforeChange: [
      ({ req, data, operation }) => {
        if (operation === "create") {
          enforcePublicWriteRateLimit(req);
        }
        return data;
      },
    ],
  },
  upload: {
    crop: false,
    mimeTypes: ["image/*"],
    disableLocalStorage: true,
  },

  fields: [],
};
