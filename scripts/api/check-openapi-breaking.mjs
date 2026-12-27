#!/usr/bin/env node
// Detects breaking OpenAPI 3.1 contract changes between a base spec and head spec.
// Zero external dependencies; reuses the repository YAML parser.
//
//   node scripts/api/check-openapi-breaking.mjs --base origin/main
//   node scripts/api/check-openapi-breaking.mjs --base-file a.yaml --head-file b.yaml
//
// Exit code 0 when no breaking changes are found (or --allow-breaking /
// ALLOW_BREAKING_API_CHANGE=1 is set). Exit code 1 otherwise.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parse } from "./lib/yaml.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const HTTP_METHODS = ["get", "head", "post", "put", "patch", "delete", "options"];

function stripComments(yamlText) {
  return yamlText
    .split("\n")
    .filter((line) => !line.startsWith("#"))
    .join("\n");
}

function loadSpecText(yamlText) {
  return parse(stripComments(yamlText));
}

function resolveRef(spec, node, seen = new Set()) {
  if (!node || typeof node !== "object" || typeof node.$ref !== "string") return node;
  const ref = node.$ref;
  if (!ref.startsWith("#/") || seen.has(ref)) return node;
  seen.add(ref);
  const parts = ref.slice(2).split("/").map((p) => p.replaceAll("~1", "/").replaceAll("~0", "~"));
  let target = spec;
  for (const part of parts) {
    if (!target || typeof target !== "object" || !(part in target)) return node;
    target = target[part];
  }
  const resolved = resolveRef(spec, target, seen);
  const { $ref: _, ...siblings } = node;
  return Object.keys(siblings).length > 0 && resolved && typeof resolved === "object"
    ? { ...resolved, ...siblings }
    : resolved;
}

function collectParams(spec, pathItem, operation) {
  const map = new Map();
  for (const raw of [...(pathItem?.parameters ?? []), ...(operation?.parameters ?? [])]) {
    const param = resolveRef(spec, raw);
    if (param && param.in && param.name) {
      map.set(`${param.in}:${param.name}`, param);
    }
  }
  return map;
}

function normalizeTypes(schema) {
  if (!schema || typeof schema !== "object") return null;
  if (Array.isArray(schema.type)) return new Set(schema.type);
  if (typeof schema.type === "string") return new Set([schema.type]);
  if (schema.properties && typeof schema.properties === "object") return new Set(["object"]);
  if (schema.items) return new Set(["array"]);
  return null;
}

function isTypeCompatibleForResponse(baseType, headTypes) {
  if (headTypes.has(baseType)) return true;
  if (baseType === "integer" && headTypes.has("number")) return true;
  return false;
}

function hasConcreteProperties(schema) {
  return Boolean(schema && typeof schema === "object" && schema.properties && typeof schema.properties === "object" && Object.keys(schema.properties).length > 0);
}

function checkRequestSchema(baseSpec, headSpec, baseRaw, headRaw, prefix, findings) {
  const baseSchema = resolveRef(baseSpec, baseRaw);
  const headSchema = resolveRef(headSpec, headRaw);
  if (!baseSchema || !headSchema) return;

  if (Array.isArray(baseSchema.enum) && Array.isArray(headSchema.enum)) {
    const headEnum = new Set(headSchema.enum.map((v) => JSON.stringify(v)));
    for (const val of baseSchema.enum) {
      if (!headEnum.has(JSON.stringify(val))) {
        findings.push(`${prefix}: request enum value removed (${JSON.stringify(val)})`);
      }
    }
  }

  const baseProps = hasConcreteProperties(baseSchema) ? baseSchema.properties : null;
  const headProps = headSchema.properties && typeof headSchema.properties === "object" ? headSchema.properties : null;
  const baseReq = new Set(Array.isArray(baseSchema.required) ? baseSchema.required : []);
  const headReq = new Set(Array.isArray(headSchema.required) ? headSchema.required : []);

  if (baseProps) {
    for (const propName of Object.keys(baseProps)) {
      if (!headProps || !(propName in headProps)) {
        if (headSchema.additionalProperties !== true || hasConcreteProperties(headSchema)) {
          findings.push(`${prefix}: request property removed (${propName})`);
        }
      } else {
        checkRequestSchema(baseSpec, headSpec, baseProps[propName], headProps[propName], `${prefix}.${propName}`, findings);
      }
    }
    for (const reqName of headReq) {
      if (!baseReq.has(reqName)) {
        findings.push(`${prefix}: request property became required (${reqName})`);
      }
    }
  }

  if (baseSchema.items && headSchema.items) {
    checkRequestSchema(baseSpec, headSpec, baseSchema.items, headSchema.items, `${prefix}[]`, findings);
  }
}

function checkResponseSchema(baseSpec, headSpec, baseRaw, headRaw, prefix, findings) {
  const baseSchema = resolveRef(baseSpec, baseRaw);
  const headSchema = resolveRef(headSpec, headRaw);
  if (!baseSchema || !headSchema) return;

  const baseTypes = normalizeTypes(baseSchema);
  const headTypes = normalizeTypes(headSchema);
  if (baseTypes && headTypes) {
    for (const t of baseTypes) {
      if (!isTypeCompatibleForResponse(t, headTypes)) {
        findings.push(`${prefix}: response type changed incompatibly (${[...baseTypes].join("|")} -> ${[...headTypes].join("|")})`);
        return;
      }
    }
  }

  if (hasConcreteProperties(baseSchema)) {
    const headProps = headSchema.properties && typeof headSchema.properties === "object" ? headSchema.properties : null;
    for (const [propName, propSchema] of Object.entries(baseSchema.properties)) {
      if (!headProps || !(propName in headProps)) {
        findings.push(`${prefix}: response property removed (${propName})`);
      } else {
        checkResponseSchema(baseSpec, headSpec, propSchema, headProps[propName], `${prefix}.${propName}`, findings);
      }
    }
  }

  if (baseSchema.items && headSchema.items) {
    checkResponseSchema(baseSpec, headSpec, baseSchema.items, headSchema.items, `${prefix}[]`, findings);
  }
}

function isPublicSecurity(security) {
  return Array.isArray(security) && security.length === 0;
}

export function detectBreakingChanges(baseSpec, headSpec) {
  const findings = [];
  const basePaths = baseSpec?.paths ?? {};
  const headPaths = headSpec?.paths ?? {};

  for (const [path, basePathItem] of Object.entries(basePaths)) {
    const headPathItem = headPaths[path];
    if (!headPathItem) {
      findings.push(`path removed: ${path}`);
      continue;
    }

    for (const method of HTTP_METHODS) {
      const baseOp = basePathItem[method];
      if (!baseOp) continue;
      const opLabel = `${method.toUpperCase()} ${path}`;
      const headOp = headPathItem[method];
      if (!headOp) {
        findings.push(`${opLabel}: operation removed`);
        continue;
      }

      if (baseOp.operationId && headOp.operationId && baseOp.operationId !== headOp.operationId) {
        findings.push(`${opLabel}: operationId changed (${baseOp.operationId} -> ${headOp.operationId})`);
      }

      const baseSec = baseOp.security ?? baseSpec.security;
      const headSec = headOp.security ?? headSpec.security;
      if (isPublicSecurity(baseSec) && Array.isArray(headSec) && headSec.length > 0) {
        findings.push(`${opLabel}: security tightened from public to authenticated`);
      }

      const baseParams = collectParams(baseSpec, basePathItem, baseOp);
      const headParams = collectParams(headSpec, headPathItem, headOp);
      for (const [key, baseParam] of baseParams) {
        const headParam = headParams.get(key);
        if (!headParam) {
          findings.push(`${opLabel}: parameter removed (${baseParam.in} ${baseParam.name})`);
        } else if (!baseParam.required && headParam.required === true) {
          findings.push(`${opLabel}: parameter became required (${baseParam.in} ${baseParam.name})`);
        }
      }
      for (const [key, headParam] of headParams) {
        if (!baseParams.has(key) && headParam.required === true) {
          findings.push(`${opLabel}: required parameter added (${headParam.in} ${headParam.name})`);
        }
      }

      const baseBody = resolveRef(baseSpec, baseOp.requestBody);
      const headBody = resolveRef(headSpec, headOp.requestBody);
      if ((!baseBody || !baseBody.required) && headBody?.required === true) {
        findings.push(`${opLabel}: requestBody became required`);
      }
      const baseReqJson = baseBody?.content?.["application/json"]?.schema;
      const headReqJson = headBody?.content?.["application/json"]?.schema;
      if (baseReqJson && headReqJson) {
        checkRequestSchema(baseSpec, headSpec, baseReqJson, headReqJson, `${opLabel} requestBody`, findings);
      }

      const baseResponses = baseOp.responses ?? {};
      const headResponses = headOp.responses ?? {};
      for (const [status, baseRespRaw] of Object.entries(baseResponses)) {
        if (!/^2\d\d$/.test(status)) continue;
        const headRespRaw = headResponses[status];
        if (!headRespRaw) {
          findings.push(`${opLabel}: ${status} response removed`);
          continue;
        }
        const baseResp = resolveRef(baseSpec, baseRespRaw);
        const headResp = resolveRef(headSpec, headRespRaw);
        const baseResJson = baseResp?.content?.["application/json"]?.schema;
        const headResJson = headResp?.content?.["application/json"]?.schema;
        if (baseResJson && headResJson) {
          checkResponseSchema(baseSpec, headSpec, baseResJson, headResJson, `${opLabel} ${status}`, findings);
        }
      }
    }
  }

  return findings;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    strict: true,
    options: {
      base: { type: "string", default: "origin/main" },
      "base-file": { type: "string" },
      "head-file": { type: "string" },
      "allow-breaking": { type: "boolean", default: false },
    },
  });

  const allowBreaking = values["allow-breaking"] || process.env.ALLOW_BREAKING_API_CHANGE === "1";
  const baseText = values["base-file"]
    ? readFileSync(resolve(values["base-file"]), "utf8")
    : execFileSync("git", ["show", `${values.base}:docs/api/openapi.yaml`], {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
      });
  const headText = readFileSync(resolve(root, values["head-file"] ?? "docs/api/openapi.yaml"), "utf8");

  const findings = detectBreakingChanges(loadSpecText(baseText), loadSpecText(headText));
  if (findings.length === 0) {
    console.log("OpenAPI breaking-change check passed (0 breaking changes).");
    process.exit(0);
  }

  const label = allowBreaking ? "WARNING (breaking-api-approved)" : "FAILED";
  console.error(`OpenAPI breaking-change check ${label} (${findings.length} finding${findings.length === 1 ? "" : "s"}):`);
  for (const finding of findings) console.error(`  - ${finding}`);
  process.exit(allowBreaking ? 0 : 1);
}
