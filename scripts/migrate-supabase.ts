import { existsSync } from "node:fs";
import { applySchema, withMaintenance, maintenanceFailure } from "./postgres-maintenance.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
await withMaintenance(applySchema)
  .then(() => console.log("FinCheck private PostgreSQL schema is ready."))
  .catch(maintenanceFailure);
