#!/usr/bin/env python3
"""
generate_skill_catalog_and_routers.py

Recursively scan a skills tree, generate a machine-readable skills catalogue,
a CSV catalogue, and (optionally) router SKILL.md files for every router node.

Designed to work in two common layouts:

1. Canonical repository
   repo/
     library/
       development/frontend/react-best-practices/SKILL.md
     audit/runtime-manifest.json

2. Curated project runtime
   project/
     .agents/skills/
       development/frontend/react-best-practices/SKILL.md

By default the script writes:
  <root>/skills-catalog.json
  <root>/skills-catalog.csv

Router generation is enabled by default because this tool is intended to rebuild
the catalogue and router hierarchy together. Use --no-write-routers to generate
only the catalogue files, or --dry-run to preview router writes.

The script auto-detects whether it is being run from:
  - the repository root (where ./library exists), or
  - directly inside the skills root (where ./SKILL.md and category folders exist).

The JSON contains:
  - a flat `skills` list
  - a flat `routers` list
  - a nested `tree` where router nodes contain `children`

Skill records use the shape:
  {
    "name": "react-best-practices",
    "description": "...",
    "runtime_name": "react-best-practices",
    "canonical_path": "library/development/frontend/react-best-practices",
    "category": "development",
    "subcategory": "frontend",
    "depth": 3,
    "type": "skill"
  }
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple


ROUTER_TYPES = {"master-router", "category-router", "subcategory-router", "router"}
IGNORED_DIR_NAMES = {".git", "__pycache__", "node_modules", ".venv", "venv"}
FRONTMATTER_BOUNDARY = re.compile(r"^---\s*$")
HEADING_PATTERN = re.compile(r"^#\s+(.+?)\s*$", re.MULTILINE)


@dataclass
class SkillRecord:
    name: str
    description: str
    runtime_name: str
    canonical_path: str
    category: str
    subcategory: str
    depth: int
    type: str = "skill"
    relative_path: str = ""
    title: str = ""

    def public_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "runtime_name": self.runtime_name,
            "canonical_path": self.canonical_path,
            "category": self.category,
            "subcategory": self.subcategory,
            "depth": self.depth,
            "type": self.type,
        }


@dataclass
class RouterNode:
    name: str
    path: str
    type: str
    depth: int
    directory: Path
    children: List[Any] = field(default_factory=list)

    @property
    def skill_count(self) -> int:
        total = 0
        for child in self.children:
            if isinstance(child, SkillRecord):
                total += 1
            elif isinstance(child, RouterNode):
                total += child.skill_count
        return total

    def public_dict(self) -> Dict[str, Any]:
        children: List[Dict[str, Any]] = []
        for child in self.children:
            if isinstance(child, SkillRecord):
                children.append(child.public_dict())
            else:
                children.append(child.public_dict())
        return {
            "name": self.name,
            "path": self.path,
            "type": self.type,
            "children": children,
        }

    def flat_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "path": self.path,
            "type": self.type,
            "depth": self.depth,
            "skill_count": self.skill_count,
        }


def title_case_slug(slug: str) -> str:
    words = re.split(r"[-_]+", slug.strip())
    return " ".join(word.capitalize() for word in words if word)


def normalize_rel(path: Path) -> str:
    value = path.as_posix().strip("/")
    return value if value != "." else ""


def strip_yaml_scalar(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
        value = value[1:-1]
    return value.strip()


def parse_frontmatter(content: str) -> Dict[str, str]:
    """Dependency-free parser for the frontmatter fields used by Agent Skills.

    Handles ordinary `key: value` lines and folded/literal block scalars (`>` / `|`).
    It is intentionally not a general YAML parser.
    """
    lines = content.splitlines()
    if not lines or not FRONTMATTER_BOUNDARY.match(lines[0]):
        return {}

    end_index: Optional[int] = None
    for i in range(1, len(lines)):
        if FRONTMATTER_BOUNDARY.match(lines[i]):
            end_index = i
            break
    if end_index is None:
        return {}

    data: Dict[str, str] = {}
    i = 1
    while i < end_index:
        raw = lines[i]
        stripped = raw.strip()
        if not stripped or stripped.startswith("#") or ":" not in raw:
            i += 1
            continue

        key, value = raw.split(":", 1)
        key = key.strip()
        value = value.strip()

        if value in {">", ">-", ">+", "|", "|-", "|+"}:
            block: List[str] = []
            i += 1
            while i < end_index:
                next_raw = lines[i]
                if next_raw and not next_raw[0].isspace():
                    break
                block.append(next_raw.strip())
                i += 1
            if value.startswith(">"):
                data[key] = " ".join(part for part in block if part).strip()
            else:
                data[key] = "\n".join(block).strip()
            continue

        data[key] = strip_yaml_scalar(value)
        i += 1

    return data


def body_without_frontmatter(content: str) -> str:
    lines = content.splitlines()
    if not lines or not FRONTMATTER_BOUNDARY.match(lines[0]):
        return content
    for i in range(1, len(lines)):
        if FRONTMATTER_BOUNDARY.match(lines[i]):
            return "\n".join(lines[i + 1 :])
    return content


def clean_description(text: str) -> str:
    text = re.sub(r"\s+", " ", text or "").strip()
    return text


def first_body_paragraph(body: str) -> str:
    for paragraph in re.split(r"\n\s*\n", body):
        p = paragraph.strip()
        if not p:
            continue
        if p.startswith("#") or p.startswith("-") or p.startswith("|"):
            continue
        return clean_description(p)
    return "No description provided."


def read_skill_metadata(skill_file: Path) -> Tuple[Dict[str, str], str, str]:
    content = skill_file.read_text(encoding="utf-8", errors="replace")
    fm = parse_frontmatter(content)
    body = body_without_frontmatter(content)
    heading = HEADING_PATTERN.search(body)
    title = heading.group(1).strip() if heading else title_case_slug(skill_file.parent.name)
    return fm, body, title


def load_manifest_runtime_names(repo_root: Path) -> Dict[str, str]:
    """Map canonical path -> runtime_name when audit/runtime-manifest.json exists."""
    manifest_path = repo_root / "audit" / "runtime-manifest.json"
    if not manifest_path.is_file():
        return {}
    try:
        payload = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"Warning: Could not parse {manifest_path}: {exc}", file=sys.stderr)
        return {}

    result: Dict[str, str] = {}
    skills = payload.get("skills", {})
    if isinstance(skills, dict):
        for entry in skills.values():
            if not isinstance(entry, dict):
                continue
            canonical_path = str(entry.get("canonical_path", "")).strip("/")
            runtime_name = str(entry.get("runtime_name", "")).strip()
            if canonical_path and runtime_name:
                result[canonical_path] = runtime_name
    return result


def infer_router_type(depth: int) -> str:
    if depth == 0:
        return "master-router"
    if depth == 1:
        return "category-router"
    return "subcategory-router"


def is_existing_router(skill_file: Path) -> bool:
    try:
        fm, _, _ = read_skill_metadata(skill_file)
    except Exception:
        return False
    return fm.get("type", "").strip() in ROUTER_TYPES


def discover_tree(
    directory: Path,
    skills_root: Path,
    canonical_prefix: str,
    manifest_runtime_names: Dict[str, str],
) -> Optional[Any]:
    """Recursively discover router nodes and leaf skill packages.

    Rules:
    - A SKILL.md whose frontmatter `type` is a router remains a router.
    - A SKILL.md whose frontmatter is not a router is a leaf skill. Recursion stops there.
    - A directory without SKILL.md becomes a router if it contains descendant skills.
    """
    rel_dir = directory.relative_to(skills_root)
    rel_str = normalize_rel(rel_dir)
    depth = len(rel_dir.parts) if rel_str else 0

    skill_file = directory / "SKILL.md"
    if not skill_file.is_file():
        lower = directory / "skill.md"
        if lower.is_file():
            skill_file = lower

    if skill_file.is_file() and not is_existing_router(skill_file):
        fm, body, title = read_skill_metadata(skill_file)
        name = (fm.get("name") or directory.name).strip()
        description = clean_description(fm.get("description", "")) or first_body_paragraph(body)
        canonical_path = "/".join(part for part in [canonical_prefix.strip("/"), rel_str] if part)
        parts = rel_dir.parts
        category = parts[0] if len(parts) >= 1 else ""
        subcategory = parts[1] if len(parts) >= 2 else ""
        runtime_name = manifest_runtime_names.get(canonical_path, name)
        return SkillRecord(
            name=name,
            description=description,
            runtime_name=runtime_name,
            canonical_path=canonical_path,
            category=category,
            subcategory=subcategory,
            depth=depth,
            relative_path=rel_str,
            title=title,
        )

    children: List[Any] = []
    try:
        entries = sorted(directory.iterdir(), key=lambda p: p.name.lower())
    except OSError as exc:
        print(f"Warning: Could not scan {directory}: {exc}", file=sys.stderr)
        return None

    for child in entries:
        if not child.is_dir():
            continue
        if child.name.startswith((".", "_")) or child.name in IGNORED_DIR_NAMES:
            continue
        discovered = discover_tree(
            child,
            skills_root=skills_root,
            canonical_prefix=canonical_prefix,
            manifest_runtime_names=manifest_runtime_names,
        )
        if discovered is not None:
            children.append(discovered)

    if not children:
        return None

    existing_type = ""
    existing_name = ""
    if skill_file.is_file():
        try:
            fm, _, _ = read_skill_metadata(skill_file)
            existing_type = fm.get("type", "").strip()
            existing_name = fm.get("name", "").strip()
        except Exception:
            existing_type = ""
            existing_name = ""

    return RouterNode(
        name=existing_name or (directory.name if depth else skills_root.name),
        path=rel_str,
        type=existing_type if existing_type in ROUTER_TYPES else infer_router_type(depth),
        depth=depth,
        directory=directory,
        children=children,
    )


def flatten_skills(node: Any) -> List[SkillRecord]:
    if isinstance(node, SkillRecord):
        return [node]
    result: List[SkillRecord] = []
    for child in node.children:
        result.extend(flatten_skills(child))
    return result


def flatten_routers(node: Any) -> List[RouterNode]:
    if isinstance(node, SkillRecord):
        return []
    result = [node]
    for child in node.children:
        result.extend(flatten_routers(child))
    return result


def assign_collision_safe_runtime_names(skills: Sequence[SkillRecord], manifest_names: Dict[str, str]) -> None:
    """Fill deterministic collision-safe runtime names when no manifest value exists."""
    by_name: Dict[str, List[SkillRecord]] = {}
    for skill in skills:
        by_name.setdefault(skill.name, []).append(skill)

    used: Dict[str, SkillRecord] = {}
    for skill in sorted(skills, key=lambda s: s.canonical_path):
        if skill.canonical_path in manifest_names:
            candidate = manifest_names[skill.canonical_path]
        elif len(by_name[skill.name]) == 1:
            candidate = skill.name
        else:
            prefixes = [
                f"{skill.category}-{skill.name}" if skill.category else skill.name,
                f"{skill.category}-{skill.subcategory}-{skill.name}" if skill.category and skill.subcategory else skill.name,
                skill.relative_path.replace("/", "-"),
            ]
            candidate = next((p for p in prefixes if p and p not in used), prefixes[-1])

        base = candidate or skill.name
        candidate = base
        suffix = 2
        while candidate in used and used[candidate] is not skill:
            candidate = f"{base}-{suffix}"
            suffix += 1
        skill.runtime_name = candidate
        used[candidate] = skill


def relative_link(from_router: RouterNode, child: Any) -> str:
    target_rel = child.relative_path if isinstance(child, SkillRecord) else child.path
    target_file = (Path(target_rel) / "SKILL.md") if target_rel else Path("SKILL.md")
    base = Path(from_router.path) if from_router.path else Path(".")
    rel = os.path.relpath(str(target_file), start=str(base)).replace(os.sep, "/")
    return rel


def markdown_escape(text: str) -> str:
    return clean_description(text).replace("|", "\\|")


def child_description(child: Any) -> str:
    if isinstance(child, SkillRecord):
        return child.description
    noun = "skill" if child.skill_count == 1 else "skills"
    return f"Routes to {child.skill_count} included {noun} under `{child.path or child.name}`."


def child_outcome(child: Any) -> str:
    if isinstance(child, SkillRecord):
        title = child.title or title_case_slug(child.name)
        text = f"{title}: {child.description}"
    else:
        noun = "skill" if child.skill_count == 1 else "skills"
        text = f"{title_case_slug(child.name)}: route requests to {child.skill_count} included {noun}."
    return text if len(text) <= 140 else text[:137].rstrip() + "..."


def build_router_markdown(node: RouterNode) -> str:
    title = "Agent Skills Library: Master Root Router" if node.depth == 0 else f"{title_case_slug(node.name)} Router"
    display_path = node.path or "."
    direct_count = len(node.children)
    total_count = node.skill_count

    lines = [
        "---",
        f"name: {node.name}",
        f"description: {title_case_slug(node.type)} for {display_path}, routing {total_count} included skills across {direct_count} direct children.",
        f"type: {node.type}",
        "version: 1.0.0",
        "---",
        "",
        f"# {title}",
        "",
        "## Overview",
        "",
        f"This router indexes **{total_count} included skills** beneath `{display_path}` across **{direct_count} direct children**.",
        "",
        "## When to Use",
        "",
        "Use this router to progressively disclose the most relevant skill or child router for the current task.",
        "",
        "## Scope Boundaries & Handoffs",
        "",
    ]

    if node.depth == 0:
        lines.append("- Route downward only to the child routers or skills listed below.")
    else:
        parent_link = "../SKILL.md"
        lines.append(f"- Return to [Parent Router]({parent_link}) when the task falls outside this branch.")
        lines.append("- Route downward only to the child routers or skills listed below.")

    lines.extend([
        "",
        "## Routing Index",
        "",
        "| Skill / Router | Description | Primary Outcome |",
        "|---|---|---|",
    ])

    for child in sorted(node.children, key=lambda c: (0 if isinstance(c, RouterNode) else 1, c.name.lower())):
        label = child.name
        link = relative_link(node, child)
        desc = markdown_escape(child_description(child))
        outcome = markdown_escape(child_outcome(child))
        lines.append(f"| [`{label}`]({link}) | {desc} | {outcome} |")

    lines.extend([
        "",
        "---",
        "*Generated from the physical skill tree. Re-run the generator after changing the curated skill set.*",
        "",
    ])
    return "\n".join(lines)


def write_router_files(root: RouterNode, dry_run: bool) -> List[Path]:
    written: List[Path] = []
    for router in sorted(flatten_routers(root), key=lambda r: r.depth, reverse=True):
        output = router.directory / "SKILL.md"
        content = build_router_markdown(router)
        if dry_run:
            print(f"[DRY RUN] router -> {output}")
        else:
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_text(content, encoding="utf-8")
            print(f"router -> {output}")
        written.append(output)
    return written


def write_json_catalog(
    path: Path,
    root: RouterNode,
    skills: Sequence[SkillRecord],
    routers: Sequence[RouterNode],
    source_root_label: str,
) -> None:
    payload = {
        "version": "1.0.0",
        "generated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "source_root": source_root_label,
        "total_skills": len(skills),
        "total_routers": len(routers),
        "skills": [s.public_dict() for s in sorted(skills, key=lambda s: s.canonical_path)],
        "routers": [r.flat_dict() for r in sorted(routers, key=lambda r: (r.depth, r.path))],
        "tree": root.public_dict(),
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def write_csv_catalog(path: Path, skills: Sequence[SkillRecord]) -> None:
    fieldnames = [
        "name",
        "description",
        "runtime_name",
        "canonical_path",
        "category",
        "subcategory",
        "depth",
        "type",
    ]
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        for skill in sorted(skills, key=lambda s: s.canonical_path):
            writer.writerow(skill.public_dict())


def validate_generated_tree(root: RouterNode, skills_root: Path) -> List[str]:
    errors: List[str] = []
    skills = flatten_skills(root)
    seen_paths: set[str] = set()
    seen_runtime: set[str] = set()

    for skill in skills:
        if skill.canonical_path in seen_paths:
            errors.append(f"Duplicate canonical_path: {skill.canonical_path}")
        seen_paths.add(skill.canonical_path)

        if skill.runtime_name in seen_runtime:
            errors.append(f"Duplicate runtime_name: {skill.runtime_name}")
        seen_runtime.add(skill.runtime_name)

        local_path = skills_root / skill.relative_path / "SKILL.md"
        if not local_path.exists():
            alt = skills_root / skill.relative_path / "skill.md"
            if not alt.exists():
                errors.append(f"Missing skill file: {skill.relative_path}/SKILL.md")

    for router in flatten_routers(root):
        for child in router.children:
            link = relative_link(router, child)
            resolved = (router.directory / link).resolve()
            if isinstance(child, RouterNode):
                # In --dry-run mode the child router SKILL.md may not exist yet,
                # but the child directory is already part of the discovered tree.
                if not child.directory.exists():
                    errors.append(f"Missing generated router directory: {child.path or '.'}")
            elif not resolved.exists():
                errors.append(f"Broken generated router link: {router.path or '.'} -> {link}")

    return errors


def resolve_path(base: Path, value: str) -> Path:
    p = Path(value).expanduser()
    return p.resolve() if p.is_absolute() else (base / p).resolve()


def looks_like_skills_root(path: Path) -> bool:
    """Return True when path appears to be the root of a skills hierarchy."""
    if not path.is_dir():
        return False
    if (path / "SKILL.md").is_file() or (path / "skill.md").is_file():
        return True
    # Fallback for generated/partial trees that do not yet have a root router.
    try:
        for child in path.iterdir():
            if not child.is_dir() or child.name.startswith((".", "_")):
                continue
            if (child / "SKILL.md").is_file() or (child / "skill.md").is_file():
                return True
    except OSError:
        return False
    return False


def auto_detect_skills_root(root: Path, skills_dir_value: str) -> Path:
    """Resolve the skills tree for repo-root and direct-skills-root layouts."""
    if skills_dir_value != "auto":
        return resolve_path(root, skills_dir_value)

    repo_library = root / "library"
    if repo_library.is_dir() and looks_like_skills_root(repo_library):
        return repo_library.resolve()

    if looks_like_skills_root(root):
        return root.resolve()

    # Keep the error deterministic and useful if neither layout matches.
    return repo_library.resolve()


def detect_repo_root(output_root: Path, skills_root: Path) -> Path:
    """Find repository root so audit/runtime-manifest.json can be reused."""
    candidates = [output_root, skills_root.parent]
    for candidate in candidates:
        if (candidate / "audit" / "runtime-manifest.json").is_file():
            return candidate.resolve()
    return output_root.resolve()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Recursively generate skills-catalog.json, skills-catalog.csv, and router SKILL.md files."
    )
    parser.add_argument(
        "--root",
        default=".",
        help="Repository/project root. Catalog files are written here by default. (default: current directory)",
    )
    parser.add_argument(
        "--skills-dir",
        default="auto",
        help=(
            "Skills tree relative to --root, an absolute path, or 'auto'. "
            "Auto detects ./library when run from the repo root or uses --root itself "
            "when run directly inside the skills root. (default: auto)"
        ),
    )
    parser.add_argument(
        "--canonical-prefix",
        default="library",
        help="Prefix used when writing canonical_path values. (default: library)",
    )
    parser.add_argument(
        "--json",
        default="skills-catalog.json",
        help="JSON catalog path relative to --root, or absolute. (default: skills-catalog.json)",
    )
    parser.add_argument(
        "--csv",
        default="skills-catalog.csv",
        help="CSV catalog path relative to --root, or absolute. (default: skills-catalog.csv)",
    )
    router_group = parser.add_mutually_exclusive_group()
    router_group.add_argument(
        "--write-routers",
        dest="write_routers",
        action="store_true",
        help="Write/rewrite router SKILL.md files recursively (default).",
    )
    router_group.add_argument(
        "--no-write-routers",
        dest="write_routers",
        action="store_false",
        help="Generate catalogues only; do not modify router SKILL.md files.",
    )
    parser.set_defaults(write_routers=True)
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview router writes without modifying router files. Catalog files are still generated.",
    )
    parser.add_argument(
        "--validate",
        action="store_true",
        help="Validate unique paths/runtime names and generated router links after generation.",
    )
    args = parser.parse_args()

    root = Path(args.root).expanduser().resolve()
    skills_root = auto_detect_skills_root(root, args.skills_dir)
    json_path = resolve_path(root, args.json)
    csv_path = resolve_path(root, args.csv)

    if not skills_root.is_dir():
        print(f"Error: skills directory does not exist: {skills_root}", file=sys.stderr)
        print(
            "Hint: run from the repository root or directly from the skills root, "
            "or pass --skills-dir explicitly.",
            file=sys.stderr,
        )
        return 2

    repo_root = detect_repo_root(root, skills_root)
    manifest_runtime_names = load_manifest_runtime_names(repo_root)
    discovered = discover_tree(
        skills_root,
        skills_root=skills_root,
        canonical_prefix=args.canonical_prefix,
        manifest_runtime_names=manifest_runtime_names,
    )
    if discovered is None:
        print(f"Error: no skills found beneath {skills_root}", file=sys.stderr)
        return 3
    if isinstance(discovered, SkillRecord):
        print("Error: skills root resolved to a single leaf skill; expected a skills tree.", file=sys.stderr)
        return 4

    skills = flatten_skills(discovered)
    routers = flatten_routers(discovered)
    assign_collision_safe_runtime_names(skills, manifest_runtime_names)

    if skills_root == root and args.canonical_prefix.strip("/"):
        source_root_label = args.canonical_prefix.strip("/")
    else:
        try:
            source_root_label = skills_root.relative_to(root).as_posix()
        except ValueError:
            source_root_label = os.path.relpath(skills_root, root).replace(os.sep, "/")

    write_json_catalog(json_path, discovered, skills, routers, source_root_label)
    write_csv_catalog(csv_path, skills)
    print(f"json    -> {json_path} ({len(skills)} skills, {len(routers)} routers)")
    print(f"csv     -> {csv_path} ({len(skills)} skills)")

    if args.write_routers:
        write_router_files(discovered, dry_run=args.dry_run)
    else:
        print("routers -> not written (--no-write-routers)")

    if args.validate:
        errors = validate_generated_tree(discovered, skills_root)
        if errors:
            print("\nValidation FAILED:", file=sys.stderr)
            for error in errors:
                print(f"  - {error}", file=sys.stderr)
            return 1
        print("validation -> PASSED")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
