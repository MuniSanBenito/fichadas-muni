import { postgresAdapter } from "@payloadcms/db-postgres";
import path from "path";
import { buildConfig } from "payload";
import { fileURLToPath } from "url";
import { DependenciasCollection } from "./collections/dependencias";
import { FichadasCollection } from "./collections/fichadas";
import { FichadasExtrasCollection } from "./collections/fichadas-extras";
import { MediaCollection } from "./collections/media";
import { UsersCollection } from "./collections/users";
import { storagePlugin } from "./plugins/storage";

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default buildConfig({
  routes: {
    admin: "/payload",
  },
  admin: {
    user: UsersCollection.slug,
  },
  collections: [
    UsersCollection,
    MediaCollection,
    DependenciasCollection,
    FichadasCollection,
    FichadasExtrasCollection,
  ],
  secret: process.env.PAYLOAD_SECRET || "",
  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URL || "",
    },
  }),
  typescript: {
    outputFile: path.resolve(dirname, "payload-types.ts"),
  },
  graphQL: {
    disable: true,
  },
  plugins: [storagePlugin],
});
