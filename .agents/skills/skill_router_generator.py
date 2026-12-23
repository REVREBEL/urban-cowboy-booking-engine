# generate_skill_router.py
"""
Skill Router Generator
-----------------------
Scans subdirectories in a skill category folder, extracts skill metadata
from each child `SKILL.md`, and compiles a canonical category/subcategory
router `SKILL.md` index table.
"""

import os
import re
import sys
import argparse
from pathlib import Path
from typing import Dict, List, Optional, Tuple


FRONTMATTER_PATTERN = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.DOTALL)
KEY_VALUE_PATTERN = re.compile(r"^([a-zA-Z0-9_-]+)\s*:\s*(.*)$")
HEADING_PATTERN = re.compile(r"^#\s+(.+)$", re.MULTILINE)


def title_case_slug(slug: str) -> str:
    """Converts a hyphenated or snake_case string into Title Case."""
    words = re.split(r"[-_]+", slug.strip())
    return " ".join(word.capitalize() for word in words if word)




def parse_frontmatter_block(content: str) -> Tuple[Dict[str, str], str]:
    """
    Extracts key-value pairs from YAML-style frontmatter and returns
    the attributes along with the remaining body text.
    """
    frontmatter: Dict[str, str] = {}
    body = content

    match = FRONTMATTER_PATTERN.match(content)
    if match:
        raw_yaml = match.group(1)
        body = content[match.end():]
        current_key: Optional[str] = None

        for line in raw_yaml.splitlines():
            line_clean = line.strip()
            if not line_clean or line_clean.startswith("#"):
                continue

            kv_match = KEY_VALUE_PATTERN.match(line)
            if kv_match:
                key, val = kv_match.groups()
                current_key = key.strip()
                val = val.strip().strip("'\"")
                frontmatter[current_key] = val
            elif current_key and line.startswith("  "):
                # Continuation line for multi-line values
                frontmatter[current_key] += " " + line_clean.strip("'\"")

    return frontmatter, body




def extract_skill_data(folder_path: Path) -> Optional[Dict[str, str]]:
    """
    Inspects a subfolder for SKILL.md (or skill.md), parsing frontmatter,
    title, and description to form the index entry.
    """
    skill_file = folder_path / "SKILL.md"
    if not skill_file.is_file():
        skill_file = folder_path / "skill.md"
        if not skill_file.is_file():
            return None

    try:
        content = skill_file.read_text(encoding="utf-8")
    except Exception as err:
        print(f"Warning: Could not read {skill_file}: {err}", file=sys.stderr)
        return None

    frontmatter, body = parse_frontmatter_block(content)

    # Resolve skill name identifier
    folder_name = folder_path.name
    name = frontmatter.get("name", folder_name).strip()

    # Resolve display title
    heading_match = HEADING_PATTERN.search(body)
    display_title = heading_match.group(1).strip() if heading_match else title_case_slug(name)

    # Resolve description
    description = frontmatter.get("description", "").strip()
    if not description:
        # Fallback to the first non-heading paragraph in body
        paragraphs = [
            p.strip()
            for p in re.split(r"\n\s*\n", body)
            if p.strip() and not p.strip().startswith("#") and not p.strip().startswith("-")
        ]
        description = paragraphs[0] if paragraphs else "No description provided."

    # Clean description for table presentation
    description_clean = re.sub(r"\s+", " ", description).strip()
    description_clean = description_clean.replace("|", "\\|")

    # Generate Primary Outcome statement
    primary_outcome = f"{display_title}: {description_clean}"
    if len(primary_outcome) > 120:
        primary_outcome = primary_outcome[:117].rstrip() + "..."

    return {
        "slug": folder_name,
        "name": name,
        "title": display_title,
        "description": description_clean,
        "outcome": primary_outcome,
        "relative_link": f"{folder_name}/SKILL.md",
    }




def scan_skills_directory(parent_dir: Path) -> List[Dict[str, str]]:
    """
    Iterates over all immediate subdirectories to find skill definitions,
    returning a sorted list of parsed skill metadata.
    """
    skills: List[Dict[str, str]] = []

    for item in sorted(parent_dir.iterdir()):
        if item.is_dir() and not item.name.startswith((".", "_")):
            data = extract_skill_data(item)
            if data:
                skills.append(data)

    return skills




def build_router_markdown(
    base_dir: Path,
    skills: List[Dict[str, str]],
) -> str:
    """
    Builds the complete router SKILL.md content matching the canonical format.
    """
    category_slug = base_dir.name
    category_title = title_case_slug(category_slug)

    parent_slug = base_dir.parent.name if base_dir.parent else ""
    parent_title = title_case_slug(parent_slug) if parent_slug else ""

    if parent_title and parent_slug not in (".", "/"):
        full_title = f"{parent_title} / {category_title} Router"
        relative_path_name = f"{parent_slug}/{category_slug}"
    else:
        full_title = f"{category_title} Router"
        relative_path_name = category_slug

    skill_count = len(skills)

    # Frontmatter header
    lines = [
        "---",
        f"name: {category_slug}",
        f"description: Subcategory router for {relative_path_name}, indexing {skill_count} canonical skills with zero duplication.",
        "type: subcategory-router",
        "version: 1.0.0",
        "---",
        "",
        f"# {full_title}",
        "",
        "## Overview",
        "",
        f"This subcategory router manages **{skill_count} canonical skills** within `{relative_path_name}`.",
        "",
        "## When to Use",
        "",
        f"Use this subcategory router when working on {category_slug.replace('-', ' ')} tasks.",
        "",
        "## Scope Boundaries & Handoffs",
        "",
        f"- Return to [{parent_title or 'Parent'} Router](../SKILL.md) if another subcategory is needed.",
        "- Return to [Root Router](../../SKILL.md) for cross-domain orchestration.",
        "",
        f"## {category_title} Skills Index",
        "",
        "| Skill | Description | Primary Outcome |",
        "|---|---|---|",
    ]


    for skill in skills:
        skill_ref = f"[`{skill['name']}`]({skill['relative_link']})"
        row = f"| {skill_ref} | {skill['description']} | {skill['outcome']} |"
        lines.append(row)

    lines.extend([
        "",
        "---",
        "*Part of the Canonical Agent Skills Hierarchy.*",
        "",
    ])

    return "\n".join(lines)




def main() -> None:
    parser = argparse.ArgumentParser(
        description="Generate canonical router SKILL.md for child skill directories."
    )
    parser.add_argument(
        "--dir",
        type=str,
        default=".",
        help="Target parent skills directory (defaults to current working directory).",
    )
    parser.add_argument(
        "--output",
        type=str,
        default="SKILL.md",
        help="Output filename (defaults to SKILL.md in the target directory).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print generated content to stdout without writing to disk.",
    )

    args = parser.parse_args()
    target_path = Path(args.dir).resolve()

    if not target_path.exists() or not target_path.is_dir():
        print(f"Error: Target path '{target_path}' is not a valid directory.", file=sys.stderr)
        sys.exit(1)

    print(f"Scanning subdirectories in: {target_path}")
    skills = scan_skills_directory(target_path)

    if not skills:
        print(
            "Warning: No valid subdirectories with a SKILL.md file were found.",
            file=sys.stderr,
        )

    router_content = build_router_markdown(target_path, skills)

    if args.dry_run:
        print("\n--- DRY RUN OUTPUT ---\n")
        print(router_content)
    else:
        out_file = target_path / args.output
        out_file.write_text(router_content, encoding="utf-8")
        print(f"Successfully generated router file with {len(skills)} skills at: {out_file}")


if __name__ == "__main__":
    main()