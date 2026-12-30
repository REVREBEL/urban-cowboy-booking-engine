import { loader } from "fumadocs-core/source";
import { defineDocs } from "fumadocs-mdx/macro";

const docs = defineDocs({
  dir: "src/content/docs",
  docs: { async: false },
});

export const source = loader(docs.toFumadocsSource(), {
  baseUrl: "/",
});
