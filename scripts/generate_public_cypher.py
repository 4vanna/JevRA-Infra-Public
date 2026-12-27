#!/usr/bin/env python3
"""JevRA Public 데모용 Neo4j 단독 Cypher 시드 생성기.

JevRA-AI의 합성 데이터(standard.yml, data/template/{preprocessed,normalized}, names_dev.yml)를 읽어
JevRA-Server 정식 Neo4j 스키마(Employee, Project, Client, Skill + PARTICIPATED_IN, HAS_SKILL,
FOR_CLIENT, WORKED_WITH)와 100% 호환되는 단독 Cypher 시드를 생성합니다.

사용 예:
    python3 scripts/generate_public_cypher.py \
        --ai-dir ../JevRA-AI \
        --count 50 \
        --out scripts/seed-public-neo4j.cypher
"""
from __future__ import annotations

import argparse
import collections
import datetime
import json
import pathlib
import re
import sys
from typing import Any

import yaml

ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
PROFICIENCY_MAP = {
    "상": 3,
    "HIGH": 3,
    "중": 2,
    "MEDIUM": 2,
    "하": 1,
    "LOW": 1,
}


def parse_iso_date(node: dict[str, Any] | None) -> datetime.date | None:
    if not isinstance(node, dict):
        return None
    val = node.get("value")
    if isinstance(val, str) and ISO_DATE_RE.match(val):
        return datetime.date.fromisoformat(val)
    return None


def fact_source(mention: dict[str, Any]) -> str:
    by = mention.get("by") or ""
    if by == "rule":
        return "SOURCE_TEXT"
    reason = mention.get("reason") or ""
    if by == "alias" and reason.startswith("별칭: hr"):
        return "HR_CONFIRMED"
    return "JEV"


def stronger_decision(decisions: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    best: dict[str, dict[str, Any]] = {}
    for d in decisions:
        sid = d["standard_id"]
        conf = d["confidence"] if d["confidence"] is not None else 0.0
        prev = best.get(sid)
        if prev is None or conf > (prev["confidence"] if prev["confidence"] is not None else 0.0):
            best[sid] = d
    return best


def first_decision(decisions: list[dict[str, Any]], field: str) -> dict[str, Any] | None:
    filtered = [d for d in decisions if d["field"] == field]
    if not filtered:
        return None
    return max(filtered, key=lambda d: d["confidence"] if d["confidence"] is not None else 0.0)


def cypher_literal(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return repr(value)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, list):
        return "[" + ", ".join(cypher_literal(v) for v in value) + "]"
    if isinstance(value, dict):
        items = [f"{k}: {cypher_literal(v)}" for k, v in value.items()]
        return "{" + ", ".join(items) + "}"
    raise TypeError(f"Unsupported Cypher literal type: {type(value)}")


def load_catalog(standard_path: pathlib.Path) -> dict[str, Any]:
    with standard_path.open("r", encoding="utf-8") as f:
        std = yaml.safe_load(f)

    clients = {
        c["id"]: {
            "clientId": c["id"],
            "name": c["client"],
            "groupName": c.get("group_name"),
        }
        for c in std.get("client", [])
    }

    proj_domains: dict[str, list[str]] = collections.defaultdict(list)
    for pd in std.get("project_domain", []):
        proj_domains[pd["project_id"]].append(pd["domain_id"])

    proj_clients: dict[str, list[str]] = collections.defaultdict(list)
    for pc in std.get("project_client", []):
        proj_clients[pc["project_id"]].append(pc["client_id"])

    projects = {}
    for p in std.get("project", []):
        pid = p["id"]
        is_internal = bool(p.get("is_internal", False))
        # CareerGraph 규칙: 사내 프로젝트에는 고객사를 연결하지 않는다.
        linked_clients = [] if is_internal else [
            clients[cid] for cid in sorted(set(proj_clients.get(pid, []))) if cid in clients
        ]
        projects[pid] = {
            "projectId": pid,
            "name": p["name"],
            "businessType": p.get("business_type"),
            "projectYear": p.get("project_year"),
            "isInternal": is_internal,
            "domainIds": sorted(set(proj_domains.get(pid, []))),
            "clients": linked_clients,
        }

    skills: dict[str, dict[str, Any]] = {}
    for s in std.get("skill", []):
        skills[s["id"]] = {
            "skillId": s["id"],
            "name": s["skill"],
            "kind": s.get("kind"),
        }
    for ms in std.get("member_skill", []):
        skills[ms["id"]] = {
            "skillId": ms["id"],
            "name": ms["skill"],
            "kind": ms.get("category"),
        }

    return {"projects": projects, "clients": clients, "skills": skills}


def assemble_employee(
    preprocessed: dict[str, Any],
    normalized: dict[str, Any],
    catalog: dict[str, Any],
    names: dict[str, str],
) -> tuple[dict[str, Any], list[dict[str, Any]], list[dict[str, Any]]]:
    file_id = preprocessed["file_id"]
    employee_id = preprocessed.get("member_id") or file_id
    display_name = names.get(employee_id, employee_id)

    decisions: list[dict[str, Any]] = []
    for m in normalized.get("mentions", []):
        if m.get("status") != "AUTO" or not m.get("standard_id"):
            continue
        decisions.append(
            {
                "row_id": m["row_id"],
                "field": m["source_field"],
                "standard_id": m["standard_id"],
                "source": fact_source(m),
                "confidence": float(m["confidence"]) if m.get("confidence") is not None else None,
            }
        )

    by_row: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for d in decisions:
        by_row[d["row_id"]].append(d)

    def ids_of(items: list[dict[str, Any]], field: str) -> list[str]:
        return sorted({d["standard_id"] for d in items if d["field"] == field})

    # 1) Job rows → skillsetLevels (CareerGraphAssembler.skillsetLevels 동일 로직)
    job_rows: dict[str, tuple[int | None, int | None]] = {}
    for table in ("profile_job", "member_job"):
        for row in preprocessed.get(table, []):
            lvl = row.get("level")
            months = row.get("career_months")
            job_rows[row["row_id"]] = (
                int(lvl) if isinstance(lvl, (int, float)) else None,
                int(months) if isinstance(months, (int, float)) and months >= 0 else None,
            )

    skillset_levels: dict[str, dict[str, Any]] = {}
    for row_id, (level, career_months) in job_rows.items():
        if level is None or not (1 <= level <= 5):
            continue
        in_row = by_row.get(row_id, [])
        ss = first_decision(in_row, "skillset")
        if ss is None:
            continue
        job = first_decision(in_row, "job")
        grade = first_decision(in_row, "job_grade")
        cand = {
            "skillsetId": ss["standard_id"],
            "jobId": job["standard_id"] if job else "",
            "level": level,
            "careerMonths": career_months if career_months is not None else -1,
            "jobGradeId": grade["standard_id"] if grade else "",
        }
        prev = skillset_levels.get(cand["skillsetId"])
        if prev is None or (cand["level"], cand["careerMonths"]) > (prev["level"], prev["careerMonths"]):
            skillset_levels[cand["skillsetId"]] = cand

    sorted_levels = [skillset_levels[k] for k in sorted(skillset_levels)]

    # 2) Current teams
    current_row_ids = {
        row["row_id"] for row in preprocessed.get("assignment", []) if row.get("is_current") is True
    }
    team_ids = sorted(
        {
            d["standard_id"]
            for d in decisions
            if d["field"] == "team" and d["row_id"] in current_row_ids
        }
    )

    career_years = (preprocessed.get("profile_career") or {}).get("total_years")
    employee_row = {
        "employeeId": employee_id,
        "name": display_name,
        "careerYears": float(career_years) if isinstance(career_years, (int, float)) else None,
        "jobIds": ids_of(decisions, "job"),
        "jobGradeIds": ids_of(decisions, "job_grade"),
        "skillsetIds": ids_of(decisions, "skillset"),
        "certificationIds": ids_of(decisions, "cert_name"),
        "teamIds": team_ids,
        "levelSkillsetIds": [x["skillsetId"] for x in sorted_levels],
        "levelJobIds": [x["jobId"] for x in sorted_levels],
        "skillsetLevels": [x["level"] for x in sorted_levels],
        "skillsetCareerMonths": [x["careerMonths"] for x in sorted_levels],
        "levelJobGradeIds": [x["jobGradeId"] for x in sorted_levels],
    }

    # 3) Participations (CareerGraphAssembler 동일 로직)
    participations: list[dict[str, Any]] = []
    seen_part_keys: set[tuple[str, str]] = set()
    for row in preprocessed.get("project", []):
        row_id = row["row_id"]
        in_row = by_row.get(row_id, [])
        proj_decisions = stronger_decision([d for d in in_row if d["field"] == "project"])
        if not proj_decisions:
            continue

        start_node = row.get("start_date") or {}
        end_node = row.get("end_date") or {}
        start_d = parse_iso_date(start_node)
        ongoing = bool(end_node.get("ongoing", False))
        end_d = None if ongoing else parse_iso_date(end_node)
        if start_d and end_d and end_d < start_d:
            start_d, end_d = None, None
        dur = start_node.get("duration_months")
        if not isinstance(dur, int):
            dur = end_node.get("duration_months")
        dur_val = int(dur) if isinstance(dur, int) else None

        role_ids = ids_of(in_row, "role")
        skill_ids = ids_of(in_row, "skills")

        for pid, pdec in sorted(proj_decisions.items()):
            if pid not in catalog["projects"]:
                raise ValueError(f"Unknown project ID {pid} in {file_id}")
            key = (pid, row_id)
            if key in seen_part_keys:
                continue
            seen_part_keys.add(key)
            participations.append(
                {
                    "employeeId": employee_id,
                    "projectId": pid,
                    "sourceRowId": row_id,
                    "roles": role_ids,
                    "skillIds": skill_ids,
                    "startDate": start_d.isoformat() if start_d else None,
                    "endDate": end_d.isoformat() if end_d else None,
                    "ongoing": ongoing,
                    "durationMonths": dur_val,
                    "source": pdec["source"],
                    "confidence": pdec["confidence"],
                }
            )

    # 4) Skills (PROJECT: S###, PROFILE: MS###)
    proficiency_by_row: dict[str, int] = {}
    for row in preprocessed.get("member_skill", []):
        raw_p = row.get("proficiency")
        if isinstance(raw_p, str):
            mapped = PROFICIENCY_MAP.get(raw_p.strip().upper())
            if mapped is not None:
                proficiency_by_row[row["row_id"]] = mapped

    skill_links: list[dict[str, Any]] = []
    seen_skills: set[str] = set()
    for field, origin in (("skills", "PROJECT"), ("member_skill", "PROFILE")):
        field_decs = [d for d in decisions if d["field"] == field]
        rows_by_sid: dict[str, set[str]] = collections.defaultdict(set)
        for d in field_decs:
            rows_by_sid[d["standard_id"]].add(d["row_id"])
        for sid, best in sorted(stronger_decision(field_decs).items()):
            if sid in seen_skills:
                continue
            if sid not in catalog["skills"]:
                raise ValueError(f"Unknown skill ID {sid} in {file_id}")
            seen_skills.add(sid)
            row_ids = sorted(rows_by_sid[sid])
            prof = None
            if origin == "PROFILE":
                profs = [proficiency_by_row[r] for r in row_ids if r in proficiency_by_row]
                prof = max(profs) if profs else None
            skill_links.append(
                {
                    "employeeId": employee_id,
                    "skillId": sid,
                    "origin": origin,
                    "sourceRowIds": row_ids,
                    "source": best["source"],
                    "confidence": best["confidence"],
                    "proficiency": prof,
                }
            )

    return employee_row, participations, skill_links


def compute_worked_with_preview(
    participations: list[dict[str, Any]], load_date: datetime.date
) -> int:
    by_proj: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for p in participations:
        if p["startDate"] and (p["endDate"] or p["ongoing"]):
            by_proj[p["projectId"]].append(p)
    pairs: set[tuple[str, str]] = set()
    for plist in by_proj.values():
        for i in range(len(plist)):
            a = plist[i]
            a_s = datetime.date.fromisoformat(a["startDate"])
            a_e = datetime.date.fromisoformat(a["endDate"]) if a["endDate"] else load_date
            for j in range(i + 1, len(plist)):
                b = plist[j]
                if a["employeeId"] == b["employeeId"]:
                    continue
                b_s = datetime.date.fromisoformat(b["startDate"])
                b_e = datetime.date.fromisoformat(b["endDate"]) if b["endDate"] else load_date
                ov = (min(a_e, b_e) - max(a_s, b_s)).days + 1
                if ov >= 30:
                    pair = tuple(sorted((a["employeeId"], b["employeeId"])))
                    pairs.add(pair)
    return len(pairs)


def batched(items: list[Any], size: int) -> list[list[Any]]:
    return [items[i : i + size] for i in range(0, len(items), size)]


def render_cypher(
    employees: list[dict[str, Any]],
    projects: list[dict[str, Any]],
    clients: list[dict[str, Any]],
    project_clients: list[dict[str, str]],
    skills: list[dict[str, Any]],
    participations: list[dict[str, Any]],
    skill_links: list[dict[str, Any]],
    load_date: str,
) -> str:
    lines: list[str] = [
        "// JevRA Public Demo Seed for Neo4j (standalone Cypher)",
        f"// Synthetic employees: {len(employees)} (V001..V{len(employees):03d}) | Load date: {load_date}",
        "// Matches JevRA-Server production schema 100% (Employee, Project, Client, Skill,",
        "// PARTICIPATED_IN, HAS_SKILL, FOR_CLIENT, WORKED_WITH). Safe to re-run (idempotent MERGE).",
        "// NOTE: All employee names and career profiles are 100% synthetic data.",
        "",
        "// 1. Constraints (identical to JevRA-Server graph-constraints.cypher)",
        "CREATE CONSTRAINT employee_id IF NOT EXISTS FOR (n:Employee) REQUIRE n.employeeId IS UNIQUE;",
        "CREATE CONSTRAINT project_id IF NOT EXISTS FOR (n:Project) REQUIRE n.projectId IS UNIQUE;",
        "CREATE CONSTRAINT client_id IF NOT EXISTS FOR (n:Client) REQUIRE n.clientId IS UNIQUE;",
        "CREATE CONSTRAINT skill_id IF NOT EXISTS FOR (n:Skill) REQUIRE n.skillId IS UNIQUE;",
        "",
        "// 2. Clients",
    ]

    for batch in batched(clients, 50):
        lines.append(f"UNWIND {cypher_literal(batch)} AS row")
        lines.append("MERGE (c:Client {clientId: row.clientId})")
        lines.append("SET c.name = row.name,")
        lines.append("    c.groupName = row.groupName;")
        lines.append("")

    lines.append("// 3. Projects")
    for batch in batched(projects, 50):
        lines.append(f"UNWIND {cypher_literal(batch)} AS row")
        lines.append("MERGE (p:Project {projectId: row.projectId})")
        lines.append("SET p.name = row.name,")
        lines.append("    p.businessType = row.businessType,")
        lines.append("    p.projectYear = row.projectYear,")
        lines.append("    p.isInternal = row.isInternal,")
        lines.append("    p.domainIds = row.domainIds;")
        lines.append("")

    lines.append("// 4. Project -> Client (FOR_CLIENT; internal projects have no client)")
    for batch in batched(project_clients, 100):
        lines.append(f"UNWIND {cypher_literal(batch)} AS row")
        lines.append("MATCH (p:Project {projectId: row.projectId})")
        lines.append("MATCH (c:Client {clientId: row.clientId})")
        lines.append("MERGE (p)-[:FOR_CLIENT]->(c);")
        lines.append("")

    lines.append("// 5. Skills (S### project skills & MS### profile skills)")
    for batch in batched(skills, 50):
        lines.append(f"UNWIND {cypher_literal(batch)} AS row")
        lines.append("MERGE (s:Skill {skillId: row.skillId})")
        lines.append("SET s.name = row.name,")
        lines.append("    s.kind = row.kind,")
        lines.append("    s.memberSkillId = row.memberSkillId;")
        lines.append("")

    lines.append("// 6. Employees")
    for batch in batched(employees, 25):
        lines.append(f"UNWIND {cypher_literal(batch)} AS row")
        lines.append("MERGE (e:Employee {employeeId: row.employeeId})")
        lines.append("SET e.name = row.name,")
        lines.append("    e.careerYears = row.careerYears,")
        lines.append("    e.jobIds = row.jobIds,")
        lines.append("    e.jobGradeIds = row.jobGradeIds,")
        lines.append("    e.skillsetIds = row.skillsetIds,")
        lines.append("    e.certificationIds = row.certificationIds,")
        lines.append("    e.teamIds = row.teamIds,")
        lines.append("    e.levelSkillsetIds = row.levelSkillsetIds,")
        lines.append("    e.levelJobIds = row.levelJobIds,")
        lines.append("    e.skillsetLevels = row.skillsetLevels,")
        lines.append("    e.skillsetCareerMonths = row.skillsetCareerMonths,")
        lines.append("    e.levelJobGradeIds = row.levelJobGradeIds;")
        lines.append("")

    lines.append("// 7. Participations (Employee -[:PARTICIPATED_IN]-> Project)")
    for batch in batched(participations, 50):
        lines.append(f"UNWIND {cypher_literal(batch)} AS row")
        lines.append("MATCH (e:Employee {employeeId: row.employeeId})")
        lines.append("MATCH (p:Project {projectId: row.projectId})")
        lines.append("MERGE (e)-[r:PARTICIPATED_IN {sourceRowId: row.sourceRowId}]->(p)")
        lines.append("SET r.roles = row.roles,")
        lines.append("    r.skillIds = row.skillIds,")
        lines.append("    r.startDate = row.startDate,")
        lines.append("    r.endDate = row.endDate,")
        lines.append("    r.ongoing = row.ongoing,")
        lines.append("    r.durationMonths = row.durationMonths,")
        lines.append("    r.source = row.source,")
        lines.append("    r.confidence = row.confidence;")
        lines.append("")

    lines.append("// 8. Skill links (Employee -[:HAS_SKILL]-> Skill)")
    for batch in batched(skill_links, 50):
        lines.append(f"UNWIND {cypher_literal(batch)} AS row")
        lines.append("MATCH (e:Employee {employeeId: row.employeeId})")
        lines.append("MATCH (s:Skill {skillId: row.skillId})")
        lines.append("MERGE (e)-[r:HAS_SKILL]->(s)")
        lines.append("SET r.origin = row.origin,")
        lines.append("    r.sourceRowIds = row.sourceRowIds,")
        lines.append("    r.source = row.source,")
        lines.append("    r.confidence = row.confidence,")
        lines.append("    r.proficiency = row.proficiency;")
        lines.append("")

    lines.extend(
        [
            "// 9. Rebuild WORKED_WITH collaboration edges (identical to graph-rebuild-worked-with.cypher)",
            "MATCH ()-[r:WORKED_WITH]-()",
            "DELETE r;",
            "",
            "MATCH (a:Employee)-[first:PARTICIPATED_IN]->(project:Project)<-[second:PARTICIPATED_IN]-(b:Employee)",
            "WHERE a.employeeId < b.employeeId",
            "  AND first.startDate IS NOT NULL AND (first.endDate IS NOT NULL OR first.ongoing)",
            "  AND second.startDate IS NOT NULL AND (second.endDate IS NOT NULL OR second.ongoing)",
            "WITH a, b, project,",
            f"     date(first.startDate) AS firstStart, date(coalesce(first.endDate, '{load_date}')) AS firstEnd,",
            f"     date(second.startDate) AS secondStart, date(coalesce(second.endDate, '{load_date}')) AS secondEnd",
            "WITH a, b, project,",
            "     CASE WHEN firstStart > secondStart THEN firstStart ELSE secondStart END AS overlapStart,",
            "     CASE WHEN firstEnd < secondEnd THEN firstEnd ELSE secondEnd END AS overlapEnd",
            "WITH a, b, project, overlapStart, overlapEnd,",
            "     duration.inDays(overlapStart, overlapEnd).days + 1 AS overlapDays",
            "WHERE overlapDays >= 30",
            "WITH a, b, collect(DISTINCT project.projectId) AS projectIds,",
            "     min(overlapStart) AS startDate, max(overlapEnd) AS endDate, max(overlapDays) AS maxOverlapDays",
            "MERGE (a)-[workedWith:WORKED_WITH]->(b)",
            "SET workedWith.projectIds = projectIds,",
            "    workedWith.startDate = toString(startDate),",
            "    workedWith.endDate = toString(endDate),",
            "    workedWith.maxOverlapDays = maxOverlapDays;",
            "",
            "// 10. Summary verification",
            "MATCH (n) RETURN labels(n) AS labels, count(*) AS nodes ORDER BY nodes DESC;",
            "MATCH ()-[r]->() RETURN type(r) AS relationship, count(*) AS relationships ORDER BY relationships DESC;",
            "",
        ]
    )
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate standalone public Neo4j Cypher seed for JevRA")
    parser.add_argument("--ai-dir", default="../JevRA-AI", help="Path to JevRA-AI repository")
    parser.add_argument("--count", type=int, default=50, help="Number of synthetic employees (V001..V<count>)")
    parser.add_argument("--load-date", default="2026-12-11", help="Reference date for ongoing projects (YYYY-MM-DD)")
    parser.add_argument("--out", default="scripts/seed-public-neo4j.cypher", help="Output Cypher file path")
    args = parser.parse_args()

    ai_dir = pathlib.Path(args.ai_dir).resolve()
    catalog = load_catalog(ai_dir / "config" / "standard.yml")
    with (ai_dir / "data" / "questions" / "names_dev.yml").open("r", encoding="utf-8") as f:
        names = yaml.safe_load(f) or {}

    employees: list[dict[str, Any]] = []
    all_participations: list[dict[str, Any]] = []
    all_skill_links: list[dict[str, Any]] = []
    used_projects: dict[str, dict[str, Any]] = {}
    used_clients: dict[str, dict[str, Any]] = {}
    project_clients_pairs: set[tuple[str, str]] = set()
    used_skills: dict[str, dict[str, Any]] = {}

    for idx in range(1, args.count + 1):
        vid = f"V{idx:03d}"
        pre_path = ai_dir / "data" / "template" / "preprocessed" / f"{vid}.json"
        norm_path = ai_dir / "data" / "template" / "normalized" / f"{vid}.json"
        with pre_path.open("r", encoding="utf-8") as f:
            pre = json.load(f)
        with norm_path.open("r", encoding="utf-8") as f:
            norm = json.load(f)

        emp, parts, slinks = assemble_employee(pre, norm, catalog, names)
        employees.append(emp)
        all_participations.extend(parts)
        all_skill_links.extend(slinks)

        for p in parts:
            pid = p["projectId"]
            proj = catalog["projects"][pid]
            used_projects[pid] = {
                "projectId": proj["projectId"],
                "name": proj["name"],
                "businessType": proj["businessType"],
                "projectYear": proj["projectYear"],
                "isInternal": proj["isInternal"],
                "domainIds": proj["domainIds"],
            }
            for c in proj["clients"]:
                used_clients[c["clientId"]] = c
                project_clients_pairs.add((pid, c["clientId"]))

        for s in slinks:
            sid = s["skillId"]
            base = catalog["skills"][sid]
            used_skills[sid] = {
                "skillId": base["skillId"],
                "name": base["name"],
                "kind": base["kind"],
                "memberSkillId": sid if s["origin"] == "PROFILE" else None,
            }

    # Built-in validations
    ss_counts = collections.Counter(ss for e in employees for ss in e["levelSkillsetIds"])
    k_anon_skillsets = sum(1 for c in ss_counts.values() if c >= 5)
    worked_with_cnt = compute_worked_with_preview(
        all_participations, datetime.date.fromisoformat(args.load_date)
    )
    assert len(employees) == args.count, "Employee count mismatch"
    assert k_anon_skillsets > 0, "Expected at least one skillset with >= 5 holders (k-anonymity)"
    assert worked_with_cnt > 0, "Expected non-zero WORKED_WITH collaboration pairs"
    for p in all_participations:
        if p["startDate"] is not None:
            assert ISO_DATE_RE.match(p["startDate"]), f"Invalid startDate: {p}"
        if p["endDate"] is not None:
            assert ISO_DATE_RE.match(p["endDate"]), f"Invalid endDate: {p}"
            assert not p["ongoing"], f"Ongoing participation must not have endDate: {p}"
            assert p["startDate"] is None or p["endDate"] >= p["startDate"], f"Inverted dates: {p}"

    cypher = render_cypher(
        employees=employees,
        projects=[used_projects[k] for k in sorted(used_projects)],
        clients=[used_clients[k] for k in sorted(used_clients)],
        project_clients=[
            {"projectId": pid, "clientId": cid} for pid, cid in sorted(project_clients_pairs)
        ],
        skills=[used_skills[k] for k in sorted(used_skills)],
        participations=all_participations,
        skill_links=all_skill_links,
        load_date=args.load_date,
    )

    out_path = pathlib.Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(cypher, encoding="utf-8")

    print(
        f"Generated {out_path} ({out_path.stat().st_size:,} bytes): "
        f"Employee={len(employees)}, Project={len(used_projects)}, Client={len(used_clients)}, "
        f"Skill={len(used_skills)}, PARTICIPATED_IN={len(all_participations)}, "
        f"HAS_SKILL={len(all_skill_links)}, FOR_CLIENT={len(project_clients_pairs)}, "
        f"expected WORKED_WITH={worked_with_cnt}, skillsets(>=5 holders)={k_anon_skillsets}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
