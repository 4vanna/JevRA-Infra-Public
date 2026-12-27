"""Unit tests and edge-case checks for generate_public_cypher.py and seed-public-neo4j.cypher."""
from __future__ import annotations

import datetime
import pathlib
import re
import sys
import tempfile
import unittest

import yaml

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPTS_DIR = REPO_ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import generate_public_cypher as gen  # noqa: E402


class GeneratePublicCypherTests(unittest.TestCase):
    def test_cypher_literal_escaping_and_types(self) -> None:
        self.assertEqual(gen.cypher_literal(None), "null")
        self.assertEqual(gen.cypher_literal(True), "true")
        self.assertEqual(gen.cypher_literal(False), "false")
        self.assertEqual(gen.cypher_literal(42), "42")
        self.assertEqual(gen.cypher_literal('A "quoted" \\ path'), '"A \\"quoted\\" \\\\ path"')
        self.assertEqual(gen.cypher_literal([1, "x", None]), '[1, "x", null]')
        self.assertEqual(gen.cypher_literal({"k": "v", "ok": True}), '{k: "v", ok: true}')

    def test_fact_source_mapping(self) -> None:
        self.assertEqual(gen.fact_source({"by": "rule"}), "SOURCE_TEXT")
        self.assertEqual(
            gen.fact_source({"by": "alias", "reason": "별칭: hr 확정"}), "HR_CONFIRMED"
        )
        self.assertEqual(
            gen.fact_source({"by": "alias", "reason": "별칭: model"}), "JEV"
        )
        self.assertEqual(gen.fact_source({"by": "jev"}), "JEV")

    def test_load_catalog_excludes_client_for_internal_projects(self) -> None:
        sample_standard = {
            "client": [{"id": "C01", "client": "테스트고객", "group_name": "테스트그룹"}],
            "project": [
                {"id": "P01", "name": "외부 프로젝트", "is_internal": False},
                {"id": "P02", "name": "사내 프로젝트", "is_internal": True},
            ],
            "project_client": [
                {"project_id": "P01", "client_id": "C01"},
                {"project_id": "P02", "client_id": "C01"},
            ],
            "project_domain": [{"project_id": "P01", "domain_id": "D01"}],
            "skill": [{"id": "S001", "skill": "Java", "kind": "Language"}],
            "member_skill": [{"id": "MS001", "skill": "Docker", "category": "Infra"}],
        }
        with tempfile.TemporaryDirectory() as tmp:
            p = pathlib.Path(tmp) / "standard.yml"
            p.write_text(yaml.safe_dump(sample_standard, allow_unicode=True), encoding="utf-8")
            catalog = gen.load_catalog(p)

        self.assertEqual(len(catalog["projects"]["P01"]["clients"]), 1)
        self.assertEqual(catalog["projects"]["P02"]["clients"], [])
        self.assertEqual(catalog["skills"]["S001"]["name"], "Java")
        self.assertEqual(catalog["skills"]["MS001"]["name"], "Docker")

    def test_worked_with_overlap_30_day_boundary(self) -> None:
        load_date = datetime.date(2026, 12, 11)
        # 29 days overlap: 2026-01-01 .. 2026-01-29 -> excluded
        parts_29 = [
            {
                "employeeId": "V001",
                "projectId": "P01",
                "startDate": "2026-01-01",
                "endDate": "2026-01-29",
                "ongoing": False,
            },
            {
                "employeeId": "V002",
                "projectId": "P01",
                "startDate": "2026-01-01",
                "endDate": "2026-02-28",
                "ongoing": False,
            },
        ]
        self.assertEqual(gen.compute_worked_with_preview(parts_29, load_date), 0)

        # 30 days overlap: 2026-01-01 .. 2026-01-30 -> included
        parts_30 = [
            {**parts_29[0], "endDate": "2026-01-30"},
            parts_29[1],
        ]
        self.assertEqual(gen.compute_worked_with_preview(parts_30, load_date), 1)

        # Ongoing uses load_date: 2026-11-12 .. 2026-12-11 is exactly 30 days -> included
        parts_ongoing = [
            {
                "employeeId": "V001",
                "projectId": "P02",
                "startDate": "2026-11-12",
                "endDate": None,
                "ongoing": True,
            },
            {
                "employeeId": "V002",
                "projectId": "P02",
                "startDate": "2026-10-01",
                "endDate": None,
                "ongoing": True,
            },
            # Same employee twice in same project must not count as self-collaboration
            {
                "employeeId": "V001",
                "projectId": "P02",
                "startDate": "2026-10-01",
                "endDate": None,
                "ongoing": True,
            },
        ]
        self.assertEqual(gen.compute_worked_with_preview(parts_ongoing, load_date), 1)

    def test_assemble_employee_date_edge_cases(self) -> None:
        catalog = {
            "projects": {
                "P01": {"projectId": "P01", "name": "Proj1", "clients": []},
                "P02": {"projectId": "P02", "name": "Proj2", "clients": []},
            },
            "clients": {},
            "skills": {"S001": {"skillId": "S001", "name": "Java", "kind": "Lang"}},
        }
        preprocessed = {
            "file_id": "V001",
            "member_id": "V001",
            "profile_career": {"total_years": 5.5},
            "profile_job": [],
            "member_job": [],
            "assignment": [],
            "member_skill": [],
            "project": [
                {
                    "row_id": "r1",
                    "start_date": {"value": "2025-05-01"},
                    "end_date": {"value": "2025-04-01", "ongoing": False},  # inverted
                },
                {
                    "row_id": "r2",
                    "start_date": {"value": "2026-01-01"},
                    "end_date": {"value": "2026-12-31", "ongoing": True},  # ongoing clears endDate
                },
            ],
        }
        normalized = {
            "mentions": [
                {"row_id": "r1", "source_field": "project", "status": "AUTO", "standard_id": "P01", "confidence": 0.9, "by": "jev"},
                {"row_id": "r2", "source_field": "project", "status": "AUTO", "standard_id": "P02", "confidence": 0.95, "by": "rule"},
                {"row_id": "r2", "source_field": "skills", "status": "AUTO", "standard_id": "S001", "confidence": 1.0, "by": "rule"},
            ]
        }
        emp, parts, slinks = gen.assemble_employee(preprocessed, normalized, catalog, {"V001": "가상사원"})
        self.assertEqual(emp["name"], "가상사원")
        by_row = {p["sourceRowId"]: p for p in parts}
        # Inverted dates cleared
        self.assertIsNone(by_row["r1"]["startDate"])
        self.assertIsNone(by_row["r1"]["endDate"])
        # Ongoing mutually exclusive with endDate
        self.assertTrue(by_row["r2"]["ongoing"])
        self.assertIsNone(by_row["r2"]["endDate"])
        self.assertEqual(len(slinks), 1)

    def test_generated_seed_file_integrity(self) -> None:
        seed_path = SCRIPTS_DIR / "seed-public-neo4j.cypher"
        self.assertTrue(seed_path.exists(), "scripts/seed-public-neo4j.cypher must exist")
        content = seed_path.read_text(encoding="utf-8")

        for constraint in ("employee_id", "project_id", "client_id", "skill_id"):
            self.assertIn(f"CREATE CONSTRAINT {constraint} IF NOT EXISTS", content)

        self.assertIn("MERGE (a)-[workedWith:WORKED_WITH]->(b)", content)
        self.assertEqual(len(re.findall(r'"V\d{3}"', content)) >= 50, True)
        # Ensure no accidental AWS/secret/internal campus identifiers leaked
        for forbidden in ("AKIA", "sk-proj-", "xoxb-", "skala26a", "211.188."):
            self.assertNotIn(forbidden, content)


if __name__ == "__main__":
    unittest.main()
