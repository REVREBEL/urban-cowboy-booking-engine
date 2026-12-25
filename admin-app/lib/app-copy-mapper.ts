/**
 * COW-218 Admin Portal entry point for the shared Wordsmith adapter. The active
 * `/wordsmith` route renders `AdminWordsmithPanel`, which passes this mapper
 * into the shared panel so Admin Portal behavior cannot drift from the panel.
 */
export {
  mapAppCopyCatalog,
  type AppCopyCatalog,
} from "../../src/dashboard/app-copy-mapper.ts";
