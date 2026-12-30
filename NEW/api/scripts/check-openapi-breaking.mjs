#!/usr/bin/env node
// Detects breaking OpenAPI 3.1 contract changes between a base spec and head spec.
// Zero external dependencies; reuses the repository YAML parser.
//
//   node NEW/api/scripts/check-openapi-breaking.mjs --base origin/main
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

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = resolve(root, "../..");
const contractPath = "NEW/api/contracts/openapi.yaml";
function readBaseContract(ref) {
  const options = { cwd: repositoryRoot, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 };
  // The first reconstruction PR introduces the contract at its new location.
  // Compare it against the pre-reconstruction contract only for that first move.
  let file = contractPath;
  try { execFileSync("git", ["cat-file", "-e", `${ref}:${file}`], options); }
  catch { file = "OLD/docs/api/openapi.yaml"; }
  return execFileSync("git", ["show", `${ref}:${file}`], options);
}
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

function inferConstType(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  if (typeof value === "object") return "object";
  return typeof value;
}

function normalizeTypes(schema) {
  if (!schema || typeof schema !== "object") return null;
  let set = null;
  if (Array.isArray(schema.type)) set = new Set(schema.type);
  else if (typeof schema.type === "string") set = new Set([schema.type]);
  else if ("const" in schema) set = new Set([inferConstType(schema.const)]);
  else if (schema.properties && typeof schema.properties === "object") set = new Set(["object"]);
  else if (schema.items) set = new Set(["array"]);
  if (set && schema.nullable === true) set.add("null");
  return set;
}

function getEnumValues(schema) {
  if (!schema || typeof schema !== "object") return null;
  if (Array.isArray(schema.enum)) return schema.enum;
  if ("const" in schema) return [schema.const];
  return null;
}

function effectiveUpperBound(schema) {
  if (!schema || typeof schema !== "object") return null;
  const candidates = [];
  if (typeof schema.exclusiveMaximum === "number") {
    candidates.push({ value: schema.exclusiveMaximum, exclusive: true });
  }
  if (typeof schema.maximum === "number") {
    candidates.push({ value: schema.maximum, exclusive: schema.exclusiveMaximum === true });
  }
  if (candidates.length === 0) return null;
  return candidates.reduce((best, cur) => {
    if (cur.value < best.value) return cur;
    if (cur.value === best.value && cur.exclusive && !best.exclusive) return cur;
    return best;
  });
}

function effectiveLowerBound(schema) {
  if (!schema || typeof schema !== "object") return null;
  const candidates = [];
  if (typeof schema.exclusiveMinimum === "number") {
    candidates.push({ value: schema.exclusiveMinimum, exclusive: true });
  }
  if (typeof schema.minimum === "number") {
    candidates.push({ value: schema.minimum, exclusive: schema.exclusiveMinimum === true });
  }
  if (candidates.length === 0) return null;
  return candidates.reduce((best, cur) => {
    if (cur.value > best.value) return cur;
    if (cur.value === best.value && cur.exclusive && !best.exclusive) return cur;
    return best;
  });
}

function typeAllowed(type, allowedSet) {
  if (allowedSet.has(type)) return true;
  if (type === "integer" && allowedSet.has("number")) return true;
  return false;
}

function hasConcreteProperties(schema) {
  return Boolean(schema && typeof schema === "object" && schema.properties && typeof schema.properties === "object" && Object.keys(schema.properties).length > 0);
}

// Contravariant check for inputs (requestBody, parameters): accepted(base) ⊆ accepted(head).
function checkRequestSchema(baseSpec, headSpec, baseRaw, headRaw, prefix, findings) {
  const baseSchema = resolveRef(baseSpec, baseRaw);
  const headSchema = resolveRef(headSpec, headRaw);
  if (!baseSchema || !headSchema) return;

  const baseTypes = normalizeTypes(baseSchema);
  const headTypes = normalizeTypes(headSchema);
  if (baseTypes && headTypes) {
    for (const t of baseTypes) {
      if (!typeAllowed(t, headTypes)) {
        findings.push(`${prefix}: request type changed incompatibly (${[...baseTypes].join("|")} -> ${[...headTypes].join("|")})`);
        return;
      }
    }
  } else if (!baseTypes && headTypes) {
    findings.push(`${prefix}: request type restricted to ${[...headTypes].join("|")}`);
    return;
  }

  const baseEnum = getEnumValues(baseSchema);
  const headEnum = getEnumValues(headSchema);
  if (headEnum) {
    if (!baseEnum) {
      findings.push(`${prefix}: request enum constraint added`);
    } else {
      const headSet = new Set(headEnum.map((v) => JSON.stringify(v)));
      for (const val of baseEnum) {
        if (!headSet.has(JSON.stringify(val))) {
          findings.push(`${prefix}: request enum value removed (${JSON.stringify(val)})`);
        }
      }
    }
  }

  const baseUpper = effectiveUpperBound(baseSchema);
  const headUpper = effectiveUpperBound(headSchema);
  if (headUpper && (!baseUpper || headUpper.value < baseUpper.value || (headUpper.value === baseUpper.value && headUpper.exclusive && !baseUpper.exclusive))) {
    findings.push(`${prefix}: request maximum tightened (${baseUpper ? `${baseUpper.exclusive ? "<" : "<="}${baseUpper.value}` : "unbounded"} -> ${headUpper.exclusive ? "<" : "<="}${headUpper.value})`);
  }

  const baseLower = effectiveLowerBound(baseSchema);
  const headLower = effectiveLowerBound(headSchema);
  if (headLower && (!baseLower || headLower.value > baseLower.value || (headLower.value === baseLower.value && headLower.exclusive && !baseLower.exclusive))) {
    findings.push(`${prefix}: request minimum tightened (${baseLower ? `${baseLower.exclusive ? ">" : ">="}${baseLower.value}` : "unbounded"} -> ${headLower.exclusive ? ">" : ">="}${headLower.value})`);
  }

  for (const key of ["maxLength", "maxItems", "maxProperties"]) {
    if (typeof headSchema[key] === "number" && (typeof baseSchema[key] !== "number" || headSchema[key] < baseSchema[key])) {
      findings.push(`${prefix}: request ${key} tightened (${baseSchema[key] ?? "unbounded"} -> ${headSchema[key]})`);
    }
  }

  for (const key of ["minLength", "minItems", "minProperties"]) {
    if (typeof headSchema[key] === "number") {
      if (typeof baseSchema[key] !== "number") {
        if (headSchema[key] > 0) {
          findings.push(`${prefix}: request ${key} tightened (0 -> ${headSchema[key]})`);
        }
      } else if (headSchema[key] > baseSchema[key]) {
        findings.push(`${prefix}: request ${key} tightened (${baseSchema[key]} -> ${headSchema[key]})`);
      }
    }
  }

  if (headSchema.pattern && headSchema.pattern !== baseSchema.pattern) {
    findings.push(`${prefix}: request pattern changed/added`);
  }

  if (headSchema.format && headSchema.format !== baseSchema.format) {
    findings.push(`${prefix}: request format changed/added`);
  }

  if (!baseSchema.uniqueItems && headSchema.uniqueItems === true) {
    findings.push(`${prefix}: request uniqueItems added`);
  }

  if (typeof headSchema.multipleOf === "number" && headSchema.multipleOf > 0) {
    if (typeof baseSchema.multipleOf !== "number" || baseSchema.multipleOf <= 0) {
      findings.push(`${prefix}: request multipleOf tightened (none -> ${headSchema.multipleOf})`);
    } else {
      const ratio = baseSchema.multipleOf / headSchema.multipleOf;
      if (Math.abs(ratio - Math.round(ratio)) > 1e-12) {
        findings.push(`${prefix}: request multipleOf tightened (${baseSchema.multipleOf} -> ${headSchema.multipleOf})`);
      }
    }
  }

  if (baseSchema.additionalProperties !== false && headSchema.additionalProperties === false) {
    findings.push(`${prefix}: request additionalProperties disallowed`);
  }

  const baseReq = new Set(Array.isArray(baseSchema.required) ? baseSchema.required : []);
  const headReq = new Set(Array.isArray(headSchema.required) ? headSchema.required : []);
  for (const reqName of headReq) {
    if (!baseReq.has(reqName)) {
      findings.push(`${prefix}: request property became required (${reqName})`);
    }
  }

  const headProps = headSchema.properties && typeof headSchema.properties === "object" ? headSchema.properties : null;
  if (hasConcreteProperties(baseSchema)) {
    for (const [propName, baseProp] of Object.entries(baseSchema.properties)) {
      if (!headProps || !(propName in headProps)) {
        if (headSchema.additionalProperties === false || (hasConcreteProperties(headSchema) && headSchema.additionalProperties !== true)) {
          findings.push(`${prefix}: request property removed (${propName})`);
        }
      } else {
        checkRequestSchema(baseSpec, headSpec, baseProp, headProps[propName], `${prefix}.${propName}`, findings);
      }
    }
  }

  if (baseSchema.items && headSchema.items) {
    checkRequestSchema(baseSpec, headSpec, baseSchema.items, headSchema.items, `${prefix}[]`, findings);
  }
}

// Covariant check for outputs (2xx responses): outputs(head) ⊆ outputs(base).
function checkResponseSchema(baseSpec, headSpec, baseRaw, headRaw, prefix, findings) {
  const baseSchema = resolveRef(baseSpec, baseRaw);
  const headSchema = resolveRef(headSpec, headRaw);
  if (!baseSchema || !headSchema) return;

  const baseTypes = normalizeTypes(baseSchema);
  const headTypes = normalizeTypes(headSchema);
  if (baseTypes && headTypes) {
    for (const t of headTypes) {
      if (!typeAllowed(t, baseTypes)) {
        findings.push(`${prefix}: response type widened incompatibly (${[...baseTypes].join("|")} -> ${[...headTypes].join("|")})`);
        return;
      }
    }
  } else if (baseTypes && !headTypes) {
    findings.push(`${prefix}: response type constraint removed (${[...baseTypes].join("|")} -> any)`);
    return;
  }

  const baseEnum = getEnumValues(baseSchema);
  const headEnum = getEnumValues(headSchema);
  if (baseEnum) {
    if (!headEnum) {
      findings.push(`${prefix}: response enum constraint removed`);
    } else {
      const baseSet = new Set(baseEnum.map((v) => JSON.stringify(v)));
      for (const val of headEnum) {
        if (!baseSet.has(JSON.stringify(val))) {
          findings.push(`${prefix}: response enum value added (${JSON.stringify(val)})`);
        }
      }
    }
  }

  const baseReq = new Set(Array.isArray(baseSchema.required) ? baseSchema.required : []);
  const headReq = new Set(Array.isArray(headSchema.required) ? headSchema.required : []);
  for (const reqName of baseReq) {
    if (!headReq.has(reqName)) {
      findings.push(`${prefix}: response property became optional (${reqName})`);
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
        } else {
          if (!baseParam.required && headParam.required === true) {
            findings.push(`${opLabel}: parameter became required (${baseParam.in} ${baseParam.name})`);
          }
          if (baseParam.schema || headParam.schema) {
            checkRequestSchema(
              baseSpec,
              headSpec,
              baseParam.schema ?? {},
              headParam.schema ?? {},
              `${opLabel} param(${baseParam.in} ${baseParam.name})`,
              findings,
            );
          }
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
    : readBaseContract(values.base);
  const headText = readFileSync(resolve(root, values["head-file"] ?? "contracts/openapi.yaml"), "utf8");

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
