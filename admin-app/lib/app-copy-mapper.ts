/**
 * COW-218 Wordsmith adapter for the Admin Portal. The shared panel consumes
 * the same implementation, so this re-export keeps the Admin Portal import
 * path stable without duplicating grouping/ordering rules.
 */
export {
  mapAppCopyCatalog,
  type AppCopyCatalog,
} from "../../src/dashboard/app-copy-mapper.ts";
