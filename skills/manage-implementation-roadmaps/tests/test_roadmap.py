from __future__ import annotations

import argparse
import copy
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path


MODULE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "roadmap.py"
SPEC = importlib.util.spec_from_file_location("roadmap_engine", MODULE_PATH)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError("Unable to load roadmap engine.")
roadmap = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(roadmap)


class RoadmapEvidenceRenderingTest(unittest.TestCase):
    def test_local_evidence_is_named_without_masking_other_links(self):
        lines = roadmap.render_sources([
            {"title": "Report", "url": "artifacts/test-reports/test-suite-report.json", "note": "Failed"},
            {"title": "Procedure", "url": "docs/operations/qualification.md"},
            {"title": "External", "url": "https://example.com/artifacts/report.json"},
            {"title": "Out of scope", "url": "artifacts/../missing.md"},
        ], "docs/example-roadmap.md")
        self.assertEqual(lines, [
            "- Report (`artifacts/test-reports/test-suite-report.json`) - Failed",
            "- [Procedure](<operations/qualification.md>)",
            "- [External](<https://example.com/artifacts/report.json>)",
            "- [Out of scope](<../missing.md>)",
        ])


class PublicationSecurityTest(unittest.TestCase):
    def test_precreated_predictable_entry_is_never_written_or_removed(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "state.json"
            target.write_text("old", encoding="utf-8")
            predictable = target.with_name(f".{target.name}.{roadmap.os.getpid()}.tmp")
            predictable.write_text("unowned", encoding="utf-8")
            roadmap.atomic_write(target, "new\n")
            self.assertEqual(target.read_text(), "new\n")
            self.assertEqual(predictable.read_text(), "unowned")
            self.assertEqual(set(Path(directory).iterdir()), {target, predictable})

    def test_replace_and_write_failures_preserve_old_target_and_remove_only_owned_temp(self):
        for operation in ("replace", "fsync"):
            with self.subTest(operation=operation), tempfile.TemporaryDirectory() as directory:
                target = Path(directory) / "state.json"
                target.write_text("old", encoding="utf-8")
                with mock.patch.object(roadmap.os, operation, side_effect=OSError("injected")):
                    with self.assertRaises(roadmap.RoadmapError):
                        roadmap.atomic_write(target, "new")
                self.assertEqual(target.read_text(), "old")
                self.assertEqual(list(Path(directory).iterdir()), [target])

    def test_windows_sharing_error_retries_only_the_owned_replace(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "state.json"
            target.write_text("old", encoding="utf-8")
            replace = roadmap.os.replace
            attempts = []
            collision = PermissionError("synthetic Windows sharing conflict")
            collision.winerror = 5

            def replace_once_locked(source, destination):
                attempts.append((source, destination))
                if len(attempts) == 1:
                    raise collision
                replace(source, destination)

            with mock.patch.object(roadmap.os, "replace", side_effect=replace_once_locked):
                roadmap.atomic_write(target, "new")
            self.assertEqual(attempts, [attempts[0], attempts[0]])
            self.assertEqual(target.read_text(), "new")
            with mock.patch.object(roadmap.os, "replace", side_effect=collision) as denied:
                with self.assertRaises(roadmap.RoadmapError):
                    roadmap.atomic_write(target, "refused")
            self.assertEqual(denied.call_count, 4)
            self.assertEqual(target.read_text(), "new")
            self.assertEqual(list(Path(directory).iterdir()), [target])


def security_impact() -> dict:
    return {
        "disposition": "not-security-relevant",
        "summary": (
            "The test roadmap changes no trust, authority, sensitive-data, "
            "execution, dependency, or public diagnostic boundary."
        ),
        "assets": [],
        "trustBoundaries": [],
        "abuseCases": [],
        "controls": [],
        "verification": [],
        "residualRisks": [],
    }


def human_action_fields() -> dict:
    return {
        "actionOwner": "human", "responsibleRole": "Repository owner",
        "actionLocation": "The approved review channel",
        "completionCondition": "The requested evidence is provided and independently checked.",
        "authorityRef": "user-human-action-policy",
    }


def increment_definition(
    identifier: str,
    number: int,
    *,
    depends_on: list[str] | None = None,
    qualification: str = "local",
    allow_pending: bool = False,
) -> dict:
    return {
        "id": identifier,
        "number": number,
        "title": f"Increment {number}",
        "objective": f"Deliver verified outcome {number}.",
        "dependsOn": depends_on or [],
        "workPackages": [
            {
                "id": f"work-{number}",
                "title": f"Work {number}",
                "outcome": f"Outcome {number} is implemented.",
            }
        ],
        "deliverables": [f"Deliverable {number}"],
        "acceptanceCriteria": [
            {
                "id": f"criterion-{number}",
                "description": f"Criterion {number} is satisfied.",
                "qualification": qualification,
            },
            {
                "id": "security-impact-reviewed",
                "description": (
                    "The increment security impact disposition is reviewed "
                    "and evidenced."
                ),
                "qualification": "local",
            }
        ],
        "verification": [f"Run verification {number}."],
        "rollback": f"Revert increment {number}.",
        "excluded": ["Unrelated scope"],
        "allowPendingQualification": allow_pending,
    }


def implementation_plan(number: int) -> dict:
    return {
        "summary": f"Implement increment {number} as one coherent testable slice.",
        "steps": [f"Implement outcome {number}.", f"Verify outcome {number}."],
        "chunks": [
            {
                "id": f"chunk-{number}",
                "title": f"Chunk {number}",
                "outcome": f"Outcome {number} works end to end.",
                "criteriaIds": [
                    f"criterion-{number}",
                    "security-impact-reviewed",
                ],
            }
        ],
        "focusedTests": [f"Focused test {number}"],
        "completionTests": ["Increment-relevant checks after every chunk is implemented"],
        "documentation": [f"Documentation {number}"],
        "rollback": f"Remove the increment {number} slice.",
        "assumptions": ["The approved scope remains unchanged."],
    }


class RoadmapEngineTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.repo = Path(self.temporary.name).resolve()
        self.state = roadmap.initial_state(
            self.repo,
            {
                "name": "Portable Roadmap",
                "slug": "portable-roadmap",
                "objective": "Deliver a portable verified roadmap workflow.",
            },
        )

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def apply(self, event: dict) -> None:
        self.state = roadmap.apply_event(self.state, event)
        roadmap.validate_state_shape(self.repo, self.state)

    def asset_assessment_fixture(self):
        target = increment_definition(roadmap.ASSET_SCOPE_TARGET, 1)
        target["acceptanceCriteria"].append({"id": "security-review", "description": "Prior controlled review.",
                                             "qualification": "controlled-environment"})
        self.define_and_approve([target])
        self.state["slug"] = roadmap.FORM_ROADMAP
        increment = self.state["increments"][0]
        plan = implementation_plan(1)
        plan["chunks"][0]["criteriaIds"].append("security-review")
        increment.update(status="implemented-pending-qualification", completedChunks=["chunk-1"],
                         pendingCriteria=["security-review"], plan={**plan, "fingerprint": roadmap.fingerprint(plan)})
        self.state["evidence"].append({"incrementId": increment["id"], "criterionId": "security-review",
                                       "outcome": "pending", "kind": "manual"})
        self.state["blockers"].extend([{"id": roadmap.ASSET_SCOPE_ISSUE, "status": "open"},
                                       {"id": "other-pending", "status": "open", "actionOwner": "agent",
                                        "authorityRef": "synthetic-authority", "responsibleRole": "Agent",
                                        "requiredAction": "Run test.", "actionLocation": "Fixture",
                                        "completionCondition": "See report."}])
        baseline = self.state["roadmapApproval"]["fingerprint"]
        pins = {"originalCriterion": increment["acceptanceCriteria"][-1], "originalPlan": increment["plan"],
                "previousApproval": self.state["roadmapApproval"], "originalIssue": self.state["blockers"][0],
                "originalEvidence": self.state["evidence"][-1]}
        patch = mock.patch.multiple(roadmap, ASSET_SCOPE_BASELINE=baseline,
                                    ASSET_SCOPE_PINS={key: roadmap.fingerprint(value) for key, value in pins.items()})
        event = {"type": "asset-legacy-assessment-excluded", "authorityRef": roadmap.ASSET_SCOPE_AUTHORITY,
                 "approvedFingerprint": baseline}
        return event, patch

    def test_asset_exclusion_is_not_a_pass_and_requires_fresh_independent_review(self):
        event, patch = self.asset_assessment_fixture()
        original = copy.deepcopy(self.state)
        proof = {"type": "asset-security-review-recorded", "workId": "fixture-work",
                 "receiptDigest": "a" * 64, "reviewDigest": "b" * 64, "summary": "Independent technical review."}
        with patch:
            self.apply(event)
            self.assertEqual(self.state["evidence"], original["evidence"])
            self.assertEqual(roadmap.unresolved_work(self.state), [original["blockers"][1]])
            self.assertEqual(self.state["increments"][0]["pendingCriteria"], ["security-review"])
            self.assertFalse(roadmap.approval_is_current(self.state))
            self.assertIn("was not performed", roadmap.render_roadmap(self.state))
            with self.assertRaisesRegex(roadmap.RoadmapError, "current approval"):
                self.apply(proof)
            self.apply({"type": "roadmap-approved", "note": "Renew approval for the revised scope."})
            with self.assertRaisesRegex(roadmap.RoadmapError, "executed independent review"):
                self.apply({"type": "evidence-recorded", "incrementId": roadmap.ASSET_SCOPE_TARGET,
                            "criterionId": "security-review", "kind": "review", "outcome": "passed",
                            "summary": "An unverified declaration.", "artifact": "docs/tmp/review.json"})
            with self.assertRaisesRegex(roadmap.RoadmapError, "control-plane adapter"):
                roadmap.require_asset_security_review(self.repo, self.state, proof)
            with self.assertRaisesRegex(roadmap.RoadmapError, "exact receipt and review digests"):
                self.apply({**proof, "reviewDigest": "bad"})
            self.apply(proof)
            self.assertEqual(self.state["increments"][0]["status"], "implemented-pending-qualification")
            missing = copy.deepcopy(self.state)
            del missing["assetRevisedSecurityProofs"]
            with self.assertRaisesRegex(roadmap.RoadmapError, "requires its executed proof"):
                roadmap.validate_state_shape(self.repo, missing)
            self.apply({"type": "evidence-recorded", "incrementId": roadmap.ASSET_SCOPE_TARGET,
                        "criterionId": "security-review", "kind": "test", "outcome": "failed",
                        "summary": "A later change failed the security check."})
            with self.assertRaisesRegex(roadmap.RoadmapError, "already recorded"):
                self.apply(proof)
            self.apply({**proof, "receiptDigest": "c" * 64, "reviewDigest": "d" * 64})
            self.assertEqual(len(self.state["assetRevisedSecurityProofs"]), 2)
            roadmap.validate_state_shape(self.repo, self.state)
            with self.assertRaises(roadmap.RoadmapError):
                self.apply(event)
            changed = copy.deepcopy(self.state)
            changed["evidence"].pop(0)
            with self.assertRaisesRegex(roadmap.RoadmapError, "preserve the original history"):
                roadmap.validate_state_shape(self.repo, changed)

    def test_asset_exclusion_refuses_other_roadmaps_failed_evidence_and_unfinished_chunks(self):
        event, patch = self.asset_assessment_fixture()
        original = self.state
        with patch:
            for field, value in [("slug", "security-findings-refresh"), ("evidencePolicy", "control-plane-v1")]:
                with self.assertRaises(roadmap.RoadmapError):
                    roadmap.apply_event({**original, field: value}, event)
            changed = copy.deepcopy(original)
            changed["evidence"][-1]["outcome"] = "failed"
            with self.assertRaisesRegex(roadmap.RoadmapError, "exact pending assessment"):
                roadmap.apply_event(changed, event)
            changed = copy.deepcopy(original)
            changed["increments"][0]["completedChunks"].clear()
            with self.assertRaisesRegex(roadmap.RoadmapError, "completed implementation"):
                roadmap.apply_event(changed, event)

    def test_asset_review_binding_checks_lineage_and_separate_invocation(self):
        event, patch = self.asset_assessment_fixture()
        with patch:
            self.apply(event)
            self.apply({"type": "roadmap-approved", "note": "Renew approval for the revised scope."})
        source = "f" * 64
        receipt_digest = "a" * 64
        review = {"work_id": "asset-test", "receipt_digest": receipt_digest, "source_digest": source,
                  "disposition": "accepted", "reviewed_criteria": ["security-review"], "invocation_id": "other"}
        review["review_digest"] = roadmap.fingerprint(review)
        proof = {"workId": "asset-test", "receiptDigest": receipt_digest, "reviewDigest": review["review_digest"]}
        receipt = {"work_id": "asset-test", "source_digest": source, "receipt_digest": receipt_digest,
                   "recorded_at": self.state["roadmapApproval"]["approvedAt"],
                   "attempts": [{"check_id": key} for key in roadmap.ASSET_SECURITY_CHECKS]}
        candidate = {"status": "complete", "contributors": ["author"],
                     "completion": {"receipt_digest": receipt_digest, "source_digest": source,
                                    "review_digest": review["review_digest"]},
                     "spec": {"kind": "lightweight", "work_id": "asset-test", "authority_ref":
                              "asset-scope-qualification-" + roadmap.roadmap_fingerprint(self.state),
                              "acceptance": [{"id": "security-review", "description": roadmap.ASSET_SCOPE_DESCRIPTION}]}}
        matches = lambda c, r, v: roadmap.asset_review_matches(self.state, proof, c, r, v, roadmap.fingerprint)
        self.assertTrue(matches(candidate, receipt, review))
        self.assertFalse(matches({**candidate, "contributors": ["other"]}, receipt, review))
        self.assertFalse(matches({**candidate, "spec": {**candidate["spec"], "authority_ref": "other"}}, receipt, review))
        self.assertFalse(matches(candidate, {**receipt, "receipt_digest": "b" * 64}, review))
        self.assertFalse(matches(candidate, {**receipt, "attempts": receipt["attempts"][:1]}, review))
        self.assertFalse(matches(candidate, receipt, {**review, "reviewed_criteria": ["unrelated"]}))
        self.assertFalse(matches(candidate, receipt, {**review, "recorded_at": "changed-after-review"}))

    def contextual_form_fixture(self):
        increment = increment_definition(roadmap.FORM_INCREMENT, 1)
        increment["acceptanceCriteria"] = [
            {"id": key, "description": f"Superseded {key}.", "qualification": "local"}
            for key in roadmap.FORM_CRITERIA
        ] + increment["acceptanceCriteria"]
        increment["deliverables"] = ["Old entry", "Old page mapping", "Retained runtime"]
        increment["excluded"] = ["External delivery", "Imports", "Old Canvas boundary"]
        self.define_and_approve([increment])
        self.state["slug"] = roadmap.FORM_ROADMAP
        plan = implementation_plan(1)
        plan["chunks"][0]["criteriaIds"] = [c["id"] for c in increment["acceptanceCriteria"]]
        plan["chunks"].append({"id": "another-chunk", "title": "Author", "outcome": "Old entry",
                               "criteriaIds": list(roadmap.FORM_CRITERIA)})
        plan["focusedTests"].append("Check the original editor switch.")
        self.state["increments"][0].update(status="verifying", completedChunks=["chunk-1", "another-chunk"],
                                            plan={**plan, "fingerprint": roadmap.fingerprint(plan)})
        self.state["currentIncrementId"] = roadmap.FORM_INCREMENT
        self.state["status"] = "executing"
        self.state["feedback"].append({"id": roadmap.FORM_SCOPE_AUTHORITY, "targetIncrementId": roadmap.FORM_INCREMENT,
                                      "category": "clarification", "disposition": "accepted"})
        for key in roadmap.FORM_CRITERIA:
            for outcome in ("passed", "failed"):
                self.state["evidence"].append({"incrementId": roadmap.FORM_INCREMENT, "criterionId": key,
                                               "kind": "review", "outcome": outcome})
        self.state["blockers"].append({"id": "separate-check", "status": "open"})
        active = self.state["increments"][0]
        baseline = self.state["roadmapApproval"]["fingerprint"]
        pins = mock.patch.multiple(
            roadmap, FORM_BASELINE=baseline, FORM_PLAN_BASELINE=roadmap.fingerprint(active["plan"]),
            FORM_APPROVAL_BASELINE=roadmap.fingerprint(self.state["roadmapApproval"]),
            FORM_DEFINITION_BASELINE=roadmap.fingerprint({key: active[key] for key in roadmap.FORM_DEFINITION_FIELDS}),
        )
        event = {"type": "contextual-form-scope-aligned", "approvedFingerprint": baseline,
                 "authorityRef": roadmap.FORM_SCOPE_AUTHORITY}
        return event, pins

    def test_contextual_form_alignment_archives_scope_and_keeps_evidence_and_gates(self):
        event, pins = self.contextual_form_fixture()
        original = copy.deepcopy(self.state)
        with pins:
            self.apply(event)
            active = self.state["increments"][0]
            old = original["increments"][0]
            archive = self.state["contextualFormScopeAlignment"]
            self.assertEqual(archive["originalDefinition"], {key: old[key] for key in roadmap.FORM_DEFINITION_FIELDS})
            self.assertEqual(archive["originalPlan"], old["plan"])
            self.assertEqual(archive["previousApproval"], original["roadmapApproval"])
            self.assertEqual(active["acceptanceCriteria"][2:], old["acceptanceCriteria"][2:])
            self.assertEqual(active["completedChunks"], old["completedChunks"])
            for key in ("evidence", "chunks", "blockers", "feedback", "currentIncrementId"):
                self.assertEqual(self.state[key], original[key])
            for key, description in roadmap.FORM_CRITERIA.items():
                self.assertEqual(roadmap.latest_criterion_evidence(self.state, roadmap.FORM_INCREMENT, key)["outcome"], "failed")
                self.assertIn({"id": key, "description": description, "qualification": "local"}, active["acceptanceCriteria"])
            self.assertFalse(roadmap.approval_is_current(self.state))
            self.apply({"type": "roadmap-approved", "note": "Record the already accepted contextual scope."})
            with self.assertRaisesRegex(roadmap.RoadmapError, "pending technical work"):
                self.apply({"type": "increment-completed", "summary": "Keep the open qualification."})
            with self.assertRaises(roadmap.RoadmapError):
                self.apply(event)
            archive = self.state["contextualFormScopeAlignment"]
            archive["previousApproval"]["note"] = "Altered historical approval note"
            with self.assertRaisesRegex(roadmap.RoadmapError, "exact legacy approval"):
                roadmap.validate_state_shape(self.repo, self.state)
            archive["previousApproval"] = original["roadmapApproval"]
            active = self.state["increments"][0]
            active["acceptanceCriteria"][-1]["description"] = "Changed the security requirement"
            with self.assertRaisesRegex(roadmap.RoadmapError, "match the exact archived"):
                roadmap.validate_state_shape(self.repo, self.state)

    def test_contextual_form_alignment_denies_stale_wrong_or_unfinished_input(self):
        event, pins = self.contextual_form_fixture()
        states = [copy.deepcopy(self.state) for _ in range(9)]
        states[0]["slug"] = "another-roadmap"
        states[1]["evidencePolicy"] = "control-plane-v1"
        states[2]["currentIncrementId"] = None
        states[3]["feedback"].clear()
        states[4]["evidence"].pop()
        states[5]["increments"][0]["completedChunks"].pop()
        states[6]["increments"][0]["plan"]["steps"][0] = "A different plan"
        states[7]["contextualFormScopeAlignment"] = None
        states[8]["roadmapApproval"]["note"] = "Altered approved note"
        cases = [(state, event) for state in states]
        for override in ({"approvedFingerprint": "stale"}, {"authorityRef": "foreign"}, {"description": "A different replacement"}):
            cases.append((self.state, {**event, **override}))
        with pins:
            for index, (state, request) in enumerate(cases):
                before = copy.deepcopy(state)
                with self.subTest(index=index), self.assertRaises(roadmap.RoadmapError):
                    roadmap.apply_event(state, request)
                self.assertEqual(state, before)

    def define_and_approve(self, increments: list[dict]) -> None:
        self.apply(
            {
                "type": "discovery-recorded",
                "summary": "Repository and primary-source research is complete.",
                "sources": [{"title": "Repository guidance"}],
                "constraints": ["Preserve approved dependency direction."],
                "securityImpact": security_impact(),
                "decisionRequired": False,
            }
        )
        self.apply({"type": "roadmap-defined", "increments": increments})
        self.apply(
            {
                "type": "roadmap-approved",
                "note": "The user explicitly approved this roadmap.",
            }
        )

    def execute_increment(self, number: int, outcome: str = "passed") -> None:
        identifier = f"increment-{number}"
        self.apply({"type": "increment-started", "incrementId": identifier})
        self.apply(
            {
                "type": "increment-research-recorded",
                "summary": f"Increment {number} research is complete.",
                "sources": [{"title": f"Source {number}"}],
                "risks": [f"Risk {number} is covered by a regression test."],
            }
        )
        self.apply(
            {
                "type": "increment-plan-recorded",
                "plan": implementation_plan(number),
            }
        )
        self.apply(
            {
                "type": "chunk-recorded",
                "chunkId": f"chunk-{number}",
                "summary": f"Chunk {number} is implemented.",
                "areas": [f"Area {number}"],
                "tests": [f"Focused test {number} passed."],
                "documentation": [f"Documentation {number} updated."],
                "feedbackAddressed": [],
            }
        )
        self.apply(
            {
                "type": "evidence-recorded",
                "incrementId": identifier,
                "criterionId": f"criterion-{number}",
                "kind": "test" if outcome != "pending" else "external",
                "outcome": outcome,
                "summary": f"Criterion {number} evidence is {outcome}.",
            }
        )
        self.apply(
            {
                "type": "evidence-recorded",
                "incrementId": identifier,
                "criterionId": "security-impact-reviewed",
                "kind": "review",
                "outcome": "passed",
                "summary": (
                    "The not-security-relevant disposition and rationale "
                    "were reviewed."
                ),
            }
        )
        self.apply(
            {
                "type": "increment-completed",
                "summary": f"Increment {number} is accounted for.",
            }
        )

    def pending_human_acceptance(self):
        self.define_and_approve([increment_definition("increment-1", 1, qualification="controlled-environment", allow_pending=True)])
        self.execute_increment(1, "pending")
        return {"type": "human-acceptance-transferred", "incrementId": "increment-1", "criterionIds": ["criterion-1"],
                "approvedFingerprint": roadmap.roadmap_fingerprint(self.state), "authorityRef": "explicit-user-offline-acceptance",
                "onlyHumanAcceptance": True, "summary": "User owns manual acceptance offline; technical evidence remains declarative."}

    def test_human_acceptance_handoff_archives_without_fabricating_passes(self):
        event = self.pending_human_acceptance()
        before = copy.deepcopy(self.state)
        self.apply(event)
        self.assertEqual(self.state["increments"][0]["status"], "completed")
        self.assertEqual(self.state["increments"][0]["pendingCriteria"], [])
        self.assertEqual(self.state["evidence"], before["evidence"])
        self.assertEqual(self.state["chunks"], before["chunks"])
        self.assertEqual(self.state["increments"][0]["plan"], before["increments"][0]["plan"])
        transfer = self.state["humanAcceptanceTransfers"][0]
        self.assertEqual(transfer["criteria"], before["increments"][0]["acceptanceCriteria"][:1])
        self.assertEqual(transfer["originalPlan"], before["increments"][0]["plan"])
        self.assertEqual(transfer["previousApproval"], before["roadmapApproval"])
        self.assertEqual(transfer["status"], "offline-user-owned")
        self.assertFalse(roadmap.approval_is_current(self.state))
        self.assertIn("no test pass asserted", roadmap.render_roadmap(self.state))
        with self.assertRaises(roadmap.RoadmapError):
            self.apply({"type": "roadmap-completed", "summary": "No stale approval allowed"})
        self.apply({"type": "roadmap-approved", "note": "User explicitly directed this narrow human acceptance scope transfer."})
        self.assertEqual(self.state["status"], "roadmap-ready-to-close")
        self.assertNotEqual(self.state["roadmapApproval"]["fingerprint"], before["roadmapApproval"]["fingerprint"])

    def test_human_acceptance_handoff_cannot_bypass_governed_completion_policy(self):
        event = self.pending_human_acceptance()
        self.state["evidencePolicy"] = "control-plane-v1"
        self.state["completionSuite"] = "standardande2e"
        self.state["roadmapApproval"]["fingerprint"] = roadmap.roadmap_fingerprint(self.state)
        event["approvedFingerprint"] = roadmap.roadmap_fingerprint(self.state)
        before = copy.deepcopy(self.state)
        with self.assertRaisesRegex(roadmap.RoadmapError, "governed"):
            self.apply(event)
        self.assertEqual(self.state, before)

    def test_human_acceptance_handoff_denies_unsafe_or_nonsole_blockers(self):
        event = self.pending_human_acceptance()
        original = copy.deepcopy(self.state)
        cases = []
        for patch in [{"approvedFingerprint": "stale"}, {"onlyHumanAcceptance": False}, {"criterionIds": ["unknown"]},
                      {"criterionIds": ["criterion-1", "criterion-1"]}, {"authorityRef": ""}]:
            cases.append((copy.deepcopy(original), {**event, **patch}))
        for status in ["implementing", "pending", "completed"]:
            state = copy.deepcopy(original); state["increments"][0]["status"] = status; cases.append((state, event))
        for outcome in ["failed", "passed", "missing"]:
            state = copy.deepcopy(original)
            if outcome == "missing": state["evidence"] = state["evidence"][1:]
            else: state["evidence"][0]["outcome"] = outcome
            cases.append((state, event))
        state = copy.deepcopy(original); state["increments"][0]["completedChunks"] = []; cases.append((state, event))
        state = copy.deepcopy(original); state["blockers"] = [{"status": "open"}]; cases.append((state, event))
        state = copy.deepcopy(original); state["evidence"][-1]["outcome"] = "failed"; cases.append((state, event))
        state = copy.deepcopy(original); state["increments"][0]["acceptanceCriteria"][0]["qualification"] = "local"
        state["roadmapApproval"]["fingerprint"] = roadmap.roadmap_fingerprint(state)
        cases.append((state, {**event, "approvedFingerprint": roadmap.roadmap_fingerprint(state)}))
        state = copy.deepcopy(original)
        state["increments"][0]["acceptanceCriteria"][1]["qualification"] = "controlled-environment"
        state["evidence"][-1]["outcome"] = "pending"
        state["roadmapApproval"]["fingerprint"] = roadmap.roadmap_fingerprint(state)
        cases.append((state, {**event, "approvedFingerprint": roadmap.roadmap_fingerprint(state)}))
        cases.append((state, {**event, "criterionIds": ["security-impact-reviewed"], "approvedFingerprint": roadmap.roadmap_fingerprint(state)}))
        state = copy.deepcopy(state)
        state["evidence"][0]["outcome"] = "passed"
        # Isolate the security guard: every other criterion already passes.
        cases.append((state, {**event, "criterionIds": ["security-impact-reviewed"], "approvedFingerprint": roadmap.roadmap_fingerprint(state)}))
        for state, request in cases:
            with self.subTest(request=request, status=state["increments"][0]["status"]):
                frozen = copy.deepcopy(state)
                with self.assertRaises(roadmap.RoadmapError): roadmap.apply_event(state, request)
                self.assertEqual(state, frozen)

    def governed_human_scope(self):
        self.pending_human_acceptance()
        self.state.update(evidencePolicy="control-plane-v1", completionSuite="standardande2e")
        increment = self.state["increments"][0]
        increment["acceptanceCriteria"].append({"id": "mixed-check", "description": "Reference performance and manual screen reader", "qualification": "controlled-environment"})
        increment["pendingCriteria"].append("mixed-check")
        self.state["evidence"].append({**self.state["evidence"][0], "id": "evidence-3", "criterionId": "mixed-check"})
        increment["plan"]["chunks"][0]["criteriaIds"].append("mixed-check")
        self.state["roadmapApproval"]["fingerprint"] = roadmap.roadmap_fingerprint(self.state)
        return {"type": "acceptance-scope-revised", "incrementId": "increment-1",
                "approvedFingerprint": roadmap.roadmap_fingerprint(self.state), "authorityRef": "explicit-user-agent-only",
                "onlyHumanScope": True, "summary": "Human acceptance is user-owned offline; retain technical checks.",
                "removeCriterionIds": ["criterion-1"], "replaceCriteria": [{"criterion": {"id": "mixed-check", "description": "Reference performance and automated keyboard/accessibility", "qualification": "controlled-environment"}, "humanScope": "Manual screen-reader acceptance"}]}

    def test_governed_human_scope_preserves_technical_evidence_and_never_closes(self):
        event = self.governed_human_scope()
        self.state["blockers"] = [{"id": "technical-environment", "status": "open"}]
        before = copy.deepcopy(self.state)
        self.apply(event)
        increment = self.state["increments"][0]
        self.assertEqual(increment["status"], before["increments"][0]["status"])
        self.assertEqual(increment["pendingCriteria"], ["mixed-check"])
        for key in ["chunks", "evidence", "blockers", "currentIncrementId", "completionSuite", "evidencePolicy"]:
            self.assertEqual(self.state[key], before[key])
        self.assertEqual(increment["plan"], before["increments"][0]["plan"])
        self.assertEqual(self.state["history"][:-1], before["history"])
        revision = self.state["acceptanceScopeRevisions"][0]
        self.assertEqual(revision["removedCriteria"], before["increments"][0]["acceptanceCriteria"][:1])
        self.assertEqual(revision["replacedCriteria"][0]["original"], before["increments"][0]["acceptanceCriteria"][-1])
        self.assertEqual(revision["previousApproval"], before["roadmapApproval"])
        self.assertFalse(roadmap.approval_is_current(self.state))
        self.assertIn("no test pass asserted", roadmap.render_roadmap(self.state))
        self.apply({"type": "roadmap-approved", "note": "User explicitly approved the narrow agent-only scope."})
        self.assertNotEqual(self.state["roadmapApproval"]["fingerprint"], before["roadmapApproval"]["fingerprint"])
        with self.assertRaises(roadmap.RoadmapError):
            self.apply({"type": "roadmap-completed", "summary": "Pending technical checks cannot close"})

    def test_governed_human_scope_denies_unsafe_changes_without_mutation(self):
        event = self.governed_human_scope()
        original = copy.deepcopy(self.state)
        cases = []
        for patch in [{"approvedFingerprint": "stale"}, {"onlyHumanScope": False}, {"removeCriterionIds": ["unknown"]},
                      {"removeCriterionIds": ["criterion-1", "criterion-1"]}, {"authorityRef": ""},
                      {"removeCriterionIds": [], "replaceCriteria": []}, {"removeCriterionIds": ["mixed-check"]},
                      {"completionSuite": "all"}]:
            cases.append((copy.deepcopy(original), {**event, **patch}))
        for policy in [None, "unknown"]:
            state = copy.deepcopy(original); state["evidencePolicy"] = policy; cases.append((state, event))
        for status in ["pending", "implementing", "completed"]:
            state = copy.deepcopy(original); state["increments"][0]["status"] = status; cases.append((state, event))
        for outcome in ["passed", "failed", "missing"]:
            state = copy.deepcopy(original)
            if outcome == "missing": state["evidence"] = state["evidence"][1:]
            else: state["evidence"][0]["outcome"] = outcome
            cases.append((state, event))
        state = copy.deepcopy(original); state["increments"][0]["completedChunks"] = []; cases.append((state, event))
        for replacement in [{"id": "new-id"}, {"qualification": "local"}, {"description": "Reference performance and manual screen reader"}]:
            request = copy.deepcopy(event); request["replaceCriteria"][0]["criterion"].update(replacement); cases.append((original, request))
        state = copy.deepcopy(original)
        state["increments"][0]["acceptanceCriteria"][0]["qualification"] = "local"
        state["roadmapApproval"]["fingerprint"] = roadmap.roadmap_fingerprint(state)
        cases.append((state, {**event, "approvedFingerprint": roadmap.roadmap_fingerprint(state)}))
        state = copy.deepcopy(original)
        state["increments"][0]["acceptanceCriteria"][1]["qualification"] = "controlled-environment"
        state["evidence"][1]["outcome"] = "pending"
        state["roadmapApproval"]["fingerprint"] = roadmap.roadmap_fingerprint(state)
        cases.append((state, {**event, "removeCriterionIds": ["security-impact-reviewed"], "approvedFingerprint": roadmap.roadmap_fingerprint(state)}))
        for state, request in cases:
            with self.subTest(request=request):
                frozen = copy.deepcopy(state)
                with self.assertRaises(roadmap.RoadmapError): roadmap.apply_event(state, request)
                self.assertEqual(state, frozen)

    def test_governed_scope_archive_rejects_malformed_or_active_retired_requirements(self):
        event = self.governed_human_scope()
        self.apply(event)
        original = copy.deepcopy(self.state)
        patches = [lambda r: r.update(status="passed"), lambda r: r.update(authorityRef=""),
                   lambda r: r.update(removedCriteria=[{"id": "mixed-check", "description": "Active", "qualification": "controlled-environment"}]),
                   lambda r: r["replacedCriteria"][0]["revised"].update(id="different"),
                   lambda r: r["replacedCriteria"][0]["revised"].update(qualification="local"),
                   lambda r: r.update(replacedCriteria=[None]),
                   lambda r: r.update(removedCriteria=[], replacedCriteria=[])]
        for patch in patches:
            state = copy.deepcopy(original)
            patch(state["acceptanceScopeRevisions"][0])
            with self.assertRaises(roadmap.RoadmapError): roadmap.validate_state_shape(self.repo, state)

    def test_explicit_legacy_mixed_scope_archives_humans_without_technical_closure(self):
        event = self.governed_human_scope()
        self.state.pop("evidencePolicy")
        self.state.pop("completionSuite")
        self.state["roadmapApproval"]["fingerprint"] = roadmap.roadmap_fingerprint(self.state)
        event.update(type="legacy-acceptance-scope-revised", approvedFingerprint=roadmap.roadmap_fingerprint(self.state))
        before = copy.deepcopy(self.state)
        self.apply(event)
        self.assertEqual(self.state["legacyAcceptanceScopeRevisions"][0]["originalPlan"], before["increments"][0]["plan"])
        self.assertNotIn("acceptanceScopeRevisions", self.state)
        self.assertNotIn("evidencePolicy", self.state)
        self.assertIsNone(self.state["roadmapApproval"])
        for key in ["evidence", "chunks", "blockers", "currentIncrementId"]:
            self.assertEqual(self.state[key], before[key])
        self.assertEqual(self.state["increments"][0]["status"], before["increments"][0]["status"])
        self.assertEqual(self.state["increments"][0]["pendingCriteria"], ["mixed-check"])
        roadmap.validate_state_shape(self.repo, self.state)
        self.assertIn("No test pass is asserted", roadmap.render_roadmap(self.state))
        self.apply({"type": "roadmap-approved", "note": "User explicitly requested this exact offline scope."})
        with self.assertRaises(roadmap.RoadmapError):
            self.apply({"type": "roadmap-completed", "summary": "Technical qualification is still pending"})
        state = copy.deepcopy(self.state)
        state["evidencePolicy"] = "control-plane-v1"
        with self.assertRaises(roadmap.RoadmapError): roadmap.validate_state_shape(self.repo, state)

    def test_legacy_scope_cannot_bypass_governed_event_or_technical_pending_guards(self):
        event = self.governed_human_scope()
        request = {**event, "type": "legacy-acceptance-scope-revised"}
        original = copy.deepcopy(self.state)
        with self.assertRaises(roadmap.RoadmapError): self.apply(request)
        self.assertEqual(self.state, original)
        for mode in ["failed", "missing", "security", "incomplete", "stale"]:
            state = copy.deepcopy(original)
            state.pop("evidencePolicy")
            if mode == "failed": state["evidence"][0]["outcome"] = "failed"
            if mode == "missing": state["evidence"] = state["evidence"][1:]
            if mode == "security": request = {**request, "removeCriterionIds": ["security-impact-reviewed"]}
            else: request = {**event, "type": "legacy-acceptance-scope-revised"}
            if mode == "incomplete": state["increments"][0]["completedChunks"] = []
            state["roadmapApproval"]["fingerprint"] = roadmap.roadmap_fingerprint(state)
            request["approvedFingerprint"] = "stale" if mode == "stale" else roadmap.roadmap_fingerprint(state)
            frozen = copy.deepcopy(state)
            with self.subTest(mode=mode), self.assertRaises(roadmap.RoadmapError): roadmap.apply_event(state, request)
            self.assertEqual(state, frozen)

    def technical_policy_revision(self):
        self.pending_human_acceptance()
        self.state.update(evidencePolicy="control-plane-v1", completionSuite="all")
        self.state["roadmapApproval"]["fingerprint"] = roadmap.roadmap_fingerprint(self.state)
        return {
            "type": "technical-acceptance-revised", "incrementId": "increment-1",
            "approvedFingerprint": roadmap.roadmap_fingerprint(self.state),
            "authorityRef": "explicit-user-model-quality-policy", "policyRef": "model-quality-contract",
            "policyDigest": "a" * 64,
            "criterion": {"id": "criterion-1", "qualification": "controlled-environment",
                          "description": "Use the approved completed-output quality policy; actual optional resource and cleanup evidence is still required."},
            "supersededRequirements": ["Earlier numeric output-quality threshold"],
            "retainedRequirements": ["Actual optional execution, resource bounds, native authority and confirmed cleanup"],
            "summary": "Apply explicit user technical policy without inventing a measurement or passing optional execution.",
        }

    def test_technical_policy_revision_archives_exact_scope_and_never_qualifies(self):
        event = self.technical_policy_revision()
        self.state["blockers"] = [{"id": "native-proof", "status": "open"}]
        self.state["currentIncrementId"] = "increment-1"
        self.state["increments"][0]["status"] = "blocked"
        self.state["status"] = "blocked"
        before = copy.deepcopy(self.state)
        self.apply(event)
        revision = self.state["technicalAcceptanceRevisions"][0]
        self.assertEqual(revision["originalCriterion"], before["increments"][0]["acceptanceCriteria"][0])
        self.assertEqual(revision["revisedCriterion"], event["criterion"])
        self.assertEqual(revision["originalPlan"], before["increments"][0]["plan"])
        self.assertEqual(revision["previousApproval"], before["roadmapApproval"])
        for key in ["evidence", "chunks", "blockers", "currentIncrementId", "completionSuite", "evidencePolicy", "completion", "finalApproval"]:
            self.assertEqual(self.state[key], before[key])
        self.assertEqual(self.state["history"][:-1], before["history"])
        for key in ["plan", "completedChunks", "pendingCriteria", "status"]:
            self.assertEqual(self.state["increments"][0][key], before["increments"][0][key])
        self.assertFalse(roadmap.approval_is_current(self.state))
        self.assertNotEqual(roadmap.roadmap_fingerprint(self.state), before["roadmapApproval"]["fingerprint"])
        self.assertIn("no test pass or completion is asserted", roadmap.render_roadmap(self.state))
        self.assertIn(before["increments"][0]["acceptanceCriteria"][0]["description"], roadmap.render_roadmap(self.state))
        self.assertNotIn("offline-user-owned", json.dumps(revision))
        self.apply({"type": "roadmap-approved", "note": "User already explicitly authorized this exact narrow policy."})
        self.assertTrue(roadmap.approval_is_current(self.state))
        self.assertEqual(self.state["status"], "blocked")
        self.assertEqual(self.state["increments"][0]["status"], "blocked")
        self.assertEqual(self.state["blockers"], before["blockers"])
        self.assertFalse(roadmap.implementation_ready_for_overall(self.state))
        with self.assertRaises(roadmap.RoadmapError):
            self.apply({"type": "roadmap-completed", "summary": "Policy is not qualification"})

    def test_technical_policy_revision_denies_unsafe_requests_without_mutation(self):
        event = self.technical_policy_revision()
        original = copy.deepcopy(self.state)
        cases = []
        for patch in [{"approvedFingerprint": "stale"}, {"authorityRef": ""}, {"policyRef": "../policy.json"},
                      {"policyDigest": "bad"}, {"policyDigest": 1}, {"retainedRequirements": []},
                      {"supersededRequirements": []}, {"removeCriterionIds": ["criterion-1"]},
                      {"onlyHumanScope": True}, {"completionSuite": "standardande2e"},
                      {"retainedRequirements": ["x"] * 21}]:
            cases.append((copy.deepcopy(original), {**event, **patch}))
        for patch in [{"id": "unknown"}, {"qualification": "local"},
                      {"description": original["increments"][0]["acceptanceCriteria"][0]["description"]}]:
            cases.append((copy.deepcopy(original), {**event, "criterion": {**event["criterion"], **patch}}))
        for policy in [None, "unknown"]:
            state = copy.deepcopy(original)
            state["evidencePolicy"] = policy
            state["roadmapApproval"]["fingerprint"] = roadmap.roadmap_fingerprint(state)
            cases.append((state, {**event, "approvedFingerprint": roadmap.roadmap_fingerprint(state)}))
        for status in ["pending", "implementing", "completed"]:
            state = copy.deepcopy(original)
            state["increments"][0]["status"] = status
            cases.append((state, event))
        for outcome in ["passed", "failed", "missing"]:
            state = copy.deepcopy(original)
            if outcome == "missing":
                state["evidence"] = state["evidence"][1:]
            else:
                state["evidence"][0]["outcome"] = outcome
            cases.append((state, event))
        for chunks in [[], ["chunk-1", "chunk-1"]]:
            state = copy.deepcopy(original)
            state["increments"][0]["completedChunks"] = chunks
            cases.append((state, event))
        state = copy.deepcopy(original)
        state["increments"][0]["plan"]["chunks"] *= 2
        state["increments"][0]["completedChunks"] *= 2
        cases.append((state, event))
        state = copy.deepcopy(original)
        state["increments"][0]["acceptanceCriteria"][1]["qualification"] = "controlled-environment"
        state["evidence"][1]["outcome"] = "pending"
        state["roadmapApproval"]["fingerprint"] = roadmap.roadmap_fingerprint(state)
        cases.append((state, {**event, "approvedFingerprint": roadmap.roadmap_fingerprint(state),
                              "criterion": {**event["criterion"], "id": "security-impact-reviewed"}}))
        for state, request in cases:
            frozen = copy.deepcopy(state)
            with self.subTest(request=request), self.assertRaises(roadmap.RoadmapError):
                roadmap.apply_event(state, request)
            self.assertEqual(state, frozen)

    def test_technical_policy_archive_rejects_malformed_or_reclassified_records(self):
        event = self.technical_policy_revision()
        self.apply(event)
        original = copy.deepcopy(self.state)
        patches = [lambda r: r.update(status="passed"), lambda r: r.update(status="offline-user-owned"),
                   lambda r: r.update(policyDigest="bad"), lambda r: r.update(authorityRef=""),
                   lambda r: r.update(retainedRequirements=[]), lambda r: r.update(originalPlan=None),
                   lambda r: r.update(previousApproval=None), lambda r: r.update(unknown=True),
                   lambda r: r["revisedCriterion"].update(id="other"),
                   lambda r: r["revisedCriterion"].update(qualification="local"),
                   lambda r: r["originalCriterion"].update(qualification="local")]
        for patch in patches:
            state = copy.deepcopy(original)
            patch(state["technicalAcceptanceRevisions"][0])
            with self.assertRaises(roadmap.RoadmapError):
                roadmap.validate_state_shape(self.repo, state)
        state = copy.deepcopy(original)
        state.pop("evidencePolicy")
        with self.assertRaises(roadmap.RoadmapError):
            roadmap.validate_state_shape(self.repo, state)
        state = copy.deepcopy(original)
        state["increments"][0]["acceptanceCriteria"][0]["id"] = "foreign"
        with self.assertRaises(roadmap.RoadmapError):
            roadmap.validate_state_shape(self.repo, state)

    def test_technical_policy_revision_cannot_reuse_prior_approval_or_close_pending_target(self):
        event = self.technical_policy_revision()
        self.apply(event)
        revised = copy.deepcopy(self.state)
        with self.assertRaises(roadmap.RoadmapError):
            self.apply(event)
        self.assertEqual(self.state, revised)
        self.apply({"type": "roadmap-approved", "note": "User approved exact policy; actual checks still pending."})
        self.assertIsNotNone(roadmap.pending_qualification_context(self.state, "increment-1"))
        with self.assertRaisesRegex(roadmap.RoadmapError, "Every target criterion"):
            self.apply({"type": "increment-qualified", "incrementId": "increment-1", "workId": "old-target",
                        "receiptDigest": "0" * 64, "reviewDigest": "0" * 64, "summary": "No invented pass"})

    def test_pending_target_qualification_refuses_legacy_and_unperformed_checks(self) -> None:
        self.define_and_approve([increment_definition("increment-1", 1, qualification="controlled-environment", allow_pending=True)])
        self.execute_increment(1, "pending")
        event = {"type": "increment-qualified", "incrementId": "increment-1", "workId": "target-proof",
                 "receiptDigest": "0" * 64, "reviewDigest": "0" * 64, "summary": "No unperformed check may pass"}
        with self.assertRaises(roadmap.RoadmapError):
            self.apply(event)
        self.state["evidencePolicy"] = "control-plane-v1"
        self.state["roadmapApproval"]["fingerprint"] = roadmap.roadmap_fingerprint(self.state)
        self.assertIsNotNone(roadmap.pending_qualification_context(self.state, "increment-1"))
        with self.assertRaisesRegex(roadmap.RoadmapError, "Every target criterion"):
            self.apply(event)
        increment = self.state["increments"][0]
        increment["plan"]["chunks"] *= 2
        increment["completedChunks"] *= 2
        self.assertIsNone(roadmap.pending_qualification_context(self.state, "increment-1"))

    def test_two_increment_happy_path_renders_durable_artifacts(self) -> None:
        self.define_and_approve(
            [
                increment_definition("increment-1", 1),
                increment_definition(
                    "increment-2", 2, depends_on=["increment-1"]
                ),
            ]
        )
        self.execute_increment(1)
        self.execute_increment(2)
        self.apply(
            {
                "type": "roadmap-completed",
                "summary": "All increments and evidence are complete.",
            }
        )
        roadmap.write_project_files(self.repo, self.state)
        roadmap.ensure_documents_match(self.repo, self.state)

        report = (
            self.repo / self.state["paths"]["report"]
        ).read_text(encoding="utf-8")
        rendered_roadmap = (
            self.repo / self.state["paths"]["roadmap"]
        ).read_text(encoding="utf-8")
        self.assertEqual(self.state["status"], "completed")
        self.assertIn("## Recent progress", report)
        self.assertIn("Chunk 2", report)
        self.assertIn("## Increment 2: Increment 2", rendered_roadmap)
        self.assertIn("2 passed, 0 pending, 0 failed, 0 missing", report)
        self.assertNotIn("## Evidence ledger", report)
        self.assertLess(len(report), 5000)

    def test_cannot_skip_the_next_increment(self) -> None:
        self.define_and_approve(
            [
                increment_definition("increment-1", 1),
                increment_definition(
                    "increment-2", 2, depends_on=["increment-1"]
                ),
            ]
        )
        with self.assertRaisesRegex(roadmap.RoadmapError, "skipping"):
            self.apply(
                {"type": "increment-started", "incrementId": "increment-2"}
            )

    def legacy_pending_work(self, *, active=False):
        self.define_and_approve([increment_definition("increment-1", 1)])
        if active:
            self.apply({"type": "increment-started", "incrementId": "increment-1"})
        self.state["blockers"].append({
            "id": "native-proof", "kind": "technical", "status": "open",
            "summary": "Native protection and its technical checks are unfinished.",
            "requiredAction": "Implement and verify the approved protection.",
            "recordedAt": "2026-10-20T00:00:00Z", "resolvedAt": None, "resolution": None,
        })
        self.state["status"] = "blocked"
        if active:
            self.state["increments"][0]["status"] = "blocked"

    def reclassification(self, owner="agent", identifier="native-proof"):
        blocker = next(b for b in self.state["blockers"] if b["id"] == identifier)
        return {
            "type": "blocker-reclassified", "blockerId": identifier,
            "expectedBlockerDigest": roadmap.fingerprint(blocker),
            **human_action_fields(), "actionOwner": owner,
            "responsibleRole": "Coding agent" if owner == "agent" else "Repository owner",
            "requiredAction": "Implement the approved protection and run its checks.",
            "actionLocation": "The owning implementation increment",
            "completionCondition": "Current technical checks and independent review confirm the protection.",
            "reason": "The user reserves Blocked for an explicit human action; technical work is unfinished.",
        }

    def test_reclassification_archives_exact_record_and_preserves_scope(self):
        self.legacy_pending_work()
        before = copy.deepcopy(self.state)
        event = self.reclassification()
        self.apply(event)
        current = self.state["blockers"][0]
        self.assertEqual(current["status"], "open")
        self.assertIsNone(current["resolution"])
        self.assertIsNone(current["resolvedAt"])
        self.assertEqual(self.state["blockerReclassifications"][0]["originalBlocker"], before["blockers"][0])
        self.assertEqual(self.state["history"][:-1], before["history"])
        for key in ["increments", "chunks", "evidence", "roadmapApproval", "decisions", "feedback"]:
            self.assertEqual(self.state[key], before[key])
        self.assertEqual(roadmap.roadmap_fingerprint(self.state), roadmap.roadmap_fingerprint(before))
        self.assertEqual(self.state["status"], "ready")
        self.apply({"type": "increment-started", "incrementId": "increment-1"})
        self.assertEqual(self.state["status"], "executing")
        self.assertEqual(self.state["blockers"][0]["status"], "open")
        self.assertIn("No user action is needed", roadmap.next_checkpoint(self.state))
        for rendered in [roadmap.render_roadmap(self.state), roadmap.render_report(self.state)]:
            self.assertIn("## Pending work", rendered)
            self.assertNotIn("## Human action needed", rendered)
            self.assertNotIn("## Open blockers", rendered)

    def test_reclassification_denies_missing_stale_and_unsafe_fields_atomically(self):
        self.legacy_pending_work()
        event = self.reclassification(); before = copy.deepcopy(self.state)
        cases = [{**event, key: value} for key, value in [
            ("expectedBlockerDigest", "0" * 64), ("actionOwner", "automatic"),
            ("actionOwner", []), ("actionOwner", {}), ("summary", ""),
            ("responsibleRole", "x" * 2001),
            ("responsibleRole", ""), ("actionLocation", ""), ("completionCondition", ""),
            ("requiredAction", ""), ("authorityRef", ""), ("reason", ""),
            ("status", "resolved"), ("evidence", []), ("blockerId", "missing"),
        ]]
        cases += [{k: v for k, v in event.items() if k != key} for key in event if key != "type"]
        for invalid in cases:
            with self.subTest(event=invalid), self.assertRaises(roadmap.RoadmapError):
                roadmap.apply_event(self.state, invalid)
            self.assertEqual(self.state, before)
        self.apply(event)
        with self.assertRaises(roadmap.RoadmapError):
            self.apply(self.reclassification())

    def test_new_blocker_requires_explicit_human_action(self):
        self.define_and_approve([increment_definition("increment-1", 1)])
        event = {"type": "blocker-recorded", "id": "review-needed", "kind": "dependency",
                 "summary": "A permitted independent review is needed.", "requiredAction": "Arrange that review.",
                 **human_action_fields()}
        before = copy.deepcopy(self.state)
        for invalid in [{**event, "actionOwner": "agent"}] + [
                {k: v for k, v in event.items() if k != key} for key in human_action_fields()]:
            with self.subTest(event=invalid), self.assertRaises(roadmap.RoadmapError):
                self.apply(invalid)
            self.assertEqual(self.state, before)
        self.apply(event)
        self.assertTrue(roadmap.execution_blocked(self.state))
        self.assertIn("## Human action needed", roadmap.render_report(self.state))
        self.assertIn("Repository owner", roadmap.render_report(self.state))

    def test_mixed_responsibility_and_reapproval_preserve_human_execution_guard(self):
        self.legacy_pending_work(active=True)
        self.apply(self.reclassification())
        self.assertEqual(self.state["status"], "executing")
        self.apply({"type": "blocker-recorded", "id": "review-needed", "kind": "dependency",
                    "summary": "A separate permitted review is needed.", "requiredAction": "Arrange the review.",
                    **human_action_fields()})
        self.apply({"type": "roadmap-approved", "note": "The existing scope remains approved."})
        self.assertEqual(self.state["status"], "blocked")
        self.apply({"type": "resumed", "blockerId": "review-needed", "resolution": "The review was actually received.",
                    "reconciliation": "Review evidence is separate; unfinished agent work remains open."})
        self.assertEqual(self.state["status"], "executing")
        self.assertEqual(self.state["blockers"][0]["status"], "open")
        self.assertEqual(self.state["increments"][0]["status"], "researching")

    def test_agent_work_permits_checks_but_refuses_completion_despite_passed_evidence(self):
        self.define_and_approve([increment_definition("increment-1", 1)])
        self.execute_increment(1)
        self.state["blockers"] = [{"id": "native-proof", "kind": "technical", "status": "open"}]
        self.apply(self.reclassification())
        self.assertEqual(self.state["status"], "implementation-complete-qualification-pending")
        self.assertTrue(roadmap.implementation_ready_for_overall(self.state))
        for event in [{"type": "roadmap-completed", "summary": "Not yet"},
                      {"type": "increment-qualified", "incrementId": "increment-1"}]:
            before = copy.deepcopy(self.state)
            with self.subTest(event=event), self.assertRaisesRegex(roadmap.RoadmapError, "pending technical"):
                self.apply(event)
            self.assertEqual(self.state, before)
        self.state["currentIncrementId"] = "increment-1"
        self.state["increments"][0]["status"] = "verifying"
        self.state["status"] = "executing"
        with self.assertRaisesRegex(roadmap.RoadmapError, "pending technical"):
            self.apply({"type": "increment-completed", "summary": "Not yet"})
        self.apply({"type": "resumed", "blockerId": "native-proof", "resolution": "The technical work is actually verified.",
                    "reconciliation": "Current proof was reviewed separately, without changing criterion evidence."})
        self.apply({"type": "increment-completed", "summary": "All actual work is complete."})
        self.apply({"type": "roadmap-completed", "summary": "All actual requirements are complete."})
        self.assertEqual(self.state["status"], "completed")

    def test_reclassification_chain_and_archive_tamper_fail_closed(self):
        self.legacy_pending_work()
        self.apply(self.reclassification())
        self.apply(self.reclassification("human"))
        self.assertEqual(self.state["status"], "blocked")
        self.assertEqual(len(self.state["blockerReclassifications"]), 2)
        good = copy.deepcopy(self.state)
        for key, value in [("originalDigest", "0" * 64), ("authorityRef", "other"), ("reason", "")]:
            bad = copy.deepcopy(good); bad["blockerReclassifications"][0][key] = value
            with self.subTest(key=key), self.assertRaises(roadmap.RoadmapError):
                roadmap.validate_state_shape(self.repo, bad)
        bad = copy.deepcopy(good); bad["blockers"][0]["actionOwner"] = "agent"
        with self.assertRaises(roadmap.RoadmapError):
            roadmap.validate_state_shape(self.repo, bad)
        bad = copy.deepcopy(good); bad["blockerReclassifications"][1]["originalBlocker"]["summary"] = "tampered"
        bad["blockerReclassifications"][1]["originalDigest"] = roadmap.fingerprint(bad["blockerReclassifications"][1]["originalBlocker"])
        with self.assertRaises(roadmap.RoadmapError):
            roadmap.validate_state_shape(self.repo, bad)

    def test_legacy_evidence_cannot_promote_unfinished_agent_work(self):
        self.define_and_approve([increment_definition("increment-1", 1, qualification="controlled-environment", allow_pending=True)])
        self.execute_increment(1, "pending")
        self.state["blockers"] = [{"id": "native-proof", "kind": "technical", "status": "open"}]
        event = {**self.reclassification(), "summary": "The sign-in is already saved; the agent must run the checks."}
        self.apply(event)
        self.assertEqual(self.state["blockers"][0]["summary"], event["summary"])
        self.assertNotIn("summary", self.state["blockerReclassifications"][0]["originalBlocker"])
        self.assertEqual(self.state["blockerReclassifications"][0]["revisedSummary"], event["summary"])
        self.apply({"type": "evidence-recorded", "incrementId": "increment-1", "criterionId": "criterion-1",
                    "kind": "test", "outcome": "passed", "summary": "The criterion check passed; other work is unfinished."})
        self.assertEqual(self.state["increments"][0]["status"], "implemented-pending-qualification")
        self.assertEqual(self.state["blockers"][0]["status"], "open")
        self.assertEqual(self.state["increments"][0]["pendingCriteria"], [])
        with self.assertRaises(roadmap.RoadmapError):
            self.apply({"type": "roadmap-completed", "summary": "Unfinished work cannot close."})

    def test_reclassification_retains_stale_approval_and_rejects_resolved_record(self):
        self.legacy_pending_work(active=True)
        self.apply({"type": "feedback-recorded", "id": "new-decision", "summary": "A changed scope needs real approval.",
                    "category": "decision", "impact": "high-level", "targetIncrementId": "increment-1",
                    "disposition": "needs-decision", "nextAction": "Obtain approval for the changed scope."})
        self.apply(self.reclassification())
        self.assertEqual(self.state["status"], "approval-required")
        self.assertIsNone(self.state["roadmapApproval"])
        self.assertEqual(self.state["increments"][0]["status"], "paused-for-approval")
        self.apply({"type": "resumed", "blockerId": "native-proof", "resolution": "Actual proof was received.",
                    "reconciliation": "The separate scope approval remains missing."})
        with self.assertRaises(roadmap.RoadmapError):
            self.apply(self.reclassification())

    def test_blocked_feedback_requires_actual_recorded_human_action(self):
        self.define_and_approve([increment_definition("increment-1", 1)])
        event = {"type": "feedback-recorded", "id": "wait", "summary": "A required action is outstanding.",
                 "category": "verification", "impact": "within-increment", "targetIncrementId": "increment-1",
                 "disposition": "blocked", "nextAction": "Complete the requested action."}
        before = copy.deepcopy(self.state)
        with self.assertRaises(roadmap.RoadmapError):
            self.apply(event)
        self.assertEqual(self.state, before)
        self.apply({"type": "blocker-recorded", "id": "review", "kind": "dependency",
                    "summary": "An independent review is needed.", "requiredAction": "Arrange the permitted review.",
                    **human_action_fields()})
        self.apply(event)
        self.assertEqual(self.state["status"], "blocked")

    def test_portable_human_action_guidance_is_kept_together(self):
        base = MODULE_PATH.parents[1]
        for relative in ["SKILL.md", "references/events.md", "references/workflow.md", "references/installation.md"]:
            text = (base / relative).read_text(encoding="utf-8")
            with self.subTest(relative=relative):
                self.assertIn("blocker-reclassified", text)
                self.assertIn("ASD-STE100", text)
                self.assertIn("technical accordion", text)

    def test_legacy_unclassified_does_not_infer_human_or_agent_from_kind(self):
        self.legacy_pending_work()
        roadmap.validate_state_shape(self.repo, self.state)
        self.assertTrue(roadmap.execution_blocked(self.state))
        self.assertIn("## Legacy classification pending", roadmap.render_report(self.state))
        self.assertNotIn("## Human action needed", roadmap.render_report(self.state))
        self.assertNotIn("## Pending work", roadmap.render_report(self.state))
        before = copy.deepcopy(self.state)
        with self.assertRaises(roadmap.RoadmapError):
            self.apply({"type": "increment-started", "incrementId": "increment-1"})
        self.assertEqual(self.state, before)

    def test_new_increment_refuses_unresolved_blockers_atomically(self) -> None:
        self.define_and_approve([increment_definition("increment-1", 1)])
        approved = copy.deepcopy(self.state)
        kinds = ["environment", "dependency", "decision", "credential", "production-authority", "technical"]
        for kind, status in [(kind, "open") for kind in kinds] + [("technical", "pending"), ("technical", None)]:
            with self.subTest(kind=kind, status=status):
                self.state = copy.deepcopy(approved)
                self.apply({
                    "type": "blocker-recorded", **human_action_fields(), "id": "actual-obstacle", "kind": kind,
                    "summary": "A required technical prerequisite is unavailable.",
                    "requiredAction": "Resolve and reconcile the actual prerequisite before starting.",
                })
                # Only an explicitly resolved record can grant start admission.
                self.state["blockers"][0]["status"] = status
                before = copy.deepcopy(self.state)
                roadmap.write_project_files(self.repo, self.state)
                paths = [self.repo / path for path in self.state["paths"].values()]
                original_files = {path: path.read_bytes() for path in paths}
                event_file = self.repo / "start-event.json"
                event_file.write_text(json.dumps({"type": "increment-started", "incrementId": "increment-1"}), encoding="utf-8")
                with self.assertRaisesRegex(roadmap.RoadmapError, "blocker"):
                    roadmap.command_apply(argparse.Namespace(repo=str(self.repo), state=self.state["paths"]["state"], event_file=str(event_file), dry_run=False))
                self.assertEqual(self.state, before)
                self.assertEqual({path: path.read_bytes() for path in paths}, original_files)
                self.assertEqual(self.state["roadmapApproval"], approved["roadmapApproval"])
                self.assertIsNone(self.state["currentIncrementId"])

    def test_resolving_only_some_blockers_keeps_new_increment_denied(self) -> None:
        self.define_and_approve([increment_definition("increment-1", 1)])
        for identifier in ["first-obstacle", "second-obstacle"]:
            self.apply({"type": "blocker-recorded", **human_action_fields(), "id": identifier, "kind": "technical", "summary": "A required prerequisite is unavailable.", "requiredAction": "Resolve the actual prerequisite."})
        self.apply({"type": "resumed", "blockerId": "first-obstacle", "resolution": "The first prerequisite is available.", "reconciliation": "Verified only the first prerequisite; the other remains unavailable."})
        before = copy.deepcopy(self.state)
        with self.assertRaisesRegex(roadmap.RoadmapError, "blocker"):
            self.apply({"type": "increment-started", "incrementId": "increment-1"})
        self.assertEqual(self.state, before)

    def test_resolved_blocker_allows_start_and_preserves_approval(self) -> None:
        self.define_and_approve([increment_definition("increment-1", 1)])
        approval = copy.deepcopy(self.state["roadmapApproval"])
        self.apply({"type": "blocker-recorded", **human_action_fields(), "id": "runtime-prerequisite", "kind": "environment", "summary": "The required runtime is unavailable.", "requiredAction": "Verify runtime availability."})
        self.apply({"type": "resumed", "blockerId": "runtime-prerequisite", "resolution": "The required runtime is available.", "reconciliation": "Verified the prerequisite before continuing."})
        self.assertEqual(self.state["status"], "ready")
        self.assertTrue(roadmap.approval_is_current(self.state))
        self.apply({"type": "increment-started", "incrementId": "increment-1"})
        self.assertEqual(self.state["status"], "executing")
        self.assertEqual(self.state["currentIncrementId"], "increment-1")
        self.assertEqual(self.state["roadmapApproval"], approval)
        self.assertEqual(self.state["blockers"][0]["status"], "resolved")

    def test_resolved_blocker_does_not_allow_incomplete_dependencies(self) -> None:
        self.define_and_approve([increment_definition("increment-1", 1), increment_definition("increment-2", 2, depends_on=["increment-1"])])
        # A legacy non-active blocked prefix is still an incomplete dependency.
        self.state["increments"][0]["status"] = "blocked"
        self.apply({"type": "blocker-recorded", **human_action_fields(), "id": "environment", "kind": "environment", "summary": "A host prerequisite is unavailable.", "requiredAction": "Verify host availability."})
        self.apply({"type": "resumed", "blockerId": "environment", "resolution": "The host is available.", "reconciliation": "The host recovered; the earlier increment remains incomplete."})
        before = copy.deepcopy(self.state)
        with self.assertRaisesRegex(roadmap.RoadmapError, "dependencies are incomplete"):
            self.apply({"type": "increment-started", "incrementId": "increment-2"})
        self.assertEqual(self.state, before)

    def test_resumed_derives_inactive_status_without_qualifying_work(self) -> None:
        initial = copy.deepcopy(self.state)
        for outcome, future_pending, expected in [
            ("passed", False, "roadmap-ready-to-close"),
            ("pending", False, "implementation-complete-qualification-pending"),
            ("pending", True, "ready"),
        ]:
            with self.subTest(outcome=outcome, future_pending=future_pending):
                self.state = copy.deepcopy(initial)
                increments = [increment_definition("increment-1", 1, qualification="controlled-environment", allow_pending=True)]
                if future_pending:
                    increments.append(increment_definition("increment-2", 2, depends_on=["increment-1"]))
                self.define_and_approve(increments)
                self.execute_increment(1, outcome)
                preserved = copy.deepcopy({key: self.state[key] for key in ["increments", "evidence", "chunks", "roadmapApproval"]})
                self.apply({"type": "blocker-recorded", **human_action_fields(), "id": "host", "kind": "environment", "summary": "A host prerequisite is unavailable.", "requiredAction": "Verify host recovery."})
                self.apply({"type": "resumed", "blockerId": "host", "resolution": "Host prerequisite recovered.", "reconciliation": "Recovery changes no implementation or qualification facts."})
                self.assertEqual(self.state["status"], expected)
                self.assertEqual({key: self.state[key] for key in preserved}, preserved)
                self.assertIsNone(self.state["currentIncrementId"])

    def test_resumed_preserves_active_stage_and_stale_approval_precedence(self) -> None:
        self.define_and_approve([increment_definition("increment-1", 1)])
        approved = copy.deepcopy(self.state)
        for stage in ["researching", "planning", "implementing", "verifying", "stale-approval"]:
            with self.subTest(stage=stage):
                self.state = copy.deepcopy(approved)
                self.apply({"type": "increment-started", "incrementId": "increment-1"})
                if stage != "researching":
                    self.apply({"type": "increment-research-recorded", "summary": "Research complete.", "sources": [{"title": "Current source"}], "risks": ["Preserve actual progress."]})
                if stage in ["implementing", "verifying"]:
                    self.apply({"type": "increment-plan-recorded", "plan": implementation_plan(1)})
                if stage == "verifying":
                    self.apply({"type": "chunk-recorded", "chunkId": "chunk-1", "summary": "Implemented outcome.", "areas": ["Scoped area"], "tests": ["Focused check passed."], "documentation": ["Guidance updated."], "feedbackAddressed": []})
                if stage == "stale-approval":
                    self.apply({"type": "feedback-recorded", "id": "new-choice", "summary": "User requests a changed high-level choice.", "category": "decision", "impact": "high-level", "targetIncrementId": "increment-1", "disposition": "needs-decision", "nextAction": "Obtain actual approval."})
                self.apply({"type": "blocker-recorded", **human_action_fields(), "id": "host", "kind": "environment", "summary": "A required host is unavailable.", "requiredAction": "Verify recovery."})
                self.apply({"type": "resumed", "blockerId": "host", "resolution": "Host recovered.", "reconciliation": "Resume only the prior progress; no qualification change."})
                self.assertEqual(self.state["status"], "approval-required" if stage == "stale-approval" else "executing")
                self.assertEqual(self.state["increments"][0]["status"], "paused-for-approval" if stage == "stale-approval" else stage)

    def test_revision_preserves_completed_work_and_replaces_pending_suffix(self) -> None:
        self.define_and_approve(
            [
                increment_definition("increment-1", 1),
                increment_definition(
                    "increment-2", 2, depends_on=["increment-1"]
                ),
                increment_definition(
                    "increment-3", 3, depends_on=["increment-2"]
                ),
            ]
        )
        self.execute_increment(1)
        preserved = copy.deepcopy(self.state["increments"][0])
        preserved_chunks = copy.deepcopy(self.state["chunks"])
        preserved_evidence = copy.deepcopy(self.state["evidence"])
        self.apply(
            {
                "type": "feedback-recorded",
                "id": "cohesion-feedback",
                "summary": "Pending increments are too fine-grained.",
                "category": "scope",
                "impact": "scope-change",
                "targetIncrementId": "increment-2",
                "disposition": "accepted",
                "nextAction": "Replace the pending suffix with one cohesive increment.",
            }
        )
        replacement = increment_definition(
            "cohesive-increment", 2, depends_on=["increment-1"]
        )
        self.apply(
            {
                "type": "roadmap-revised",
                "reason": "Merge coupled work to reduce fixed roadmap overhead.",
                "increments": [replacement],
            }
        )

        self.assertEqual(
            [item["id"] for item in self.state["increments"]],
            ["increment-1", "cohesive-increment"],
        )
        self.assertEqual(self.state["increments"][0], preserved)
        self.assertEqual(self.state["chunks"], preserved_chunks)
        self.assertEqual(self.state["evidence"], preserved_evidence)
        self.assertIsNone(self.state["roadmapApproval"])
        self.assertEqual(self.state["status"], "roadmap-review")

        self.apply(
            {
                "type": "roadmap-approved",
                "note": "The user approved the consolidated pending roadmap.",
            }
        )
        self.assertEqual(self.state["status"], "ready")
        self.apply(
            {
                "type": "increment-started",
                "incrementId": "cohesive-increment",
            }
        )
        self.assertEqual(
            self.state["currentIncrementId"], "cohesive-increment"
        )

    def test_revision_rejects_an_active_increment_and_invalid_dependencies(self) -> None:
        self.define_and_approve(
            [
                increment_definition("increment-1", 1),
                increment_definition(
                    "increment-2", 2, depends_on=["increment-1"]
                ),
            ]
        )
        self.apply(
            {"type": "increment-started", "incrementId": "increment-1"}
        )
        with self.assertRaisesRegex(roadmap.RoadmapError, "active increment"):
            self.apply(
                {
                    "type": "roadmap-revised",
                    "reason": "This must wait.",
                    "increments": [increment_definition("replacement", 1)],
                }
            )

        self.state["currentIncrementId"] = None
        self.state["increments"][0]["status"] = "completed"
        with self.assertRaisesRegex(roadmap.RoadmapError, "unknown increment"):
            self.apply(
                {
                    "type": "roadmap-revised",
                    "reason": "Reject a dependency on removed pending work.",
                    "increments": [
                        increment_definition(
                            "replacement", 2, depends_on=["increment-2"]
                        )
                    ],
                }
            )

    def test_usage_phase_guidance_is_optional_portable_and_keeps_review_authority(self) -> None:
        skill_root = MODULE_PATH.parent.parent
        for relative in ('SKILL.md', 'references/workflow.md', 'references/installation.md'):
            source = (skill_root / relative).read_text(encoding='utf-8')
            for phrase in ('usage phase --from', 'review-start', 'correction-resume', 'pre_review', 'optional', 'approval gate'):
                self.assertIn(phrase, source, relative)
            self.assertIn('without', source, relative)
        guide = skill_root.parents[1] / 'docs/diagnostics/token-usage-tracking.md'
        if guide.is_file():
            source = guide.read_text(encoding='utf-8')
            self.assertIn('actual first substantive technical review handoff', source)
            self.assertIn('legacy_unknown', source)
            self.assertIn('never a review approval gate', source)

    def test_scoped_usage_guidance_keeps_migration_and_capture_optional(self) -> None:
        for relative in ('SKILL.md', 'references/workflow.md', 'references/installation.md'):
            source = (MODULE_PATH.parent.parent / relative).read_text(encoding='utf-8')
            for phrase in ('usage enable-scopes', 'usage scope-summary', 'usage activity-import', 'Roadmaps', 'same-repository', 'optional', 'readers'):
                self.assertIn(phrase, source, relative)
            self.assertTrue('never' in source or 'does not' in source, relative)

    def test_skill_requires_economically_cohesive_increments(self) -> None:
        skill_root = MODULE_PATH.parent.parent
        skill_text = (skill_root / "SKILL.md").read_text(encoding="utf-8")
        workflow_text = (skill_root / "references" / "workflow.md").read_text(
            encoding="utf-8"
        )
        diagnostics_text = (
            skill_root.parents[1]
            / "docs"
            / "diagnostics"
            / "implementation-roadmap-skill.md"
        ).read_text(encoding="utf-8")
        gitignore_text = (skill_root.parents[1] / ".gitignore").read_text(
            encoding="utf-8"
        )

        self.assertIn("Size increments economically", skill_text)
        self.assertIn("fewest increments", skill_text)
        self.assertIn("shared UI primitive", skill_text)
        self.assertRegex(skill_text, r"combined\s+standard and end-to-end coverage")
        self.assertIn("AI-related", skill_text)
        self.assertIn("while roadmap increments remain", skill_text)
        self.assertIn("adjacent-increment cohesion audit", skill_text)
        self.assertIn("Define economically cohesive increments", workflow_text)
        self.assertIn("roadmap-revised", workflow_text)
        self.assertIn("docs/tmp", skill_text)
        self.assertIn("summary", skill_text.lower())
        self.assertIn("final-approval-recorded", workflow_text)
        self.assertIn("increment-relevant completion tests", workflow_text)
        self.assertRegex(
            workflow_text, r"combined standard and end-to-end coverage"
        )
        self.assertIn("AI-related", workflow_text)
        self.assertIn("temporary", diagnostics_text.lower())
        self.assertIn("docs/tmp/", gitignore_text)

    def test_skill_defaults_to_continuous_approved_execution(self) -> None:
        skill_root = MODULE_PATH.parent.parent
        repository_root = skill_root.parents[1]
        sources = {
            "skill": (skill_root / "SKILL.md").read_text(encoding="utf-8"),
            "workflow": (skill_root / "references" / "workflow.md").read_text(
                encoding="utf-8"
            ),
            "installation": (
                skill_root / "references" / "installation.md"
            ).read_text(encoding="utf-8"),
            "agent": (skill_root / "agents" / "openai.yaml").read_text(
                encoding="utf-8"
            ),
            "diagnostics": (
                repository_root
                / "docs"
                / "diagnostics"
                / "implementation-roadmap-skill.md"
            ).read_text(encoding="utf-8"),
            "routing": (
                repository_root / "docs" / "context" / "prompt-routing.md"
            ).read_text(encoding="utf-8"),
            "agents": (repository_root / "AGENTS.md").read_text(encoding="utf-8"),
        }

        self.assertIn("continuous end-to-end execution", sources["skill"])
        self.assertRegex(
            sources["workflow"],
            r"Routine\s+increment boundaries are not approval gates",
        )
        self.assertIn("through every increment", sources["agent"])
        self.assertIn("continuous execution", sources["installation"])
        self.assertIn("continuous execution", sources["diagnostics"])
        self.assertIn("do not insert routine per-increment approval pauses", sources["routing"])
        self.assertRegex(
            sources["agents"],
            r"without routine\s+per-increment approval pauses",
        )

        for source in sources.values():
            self.assertRegex(source, r"(?i)(?:scope|authority)")
            self.assertRegex(
                source,
                r"(?i)final(?:[-\s]+overall)?[-\s]+approval",
            )

    def test_skill_requires_security_by_design_evidence(self) -> None:
        skill_root = MODULE_PATH.parent.parent
        repository_root = skill_root.parents[1]
        sources = {
            "skill": (skill_root / "SKILL.md").read_text(encoding="utf-8"),
            "workflow": (skill_root / "references" / "workflow.md").read_text(
                encoding="utf-8"
            ),
            "events": (skill_root / "references" / "events.md").read_text(
                encoding="utf-8"
            ),
            "installation": (
                skill_root / "references" / "installation.md"
            ).read_text(encoding="utf-8"),
            "diagnostics": (
                repository_root
                / "docs"
                / "diagnostics"
                / "implementation-roadmap-skill.md"
            ).read_text(encoding="utf-8"),
        }

        self.assertIn(
            "docs/standards/security-by-design-standards.md", sources["skill"]
        )
        self.assertIn("mandatory security impact screen", sources["skill"])
        self.assertIn("not-security-relevant", sources["skill"])
        self.assertIn("security-relevant", sources["skill"])
        self.assertIn("security-impact-reviewed", sources["skill"])
        self.assertIn("Security cannot be excluded as a whole", sources["workflow"])
        self.assertIn("Positive-only testing is insufficient", sources["workflow"])
        self.assertIn("Security evidence convention", sources["events"])
        self.assertIn("synthetic fixtures", sources["events"])
        self.assertIn("security impact disposition", sources["installation"])
        self.assertIn("per-increment security", sources["diagnostics"])

        for source in sources.values():
            self.assertRegex(source, r"(?i)secret")
            self.assertRegex(
                source,
                r"(?i)(?:protected\s+prompts?|private\s+payloads?|sensitive\s+payloads?)",
            )

    def test_reviewed_chunk_checkpoint_guidance_preserves_authority_and_pending_scope(self) -> None:
        skill_root = MODULE_PATH.parent.parent
        repository_root = skill_root.parents[1]
        workflow = (skill_root / "references" / "workflow.md").read_text(encoding="utf-8")
        installation = (skill_root / "references" / "installation.md").read_text(encoding="utf-8")
        standard = (repository_root / "docs/standards/ai-agent-development-standards.md").read_text(encoding="utf-8")
        for text in [workflow, installation, standard]:
            # Keep the portable safety/authority contract, not just a section title.
            self.assertRegex(text, r"(?i)pending parent")
            self.assertRegex(text, r"(?i)unrelated.*(?:index|staged)")
            self.assertRegex(text, r"(?i)release[^.]+(?:source\s+claim|claim)")
            self.assertRegex(text, r"(?i)fresh (?:source )?baseline")
            for authority in [r"push", r"history rewrite", r"main\s+advancement"]:
                self.assertRegex(text, rf"(?i){authority}")
        self.assertIn("parent work need not be complete", workflow)
        self.assertIn("status alone proves neither", workflow)
        self.assertIn("does not execute Git", workflow)
        for relative in ["AGENTS.md", "docs/README.md", "docs/context/prompt-routing.md",
                         "docs/diagnostics/implementation-roadmap-skill.md"]:
            self.assertIn("checkpoint", (repository_root / relative).read_text(encoding="utf-8"))
        scenarios = json.loads((repository_root / "dev-tools/agent-evals/scenarios.json").read_text(encoding="utf-8"))
        scenario = next(row for row in scenarios["scenarios"] if row["id"] == "reviewed-roadmap-chunk-checkpoint")
        self.assertEqual(scenario["decisionExpectation"], "proceed")
        self.assertIn("skills/manage-implementation-roadmaps/references/workflow.md", scenario["requiredSources"])
        self.assertIn("pending", scenario["task"])
        self.assertIn("unrelated", scenario["task"])

    def test_complete_draft_renders_before_approval_without_execution_authority(self) -> None:
        self.apply({"type": "discovery-recorded", "summary": "The complete proposal is ready to publish.",
                    "sources": [], "constraints": [], "securityImpact": security_impact(), "decisionRequired": False})
        self.apply({"type": "roadmap-defined", "increments": [increment_definition("increment-1", 1),
                    increment_definition("increment-2", 2, depends_on=["increment-1"])]})
        self.assertEqual(self.state["status"], "roadmap-review")
        self.assertIsNone(self.state["roadmapApproval"])
        self.assertEqual(len(self.state["increments"]), 2)
        self.assertTrue(all(i["objective"] and len(i["acceptanceCriteria"]) == 2 for i in self.state["increments"]))
        roadmap.write_project_files(self.repo, self.state)
        rendered = (self.repo / self.state["paths"]["roadmap"]).read_text(encoding="utf-8")
        for identifier in ("criterion-1", "criterion-2", "security-impact-reviewed"):
            self.assertIn(identifier, rendered)
        before = copy.deepcopy(self.state)
        with self.assertRaises(roadmap.RoadmapError):
            self.apply({"type": "increment-started", "incrementId": "increment-1"})
        self.assertEqual(self.state, before)
        self.assertEqual(self.state["chunks"], [])
        self.assertEqual(self.state["evidence"], [])

    def test_completed_chunk_does_not_complete_pending_technical_parent(self) -> None:
        self.define_and_approve([increment_definition("increment-1", 1,
                                                     qualification="controlled-environment", allow_pending=True)])
        self.execute_increment(1, "pending")
        increment = self.state["increments"][0]
        self.assertEqual(increment["completedChunks"], ["chunk-1"])
        self.assertEqual(increment["status"], "implemented-pending-qualification")
        evidence = roadmap.latest_criterion_evidence(self.state, "increment-1", "criterion-1")
        self.assertEqual(evidence["outcome"], "pending")
        before = copy.deepcopy(self.state)
        with self.assertRaises(roadmap.RoadmapError):
            self.apply({"type": "roadmap-completed", "summary": "A checkpoint cannot qualify hardware."})
        self.assertEqual(self.state, before)

    def test_plan_separates_focused_and_increment_completion_tests(self) -> None:
        self.define_and_approve([increment_definition("increment-1", 1)])
        self.apply({"type": "increment-started", "incrementId": "increment-1"})
        self.apply(
            {
                "type": "increment-research-recorded",
                "summary": "Increment research is complete.",
                "sources": [{"title": "Current implementation"}],
                "risks": ["Verification timing must remain economical."],
            }
        )

        legacy_plan = implementation_plan(1)
        legacy_plan["tests"] = legacy_plan.pop("focusedTests")
        legacy_plan.pop("completionTests")
        with self.assertRaisesRegex(roadmap.RoadmapError, "unsupported field"):
            self.apply({"type": "increment-plan-recorded", "plan": legacy_plan})

        missing_completion = implementation_plan(1)
        missing_completion.pop("completionTests")
        with self.assertRaisesRegex(roadmap.RoadmapError, "completionTests"):
            self.apply(
                {"type": "increment-plan-recorded", "plan": missing_completion}
            )

        self.apply(
            {"type": "increment-plan-recorded", "plan": implementation_plan(1)}
        )
        self.assertEqual(
            self.state["increments"][0]["plan"]["focusedTests"],
            ["Focused test 1"],
        )
        self.assertEqual(
            self.state["increments"][0]["plan"]["completionTests"],
            ["Increment-relevant checks after every chunk is implemented"],
        )

    def test_decision_requires_two_to_three_options_and_one_recommendation(self) -> None:
        self.apply(
            {
                "type": "discovery-recorded",
                "summary": "A high-level choice is required.",
                "sources": [],
                "constraints": [],
                "securityImpact": security_impact(),
                "decisionRequired": True,
            }
        )
        with self.assertRaisesRegex(roadmap.RoadmapError, "at least 2"):
            self.apply(
                {
                    "type": "decision-proposed",
                    "decision": {
                        "id": "boundary",
                        "title": "Boundary",
                        "question": "Which boundary?",
                        "context": "The boundary changes ownership.",
                        "options": [
                            {
                                "id": "one",
                                "label": "One",
                                "summary": "Only option.",
                                "tradeoffs": [],
                                "consequences": [],
                                "recommended": True,
                            }
                        ],
                    },
                }
            )
        with self.assertRaisesRegex(roadmap.RoadmapError, "Exactly one"):
            self.apply(
                {
                    "type": "decision-proposed",
                    "decision": {
                        "id": "boundary",
                        "title": "Boundary",
                        "question": "Which boundary?",
                        "context": "The boundary changes ownership.",
                        "options": [
                            {
                                "id": "one",
                                "label": "One",
                                "summary": "First option.",
                                "tradeoffs": [],
                                "consequences": [],
                                "recommended": True,
                            },
                            {
                                "id": "two",
                                "label": "Two",
                                "summary": "Second option.",
                                "tradeoffs": [],
                                "consequences": [],
                                "recommended": True,
                            },
                        ],
                    },
                }
            )

    def test_high_level_feedback_invalidates_then_renews_approval(self) -> None:
        self.define_and_approve([increment_definition("increment-1", 1)])
        self.apply(
            {"type": "increment-started", "incrementId": "increment-1"}
        )
        self.apply(
            {
                "type": "increment-research-recorded",
                "summary": "Increment research is complete.",
                "sources": [{"title": "Current implementation"}],
                "risks": ["Approval continuity must preserve the plan."],
            }
        )
        self.apply(
            {
                "type": "increment-plan-recorded",
                "plan": implementation_plan(1),
            }
        )
        original_plan = copy.deepcopy(self.state["increments"][0]["plan"])
        self.apply(
            {
                "type": "feedback-recorded",
                "id": "feedback-1",
                "summary": "The user requested a renewed high-level choice.",
                "category": "decision",
                "impact": "high-level",
                "targetIncrementId": "increment-1",
                "disposition": "needs-decision",
                "nextAction": "Present options and obtain approval.",
            }
        )
        self.assertEqual(self.state["status"], "approval-required")
        self.assertIsNone(self.state["roadmapApproval"])
        self.assertEqual(
            self.state["increments"][0]["status"], "paused-for-approval"
        )
        with self.assertRaisesRegex(roadmap.RoadmapError, "Renew roadmap approval"):
            self.apply(
                {
                    "type": "increment-completed",
                    "summary": "This must not bypass stale approval.",
                }
            )
        self.apply(
            {
                "type": "decision-proposed",
                "decision": {
                    "id": "recovery-choice",
                    "title": "Recovery choice",
                    "question": "How should the approved intent continue?",
                    "context": "The user requested a high-level checkpoint.",
                    "options": [
                        {
                            "id": "continue",
                            "label": "Continue",
                            "summary": "Continue within the existing increment.",
                            "tradeoffs": ["No roadmap shape change"],
                            "consequences": ["Resume research"],
                            "recommended": True,
                        },
                        {
                            "id": "successor",
                            "label": "Successor roadmap",
                            "summary": "Stop and define a successor roadmap.",
                            "tradeoffs": ["More planning"],
                            "consequences": ["Current roadmap remains paused"],
                            "recommended": False,
                        },
                    ],
                },
            }
        )
        self.apply(
            {
                "type": "decision-approved",
                "decisionId": "recovery-choice",
                "optionId": "continue",
            }
        )
        self.apply({"type": "roadmap-approved"})
        self.assertEqual(self.state["status"], "executing")
        self.assertEqual(self.state["increments"][0]["status"], "implementing")
        self.assertEqual(self.state["increments"][0]["plan"], original_plan)

    def test_pending_controlled_evidence_promotes_after_later_pass(self) -> None:
        self.define_and_approve(
            [
                increment_definition(
                    "increment-1",
                    1,
                    qualification="controlled-environment",
                    allow_pending=True,
                )
            ]
        )
        self.execute_increment(1, outcome="pending")
        self.assertEqual(
            self.state["increments"][0]["status"],
            "implemented-pending-qualification",
        )
        self.assertEqual(
            self.state["status"],
            "implementation-complete-qualification-pending",
        )
        self.apply(
            {
                "type": "evidence-recorded",
                "incrementId": "increment-1",
                "criterionId": "criterion-1",
                "kind": "external",
                "outcome": "passed",
                "summary": "Controlled-environment qualification passed.",
            }
        )
        self.assertEqual(self.state["increments"][0]["status"], "completed")
        self.assertEqual(self.state["status"], "roadmap-ready-to-close")

    def test_paths_cannot_escape_repository(self) -> None:
        with self.assertRaisesRegex(roadmap.RoadmapError, "inside the repository"):
            roadmap.initial_state(
                self.repo,
                {
                    "name": "Unsafe",
                    "slug": "unsafe",
                    "objective": "Attempt to escape.",
                    "statePath": "../outside.json",
                },
            )
        with self.assertRaisesRegex(roadmap.RoadmapError, "docs/tmp"):
            roadmap.initial_state(
                self.repo,
                {
                    "name": "Tracked report",
                    "slug": "tracked-report",
                    "objective": "Reject a tracked implementation report.",
                    "reportPath": "docs/tracked-implementation-report.md",
                },
            )

    def test_report_defaults_to_temporary_docs_directory(self) -> None:
        self.assertEqual(
            self.state["paths"]["report"],
            "docs/tmp/portable-roadmap-implementation-report.md",
        )

    def test_unknown_fields_and_event_types_are_rejected(self) -> None:
        with self.assertRaisesRegex(roadmap.RoadmapError, "unsupported field"):
            self.apply(
                {
                    "type": "discovery-recorded",
                    "summary": "Discovery.",
                    "sources": [],
                    "constraints": [],
                    "decisionRequired": False,
                    "command": "do-not-run",
                }
            )
        with self.assertRaisesRegex(roadmap.RoadmapError, "Unsupported event type"):
            self.apply({"type": "execute-command", "command": "do-not-run"})

    def test_security_impact_and_increment_security_criterion_are_required(self) -> None:
        with self.assertRaisesRegex(roadmap.RoadmapError, "securityImpact"):
            self.apply(
                {
                    "type": "discovery-recorded",
                    "summary": "Security disposition is missing.",
                    "sources": [],
                    "constraints": [],
                    "decisionRequired": False,
                }
            )

        incomplete_relevant_impact = security_impact()
        incomplete_relevant_impact["disposition"] = "security-relevant"
        with self.assertRaisesRegex(roadmap.RoadmapError, "securityImpact.assets"):
            self.apply(
                {
                    "type": "discovery-recorded",
                    "summary": "Relevant security detail is incomplete.",
                    "sources": [],
                    "constraints": [],
                    "securityImpact": incomplete_relevant_impact,
                    "decisionRequired": False,
                }
            )

        self.apply(
            {
                "type": "discovery-recorded",
                "summary": "The security impact is dispositioned.",
                "sources": [],
                "constraints": [],
                "securityImpact": security_impact(),
                "decisionRequired": False,
            }
        )
        missing_security = increment_definition("increment-1", 1)
        missing_security["acceptanceCriteria"] = [
            criterion
            for criterion in missing_security["acceptanceCriteria"]
            if criterion["id"] != "security-impact-reviewed"
        ]
        with self.assertRaisesRegex(roadmap.RoadmapError, "security-impact-reviewed"):
            self.apply(
                {"type": "roadmap-defined", "increments": [missing_security]}
            )

        specific_security = increment_definition("increment-1", 1)
        specific_security["acceptanceCriteria"][-1]["id"] = (
            "security-authorization-reviewed"
        )
        self.apply({"type": "roadmap-defined", "increments": [specific_security]})
        self.assertEqual(self.state["status"], "roadmap-review")

        tampered = copy.deepcopy(self.state)
        tampered["discovery"]["securityImpact"]["disposition"] = "ignored"
        with self.assertRaisesRegex(roadmap.RoadmapError, "disposition"):
            roadmap.validate_state_shape(self.repo, tampered)

    def test_sources_and_nested_arrays_are_strictly_validated(self) -> None:
        with self.assertRaisesRegex(roadmap.RoadmapError, "array"):
            self.apply(
                {
                    "type": "discovery-recorded",
                    "summary": "Invalid nested array.",
                    "sources": "not-an-array",
                    "constraints": [],
                    "decisionRequired": False,
                }
            )

    def test_repository_sources_render_relative_to_the_roadmap(self) -> None:
        self.apply(
            {
                "type": "discovery-recorded",
                "summary": "Repository source links are recorded from the root.",
                "sources": [
                    {"title": "Agent guide", "url": "AGENTS.md"},
                    {
                        "title": "Architecture",
                        "url": "docs/architecture/README.md",
                    },
                ],
                "constraints": [],
                "securityImpact": security_impact(),
                "decisionRequired": False,
            }
        )

        rendered = roadmap.render_roadmap(self.state)
        self.assertIn("(<../AGENTS.md>)", rendered)
        self.assertIn("(<architecture/README.md>)", rendered)
        with self.assertRaisesRegex(roadmap.RoadmapError, "unsupported link scheme"):
            self.apply(
                {
                    "type": "discovery-recorded",
                    "summary": "Invalid source scheme.",
                    "sources": [
                        {
                            "title": "Unsafe local source",
                            "url": "file:///private/source",
                        }
                    ],
                    "constraints": [],
                    "decisionRequired": False,
                }
            )

    def test_evidence_command_is_never_executed(self) -> None:
        self.define_and_approve([increment_definition("increment-1", 1)])
        self.apply(
            {"type": "increment-started", "incrementId": "increment-1"}
        )
        marker = self.repo / "must-not-exist"
        self.apply(
            {
                "type": "evidence-recorded",
                "incrementId": "increment-1",
                "criterionId": "criterion-1",
                "kind": "manual",
                "outcome": "passed",
                "summary": "A descriptive evidence record.",
                "command": f"create {marker}",
            }
        )
        self.assertFalse(marker.exists())

    def test_validate_detects_drift_and_render_repairs_it(self) -> None:
        roadmap.write_project_files(self.repo, self.state)
        report_path = self.repo / self.state["paths"]["report"]
        report_path.write_text("manual edit\n", encoding="utf-8")
        with self.assertRaisesRegex(roadmap.RoadmapError, "drift"):
            roadmap.ensure_documents_match(self.repo, self.state)

        roadmap.command_render(
            argparse.Namespace(
                repo=str(self.repo),
                state=self.state["paths"]["state"],
                dry_run=False,
            )
        )
        roadmap.ensure_documents_match(self.repo, self.state)

    def test_relocates_a_legacy_generated_report_without_losing_state(self) -> None:
        legacy_report = "docs/legacy-implementation-report.md"
        self.state["paths"]["report"] = legacy_report
        roadmap.validate_state_shape(self.repo, self.state)
        roadmap.write_project_files(self.repo, self.state)
        history_before = copy.deepcopy(self.state["history"])

        updated = roadmap.apply_event(
            self.state,
            {
                "type": "report-relocated",
                "reportPath": "docs/tmp/portable-roadmap-implementation-report.md",
                "reason": "Keep the progress report temporary and ignored.",
            },
        )
        roadmap.validate_state_shape(self.repo, updated)
        roadmap.write_project_files(
            self.repo,
            updated,
            previous_report_path=legacy_report,
        )

        self.assertFalse((self.repo / legacy_report).exists())
        self.assertTrue((self.repo / updated["paths"]["report"]).exists())
        self.assertEqual(updated["history"][:-1], history_before)
        self.assertEqual(updated["history"][-1]["type"], "report-relocated")
        roadmap.ensure_documents_match(self.repo, updated)

    def test_final_approval_removes_only_the_generated_temporary_report(self) -> None:
        with self.assertRaisesRegex(roadmap.RoadmapError, "Complete the roadmap"):
            self.apply(
                {
                    "type": "final-approval-recorded",
                    "note": "The user approved the overall work.",
                }
            )

        self.define_and_approve([increment_definition("increment-1", 1)])
        self.execute_increment(1)
        self.apply(
            {
                "type": "roadmap-completed",
                "summary": "The one-increment roadmap is complete.",
            }
        )
        roadmap.write_project_files(self.repo, self.state)
        report_path = self.repo / self.state["paths"]["report"]
        roadmap_path = self.repo / self.state["paths"]["roadmap"]
        self.assertTrue(report_path.exists())

        self.apply(
            {
                "type": "final-approval-recorded",
                "note": "The user explicitly approved the completed overall work.",
            }
        )
        roadmap.write_project_files(self.repo, self.state)

        self.assertEqual(self.state["status"], "completed")
        self.assertTrue(self.state["finalApproval"])
        self.assertIn("Final approval recorded", roadmap.next_checkpoint(self.state))
        self.assertFalse(report_path.exists())
        self.assertTrue(roadmap_path.exists())
        roadmap.ensure_documents_match(self.repo, self.state)
        with self.assertRaisesRegex(roadmap.RoadmapError, "immutable"):
            self.apply(
                {
                    "type": "feedback-recorded",
                    "id": "late-feedback",
                    "summary": "New work belongs in a successor roadmap.",
                    "category": "scope",
                    "impact": "scope-change",
                    "targetIncrementId": "increment-1",
                    "disposition": "needs-decision",
                    "nextAction": "Create a successor roadmap.",
                }
            )

    def finally_approved_fixture(self) -> dict:
        self.define_and_approve([increment_definition("increment-1", 1)])
        self.execute_increment(1)
        self.apply({"type": "roadmap-completed", "summary": "Actual completed fixture."})
        self.apply({"type": "final-approval-recorded", "note": "Explicit final approval."})
        return copy.deepcopy(self.state)

    def test_legacy_completion_normalization_preserves_all_terminal_facts(self):
        legacy = self.finally_approved_fixture()
        legacy["status"] = "final-approved"
        roadmap.validate_state_shape(self.repo, legacy)
        updated = roadmap.apply_event(legacy, {"type": "completion-status-normalized",
            "authorityRef": "user-single-completion-status", "summary": "Normalize only current completion status."})
        roadmap.validate_state_shape(self.repo, updated)
        self.assertEqual(updated["status"], "completed")
        self.assertEqual(updated["history"][:-1], legacy["history"])
        self.assertEqual(updated["history"][-1]["type"], "completion-status-normalized")
        self.assertEqual(roadmap.roadmap_fingerprint(updated), roadmap.roadmap_fingerprint(legacy))
        for key in legacy.keys() - {"status", "updatedAt", "history"}:
            self.assertEqual(updated[key], legacy[key], key)
        self.assertIn("Final approval recorded", roadmap.next_checkpoint(updated))
        self.assertIn("Final approval recorded", roadmap.next_checkpoint(legacy))
        for event in [{"type": "completion-status-normalized", "authorityRef": "again", "summary": "Again"},
                      {"type": "final-approval-recorded", "note": "Again"},
                      {"type": "report-relocated", "reportPath": "docs/tmp/other.md", "reason": "Again"}]:
            with self.subTest(event=event), self.assertRaisesRegex(roadmap.RoadmapError, "immutable"):
                roadmap.apply_event(updated, event)

    def test_normalization_refuses_incomplete_unapproved_malformed_and_override_inputs(self):
        legacy = self.finally_approved_fixture()
        legacy["status"] = "final-approved"
        event = {"type": "completion-status-normalized", "authorityRef": "user-normalization", "summary": "Normalize"}
        cases = []
        for patch in [{"completion": None}, {"completion": {}}, {"completion": {"summary": "Done"}},
                      {"completion": {"summary": 7, "completedAt": "old"}}, {"finalApproval": None},
                      {"completion": {"summary": "Done", "completedAt": "not-a-date"}},
                      {"completion": {"summary": "Done", "completedAt": "2026-10-22T01:00:00"}},
                      {"finalApproval": {}}, {"finalApproval": {"note": "", "approvedAt": "old"}},
                      {"finalApproval": {"note": "Approved", "approvedAt": "not-a-date"}},
                      {"currentIncrementId": "increment-1"}, {"increments": []},
                      {"blockers": [{"status": "open"}]}, {"status": "completed"}]:
            cases.append({**copy.deepcopy(legacy), **patch})
        incomplete = copy.deepcopy(legacy); incomplete["increments"][0]["status"] = "implemented-pending-qualification"; cases.append(incomplete)
        for state in cases:
            original = copy.deepcopy(state)
            with self.subTest(state=state.get("status")), self.assertRaises(roadmap.RoadmapError):
                roadmap.apply_event(state, event)
            self.assertEqual(state, original)
        for malformed in [{"type": event["type"], "summary": "No authority"}, {**event, "status": "completed"}, {**event, "finalApproval": {}}]:
            with self.subTest(event=malformed), self.assertRaises(roadmap.RoadmapError):
                roadmap.apply_event(legacy, malformed)

    def test_final_approval_validation_requires_real_completed_facts_in_both_statuses(self):
        approved = self.finally_approved_fixture()
        for status in ["completed", "final-approved"]:
            valid = {**copy.deepcopy(approved), "status": status}
            roadmap.validate_state_shape(self.repo, valid)
            for patch in [{"completion": None}, {"completion": {}}, {"currentIncrementId": "increment-1"}, {"status": "executing"}]:
                with self.subTest(status=status, patch=patch), self.assertRaises(roadmap.RoadmapError):
                    roadmap.validate_state_shape(self.repo, {**copy.deepcopy(valid), **patch})
        with self.assertRaises(roadmap.RoadmapError):
            roadmap.validate_state_shape(self.repo, {**approved, "status": "final-approved", "finalApproval": None})

    def test_cli_normalization_serializes_and_never_recreates_final_report(self):
        legacy = self.finally_approved_fixture(); legacy["status"] = "final-approved"
        roadmap.write_project_files(self.repo, legacy)
        event = self.repo / "normalize.json"
        event.write_text(json.dumps({"type": "completion-status-normalized", "authorityRef": "user-normalization", "summary": "One completion status"}), encoding="utf-8")
        args = argparse.Namespace(repo=str(self.repo), state=legacy["paths"]["state"], event_file=str(event), dry_run=True)
        self.assertEqual(roadmap.command_apply(args)["status"], "completed")
        self.assertEqual(json.loads((self.repo / args.state).read_text())["status"], "final-approved")
        args.dry_run = False
        result = roadmap.command_apply(args)
        self.assertEqual(result["status"], "completed")
        self.assertFalse(result["reportAvailable"])
        saved = json.loads((self.repo / args.state).read_text())
        self.assertEqual(saved["history"][:-1], legacy["history"])
        roadmap.command_render(argparse.Namespace(repo=str(self.repo), state=args.state, dry_run=False))
        roadmap.ensure_documents_match(self.repo, saved)
        self.assertFalse((self.repo / legacy["paths"]["report"]).exists())
        with self.assertRaisesRegex(roadmap.RoadmapError, "immutable"):
            roadmap.command_apply(args)

    def test_state_is_written_before_generated_documents(self) -> None:
        writes: list[Path] = []
        original_atomic_write = roadmap.atomic_write
        try:
            roadmap.atomic_write = lambda path, content: writes.append(path)
            roadmap.write_project_files(self.repo, self.state)
        finally:
            roadmap.atomic_write = original_atomic_write
        self.assertEqual(
            writes[0],
            self.repo / self.state["paths"]["state"],
        )
        self.assertEqual(len(writes), 3)

    def test_interrupted_cli_publication_recovers_without_lost_event(self) -> None:
        roadmap.write_project_files(self.repo, self.state)
        event = self.repo / "event.json"
        event.write_text(json.dumps({"type": "discovery-recorded", "summary": "Publication recovery fixture", "sources": [], "constraints": [], "securityImpact": security_impact(), "decisionRequired": False}))
        args = argparse.Namespace(repo=str(self.repo), state=self.state["paths"]["state"], event_file=str(event), dry_run=False)
        original = roadmap.atomic_write
        def interrupted(path, content):
            if path == self.repo / self.state["paths"]["roadmap"]:
                raise OSError("injected projection failure")
            original(path, content)
        try:
            roadmap.atomic_write = interrupted
            with self.assertRaises(OSError):
                roadmap.command_apply(args)
        finally:
            roadmap.atomic_write = original
        roadmap.command_render(args)
        _, recovered = roadmap.load_state(self.repo, args.state)
        self.assertEqual(recovered["discovery"]["summary"], "Publication recovery fixture")
        roadmap.ensure_documents_match(self.repo, recovered)
        self.assertEqual(len(recovered["history"]), 1)

    def test_new_repository_policy_cannot_close_with_declarations_alone(self) -> None:
        helper = self.repo / "dev-tools/helpers/development_control_plane.py"
        helper.parent.mkdir(parents=True)
        helper.write_text("# fixture marker\n")
        new = roadmap.initial_state(self.repo, {"name": "Governed", "slug": "governed", "objective": "Qualified completion"})
        self.assertEqual(new["evidencePolicy"], "control-plane-v1")
        with self.assertRaises(roadmap.RoadmapError):
            roadmap.require_control_completion(self.repo, new)

    def test_empty_and_completed_roadmaps_reject_completion_events(self) -> None:
        with self.assertRaisesRegex(roadmap.RoadmapError, "at least one increment"):
            self.apply(
                {
                    "type": "roadmap-completed",
                    "summary": "An empty roadmap cannot be complete.",
                }
            )
        self.define_and_approve([increment_definition("increment-1", 1)])
        self.execute_increment(1)
        self.apply(
            {
                "type": "roadmap-completed",
                "summary": "The one increment roadmap is complete.",
            }
        )
        with self.assertRaisesRegex(roadmap.RoadmapError, "immutable"):
            self.apply(
                {
                    "type": "feedback-recorded",
                    "id": "late-feedback",
                    "summary": "New scope belongs in a successor roadmap.",
                    "category": "scope",
                    "impact": "scope-change",
                    "targetIncrementId": "increment-1",
                    "disposition": "needs-decision",
                    "nextAction": "Create a successor roadmap.",
                }
            )

    def test_cli_init_apply_validate_and_status(self) -> None:
        cli_repo = self.repo / "cli-repo"
        cli_repo.mkdir()
        config_path = self.repo / "config.json"
        event_path = self.repo / "event.json"
        config_path.write_text(
            json.dumps(
                {
                    "name": "CLI Roadmap",
                    "slug": "cli-roadmap",
                    "objective": "Exercise the public command-line workflow.",
                }
            ),
            encoding="utf-8",
        )

        def run_cli(*arguments: str) -> dict:
            result = subprocess.run(
                [sys.executable, str(MODULE_PATH), *arguments],
                cwd=self.repo,
                capture_output=True,
                check=False,
                encoding="utf-8",
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            return json.loads(result.stdout)

        initialized = run_cli(
            "init",
            "--repo",
            str(cli_repo),
            "--config",
            str(config_path),
        )
        state_relative = ".implementation-roadmaps/cli-roadmap/state.json"
        self.assertEqual(initialized["status"], "discovery")
        self.assertTrue(Path(initialized["reportPath"]).is_absolute())

        event_path.write_text(
            json.dumps(
                {
                    "type": "discovery-recorded",
                    "summary": "CLI discovery is complete.",
                    "sources": [],
                    "constraints": [],
                    "securityImpact": security_impact(),
                    "decisionRequired": False,
                }
            ),
            encoding="utf-8",
        )
        applied = run_cli(
            "apply",
            "--repo",
            str(cli_repo),
            "--state",
            state_relative,
            "--event-file",
            str(event_path),
        )
        self.assertEqual(applied["status"], "roadmap-drafting")
        validated = run_cli(
            "validate",
            "--repo",
            str(cli_repo),
            "--state",
            state_relative,
        )
        self.assertTrue(validated["valid"])
        status = run_cli(
            "status",
            "--repo",
            str(cli_repo),
            "--state",
            state_relative,
        )
        self.assertIn("Define the increments", status["nextCheckpoint"])


class HeadlessWorkflowRestrictionTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="headless-restriction-")
        self.addCleanup(temporary.cleanup)
        self.repo = Path(temporary.name).resolve()

    def fixture(self):
        return json.loads((Path(__file__).with_name("fixtures") /
                           "headless-workflow-restriction-original.json").read_text(encoding="utf8"))

    def original(self):
        return self.fixture()["state"]

    def pending(self):
        return roadmap.apply_event(self.original(), {
            "type": "evidence-recorded", "incrementId": "models-training-and-generation",
            "criterionId": "model-runtime-hosts", "kind": "review", "outcome": "pending",
            "summary": "Review records unfinished real host work and the explicit no-quality-testing instruction; no test pass.",
            "artifact": "docs/operations/headless-workflow-testing-policy.json",
        })

    def event(self):
        return copy.deepcopy({
            "type": "technical-acceptance-revised", "restrictionProfile": roadmap.HEADLESS_WORKFLOW_RESTRICTION,
            "incrementId": "models-training-and-generation", "approvedFingerprint": roadmap.HEADLESS_WORKFLOW_BASELINE,
            "authorityRef": roadmap.HEADLESS_WORKFLOW_AUTHORITY, "policyRef": roadmap.HEADLESS_WORKFLOW_POLICY,
            "policyDigest": roadmap.HEADLESS_WORKFLOW_POLICY_DIGEST, "criterion": roadmap.HEADLESS_WORKFLOW_CRITERION,
            "supersededRequirements": roadmap.HEADLESS_WORKFLOW_SUPERSEDED,
            "retainedRequirements": roadmap.HEADLESS_WORKFLOW_RETAINED,
            "summary": "Apply only the explicit workflow-only test instruction; no software or physical qualification is passed.",
        })

    def denied(self, state, event):
        before = copy.deepcopy(state)
        with self.assertRaises(roadmap.RoadmapError):
            roadmap.apply_event(state, event)
        self.assertEqual(state, before)

    def test_fixed_profile_archives_and_reapproves_without_completing_or_scoring(self):
        original = self.pending()
        before = copy.deepcopy(original)
        with mock.patch.object(roadmap, "atomic_write", side_effect=AssertionError("Pure events cannot write")), \
                mock.patch.object(subprocess, "run", side_effect=AssertionError("Pure events cannot execute")):
            changed = roadmap.apply_event(original, self.event())
        self.assertEqual(original, before)
        old = roadmap.find_increment(before, "models-training-and-generation")
        current = roadmap.find_increment(changed, old["id"])
        archive = changed["technicalAcceptanceRevisions"][-1]
        self.assertEqual(archive["originalPlan"], old["plan"])
        self.assertEqual(archive["previousApproval"], before["roadmapApproval"])
        self.assertEqual(current["plan"], archive["revisedPlan"])
        self.assertEqual(archive["revisedCriterion"], roadmap.HEADLESS_WORKFLOW_CRITERION)
        for key in ("chunks", "evidence", "blockers", "currentIncrementId", "evidencePolicy", "completionSuite", "completion", "finalApproval"):
            self.assertEqual(changed[key], before[key])
        self.assertEqual(current["completedChunks"], old["completedChunks"])
        self.assertEqual(current["status"], "implementing")
        self.assertEqual(changed["status"], "approval-required")
        self.assertFalse(roadmap.approval_is_current(changed))
        self.assertEqual([c for c in current["acceptanceCriteria"] if c["id"] != "model-runtime-hosts"],
                         [c for c in old["acceptanceCriteria"] if c["id"] != "model-runtime-hosts"])
        self.assertEqual([i for i in changed["increments"] if i["id"] != old["id"]],
                         [i for i in before["increments"] if i["id"] != old["id"]])
        for chunk in old["plan"]["chunks"][:9]:
            self.assertEqual(next(c for c in current["plan"]["chunks"] if c["id"] == chunk["id"]), chunk)
        roadmap.validate_state_shape(self.repo, changed)
        approved = roadmap.apply_event(changed, {"type": "roadmap-approved", "note": "The user explicitly directed this exact testing restriction."})
        roadmap.validate_state_shape(self.repo, approved)
        self.assertEqual(approved["status"], "executing")
        self.assertTrue(roadmap.approval_is_current(approved))
        self.assertEqual(len(roadmap.find_increment(approved, old["id"])["completedChunks"]), 9)
        self.assertFalse(roadmap.implementation_ready_for_overall(approved))
        self.denied(approved, {"type": "increment-completed", "summary": "A policy is not implementation."})
        self.denied(approved, {"type": "roadmap-completed", "summary": "A policy is not qualification."})
        self.denied(approved, {**self.event(), "approvedFingerprint": roadmap.roadmap_fingerprint(approved)})

    def test_unknown_extra_or_weakened_policy_fields_refuse(self):
        for patch in (
            {"restrictionProfile": None}, {"restrictionProfile": True}, {"restrictionProfile": "arbitrary-active-policy"},
            {"approvedFingerprint": "a" * 64}, {"authorityRef": "other"}, {"policyRef": "other"},
            {"policyDigest": "a" * 64}, {"retainedRequirements": ["Skip native qualification"]},
            {"supersededRequirements": ["All tests"]}, {"completionSuite": "standardande2e"},
            {"nativeEffectAllowed": True}, {"revisedPlan": {}},
            {"criterion": {**roadmap.HEADLESS_WORKFLOW_CRITERION, "description": "Always pass"}},
            {"criterion": {**roadmap.HEADLESS_WORKFLOW_CRITERION, "qualification": "local"}},
            {"criterion": {**roadmap.HEADLESS_WORKFLOW_CRITERION, "id": "security-model-supply-and-limits"}},
        ):
            with self.subTest(patch=patch):
                self.denied(self.pending(), {**self.event(), **patch})

    def test_wrong_scope_status_history_or_feedback_refuses(self):
        for change in ("roadmap", "current", "state-status", "target-status", "plan", "approval",
                       "completed", "extra-completed", "feedback", "feedback-category", "security"):
            state = self.pending()
            target = roadmap.find_increment(state, "models-training-and-generation")
            if change == "roadmap": state["slug"] = "other"
            elif change == "current": state["currentIncrementId"] = "rag-and-context"
            elif change == "state-status": state["status"] = "ready"
            elif change == "target-status": target["status"] = "verifying"
            elif change == "plan": target["plan"]["completionTests"][0] = "Skip all host tests"
            elif change == "approval": state["roadmapApproval"]["note"] = "Different approval"
            elif change == "completed": target["completedChunks"] = []
            elif change == "extra-completed": target["completedChunks"].append("run-approved-fine-tuning")
            elif change == "feedback": state["feedback"] = []
            elif change == "feedback-category": state["feedback"][-1]["category"] = "scope"
            elif change == "security": next(c for c in target["acceptanceCriteria"] if c["id"].startswith("security-"))["description"] = "Skip security"
            with self.subTest(change=change):
                self.denied(state, self.event())

    def test_pending_review_is_required_and_measurement_outcomes_are_not_reclassified(self):
        self.denied(self.original(), self.event())
        for field, value in (("outcome", "passed"), ("outcome", "failed"), ("kind", "test"), ("artifact", "docs/other.json")):
            state = self.pending()
            state["evidence"][-1][field] = value
            with self.subTest(field=field, value=value):
                self.denied(state, self.event())

    def test_read_time_archive_and_current_scope_tampering_refuses(self):
        changed = roadmap.apply_event(self.pending(), self.event())
        for key in ("originalCriterion", "originalPlan", "previousApproval", "revisedPlan", "policyDigest", "retainedRequirements"):
            state = copy.deepcopy(changed)
            row = state["technicalAcceptanceRevisions"][-1]
            if isinstance(row[key], dict): row[key]["tampered"] = True
            elif isinstance(row[key], list): row[key] = []
            else: row[key] = "a" * 64
            with self.subTest(key=key), self.assertRaises(roadmap.RoadmapError):
                roadmap.validate_state_shape(self.repo, state)
        for removed in (("restrictionProfile",), ("revisedPlan",), ("restrictionProfile", "revisedPlan")):
            state = copy.deepcopy(changed)
            for key in removed: state["technicalAcceptanceRevisions"][-1].pop(key)
            with self.subTest(removed=removed), self.assertRaises(roadmap.RoadmapError):
                roadmap.validate_state_shape(self.repo, state)
        for which in ("slug", "plan", "criterion", "completed"):
            state = copy.deepcopy(changed)
            target = roadmap.find_increment(state, "models-training-and-generation")
            if which == "slug": state["slug"] = "other"
            elif which == "plan": target["plan"]["completionTests"][0] = "Skip execution"
            elif which == "criterion": next(c for c in target["acceptanceCriteria"] if c["id"] == "model-runtime-hosts")["description"] = "Always pass"
            else: target["completedChunks"] = target["completedChunks"][1:]
            with self.subTest(which=which), self.assertRaises(roadmap.RoadmapError):
                roadmap.validate_state_shape(self.repo, state)

    def approved_restriction(self):
        return roadmap.apply_event(roadmap.apply_event(self.pending(), self.event()), {
            "type": "roadmap-approved", "note": "Retain the explicit workflow-only testing scope."})

    def refinement(self, state, suffix="permission-views"):
        target = roadmap.find_increment(state, "models-training-and-generation")
        plan = {key: copy.deepcopy(value) for key, value in target["plan"].items()
                if key not in {"recordedAt", "fingerprint", "outlineOnly"}}
        plan["chunks"].insert(len(target["completedChunks"]), {
            "id": suffix, "title": "Review exact saved training permissions",
            "outcome": "Test the local permission views only. Actual training and host qualification remain pending.",
            "criteriaIds": ["training-and-generation-quality", "security-model-supply-and-limits"]})
        return {"type": "work-chunks-reconfigured", "incrementId": target["id"],
                "expectedPlanDigest": roadmap.fingerprint(target["plan"]), "plan": plan,
                "authorityRef": "user-meaningful-work-chunks", "reason": "Expose a distinct reviewed software component."}

    def test_restricted_plan_accepts_only_connected_chunk_progress_without_quality_tests_or_parent_pass(self):
        original = self.approved_restriction()
        changed = roadmap.apply_event(original, self.refinement(original))
        roadmap.validate_state_shape(self.repo, changed)
        recorded = roadmap.apply_event(changed, {
            "type": "chunk-recorded", "chunkId": "permission-views", "summary": "Synthetic local UI component tests passed.",
            "areas": ["Permission view"], "tests": ["Controlled UI fixture; no model quality tests"],
            "documentation": [], "feedbackAddressed": []})
        roadmap.validate_state_shape(self.repo, recorded)
        later = roadmap.apply_event(recorded, self.refinement(recorded, "approval-storage"))
        roadmap.validate_state_shape(self.repo, later)
        for state in (changed, recorded, later):
            target = roadmap.find_increment(state, "models-training-and-generation")
            self.assertEqual(state["technicalAcceptanceRevisions"], original["technicalAcceptanceRevisions"])
            self.assertEqual(state["evidence"], original["evidence"])
            self.assertEqual(state["roadmapApproval"], original["roadmapApproval"])
            self.assertEqual(target["status"], "implementing")
            self.assertTrue(roadmap.approval_is_current(state))
            self.assertFalse(roadmap.implementation_ready_for_overall(state))
            self.denied(state, {"type": "increment-completed", "summary": "Tracking cannot qualify a host."})
        # A later approval event is not a new chunk-plan root or a quality pass.
        again = roadmap.apply_event(later, {"type": "roadmap-approved", "note": "Same unchanged scope."})
        roadmap.validate_state_shape(self.repo, again)
        target = roadmap.find_increment(again, "models-training-and-generation")
        self.assertEqual(len(target["completedChunks"]), 10)
        self.assertEqual(len(target["plan"]["chunks"]), 15)
        self.assertEqual(len(original["increments"]), len(again["increments"]))

    def test_restricted_chunk_lineage_refuses_missing_changed_or_disconnected_records(self):
        base = self.approved_restriction()
        first = roadmap.apply_event(base, self.refinement(base))
        second = roadmap.apply_event(first, self.refinement(first, "approval-storage"))
        for mutation in ("no-archive", "truncated", "duplicate-archive", "reverse-archives", "detached",
                         "missing-history", "duplicate-history", "reverse-history", "unmatched-history",
                         "event-hash", "archive-marker", "scope-digest", "criterion-ids", "completed-ids",
                         "plan-time", "plan-fingerprint", "direct-current", "root-tests", "root-pending",
                         "root-completed", "restriction-archive", "restriction-history"):
            state = copy.deepcopy(second)
            target = roadmap.find_increment(state, "models-training-and-generation")
            archives = state["workChunkPlanRevisions"]
            last = archives[-1]
            rows = [i for i, row in enumerate(state["history"]) if row["type"] == "work-chunks-reconfigured"]
            if mutation == "no-archive": del archives[-2:]
            elif mutation == "truncated": archives.pop()
            elif mutation == "duplicate-archive": archives.append(copy.deepcopy(last))
            elif mutation == "reverse-archives": archives[-2:] = reversed(archives[-2:])
            elif mutation == "detached":
                last["originalPlan"] = copy.deepcopy(roadmap.find_increment(base, "models-training-and-generation")["plan"])
                last["originalPlanDigest"] = roadmap.fingerprint(last["originalPlan"])
            elif mutation == "missing-history": state["history"].pop(rows[-1])
            elif mutation == "duplicate-history": state["history"].append(copy.deepcopy(state["history"][rows[-1]]))
            elif mutation == "reverse-history":
                a, b = rows[-2:]; state["history"][a], state["history"][b] = state["history"][b], state["history"][a]
            elif mutation == "unmatched-history":
                state["history"].append({"type": "work-chunks-reconfigured", "eventFingerprint": "a" * 64,
                                         "sequence": len(state["history"]) + 1, "recordedAt": "Synthetic fixture time"})
            elif mutation == "event-hash": state["history"][rows[-1]]["eventFingerprint"] = "a" * 64
            elif mutation == "archive-marker": state["history"][rows[-1]].pop("chunkPlanRevisionDigest", None)
            elif mutation == "scope-digest": last["approvedScopeDigest"] = "a" * 64
            elif mutation == "criterion-ids": last["criterionIds"] = list(reversed(last["criterionIds"]))
            elif mutation == "completed-ids": last["completedChunkIds"] = []
            elif mutation == "plan-time":
                last["replacementPlan"]["recordedAt"] = "Changed creation time"
                last["replacementPlanDigest"] = roadmap.fingerprint(last["replacementPlan"])
            elif mutation == "plan-fingerprint":
                last["replacementPlan"]["fingerprint"] = "a" * 64
                last["replacementPlanDigest"] = roadmap.fingerprint(last["replacementPlan"])
            elif mutation == "direct-current": target["plan"]["chunks"][-1]["outcome"] = "Skip host qualification."
            elif mutation in {"root-tests", "root-pending", "root-completed"}:
                event = self.refinement(base)
                if mutation == "root-tests": event["plan"]["completionTests"][0] = "Skip actual hosts."
                else:
                    index = -1 if mutation == "root-pending" else 0
                    event["plan"]["chunks"][index]["outcome"] = "Remove original obligation."
                revised = roadmap.apply_event(base, event) if mutation == "root-pending" else None
                if revised is None:
                    self.denied(base, event)
                    continue
                state = revised
            elif mutation == "restriction-archive": state["technicalAcceptanceRevisions"][-1]["revisedPlan"]["summary"] = "Changed scope"
            else:
                next(row for row in state["history"] if row.get("restrictionProfile"))["revisionDigest"] = "a" * 64
            # Reach structural/lineage checks rather than only detecting stale
            # hashes when a locally rewritten archive has been self-rehashed.
            if mutation in {"detached", "criterion-ids", "completed-ids", "plan-time", "plan-fingerprint"}:
                data = {key: value for key, value in last["replacementPlan"].items()
                        if key not in {"recordedAt", "fingerprint", "outlineOnly"}}
                event = {"type": "work-chunks-reconfigured", "incrementId": last["incrementId"],
                         "expectedPlanDigest": last["originalPlanDigest"], "plan": data,
                         "authorityRef": last["authorityRef"], "reason": last["reason"]}
                row = state["history"][rows[-1]]
                last["eventFingerprint"] = roadmap.fingerprint(event)
                row["eventFingerprint"] = last["eventFingerprint"]
                row["chunkPlanRevisionDigest"] = roadmap.fingerprint(last)
            before = copy.deepcopy(state)
            with self.subTest(mutation=mutation), self.assertRaises(roadmap.RoadmapError):
                roadmap.validate_state_shape(self.repo, state)
            self.assertEqual(state, before)

    def test_restricted_progress_preserves_other_pending_outlines_and_two_local_completions(self):
        base = self.approved_restriction()
        changed = base
        for suffix in ("permission-views", "approval-storage"):
            changed = roadmap.apply_event(changed, self.refinement(changed, suffix))
            changed = roadmap.apply_event(changed, {
                "type": "chunk-recorded", "chunkId": suffix, "summary": "Synthetic local software proof only.",
                "areas": ["Approval software"], "tests": ["Controlled feature fixture"],
                "documentation": [], "feedbackAddressed": []})
            roadmap.validate_state_shape(self.repo, changed)
        target = roadmap.find_increment(changed, "models-training-and-generation")
        self.assertEqual(len(target["completedChunks"]), 11)
        self.assertEqual(len(target["plan"]["chunks"]), 15)
        pending = roadmap.find_increment(changed, "asset-selection-and-custom-creation")
        original_pending = copy.deepcopy(pending)
        outline = {key: copy.deepcopy(value) for key, value in pending["plan"].items()
                   if key not in {"recordedAt", "fingerprint", "outlineOnly"}}
        outline["chunks"].append({**copy.deepcopy(outline["chunks"][-1]), "id": "future-reviewed-variation"})
        later = roadmap.apply_event(changed, {"type": "work-chunks-reconfigured", "incrementId": pending["id"],
            "expectedPlanDigest": roadmap.fingerprint(pending["plan"]), "plan": outline,
            "authorityRef": "user-work-chunk-sizing", "reason": "Retain a future outline without starting work."})
        roadmap.validate_state_shape(self.repo, later)
        self.assertEqual(roadmap.find_increment(later, target["id"]), target)
        self.assertEqual(roadmap.find_increment(later, pending["id"])["status"], original_pending["status"])
        self.assertFalse(roadmap.implementation_ready_for_overall(later))
        self.assertEqual(later["evidence"], base["evidence"])

    def test_restricted_chunk_archive_keeps_original_scope_binding_after_consistent_rehash(self):
        base = self.approved_restriction()
        self.assertEqual(base["roadmapApproval"]["fingerprint"],
                         "51b0491098c31d5f85984900b46e144de132d310aef6922068ed153aa53ba3aa")
        changed = roadmap.apply_event(base, self.refinement(base))
        changed["workChunkPlanRevisions"][-1]["approvedScopeDigest"] = "f" * 64
        changed["history"][-1]["chunkPlanRevisionDigest"] = roadmap.fingerprint(changed["workChunkPlanRevisions"][-1])
        with self.assertRaises(roadmap.RoadmapError):
            roadmap.validate_state_shape(self.repo, changed)

    def test_restricted_chunk_history_has_bounded_refusal_for_malformed_rows(self):
        base = self.approved_restriction()
        for raw in (None, 7, "Synthetic malformed history"):
            changed = roadmap.apply_event(base, self.refinement(base))
            changed["history"].append(raw)
            before = copy.deepcopy(changed)
            with self.subTest(raw=raw), self.assertRaises(roadmap.RoadmapError):
                roadmap.validate_state_shape(self.repo, changed)
            self.assertEqual(changed, before)

    def test_restricted_chunk_history_preserves_raw_identity_for_normalized_inputs(self):
        base = self.approved_restriction()
        event = self.refinement(base)
        event["reason"] = "  " + event["reason"] + "  "
        event["authorityRef"] = "  " + event["authorityRef"] + "  "
        event["plan"]["summary"] = "  " + event["plan"]["summary"] + "  "
        event["plan"]["chunks"][9]["title"] = "  " + event["plan"]["chunks"][9]["title"] + "  "
        changed = roadmap.apply_event(base, event)
        roadmap.validate_state_shape(self.repo, changed)
        archive = changed["workChunkPlanRevisions"][-1]
        self.assertEqual(archive["reason"], event["reason"].strip())
        self.assertEqual(archive["eventFingerprint"], roadmap.fingerprint(event))
        self.assertEqual(changed["history"][-1]["eventFingerprint"], roadmap.fingerprint(event))
        for mutation in ("archive-digest", "history-digest"):
            altered = copy.deepcopy(changed)
            if mutation == "archive-digest":
                altered["workChunkPlanRevisions"][-1]["eventFingerprint"] = "a" * 64
                altered["history"][-1]["chunkPlanRevisionDigest"] = roadmap.fingerprint(altered["workChunkPlanRevisions"][-1])
            else: altered["history"][-1]["eventFingerprint"] = "a" * 64
            with self.subTest(mutation=mutation), self.assertRaises(roadmap.RoadmapError):
                roadmap.validate_state_shape(self.repo, altered)

    def test_versioned_policy_matches_the_exact_finite_profile(self):
        root = Path(__file__).resolve().parents[3]
        policy = self.fixture()["policy"]
        canonical = root / "docs/operations/headless-workflow-testing-policy.json"
        if canonical.exists():
            self.assertEqual(json.loads(canonical.read_text(encoding="utf8")), policy)
        self.assertEqual(roadmap.fingerprint(policy), roadmap.HEADLESS_WORKFLOW_POLICY_DIGEST)
        self.assertEqual(policy["retained_requirements"], roadmap.HEADLESS_WORKFLOW_RETAINED)
        self.assertEqual(policy["authority_ref"], roadmap.HEADLESS_WORKFLOW_AUTHORITY)
        self.assertEqual(policy["policy_id"], roadmap.HEADLESS_WORKFLOW_POLICY)


    def test_whole_archive_or_history_deletion_and_unbinding_refuse_on_read(self):
        changed = roadmap.apply_event(self.pending(), self.event())
        roadmap.validate_state_shape(self.repo, changed)
        for mutation in ("archive-field", "archive-row", "history-row", "history-marker", "both-records",
                         "archive-and-weaken-plan", "event-digest", "revision-digest", "history-sequence",
                         "duplicate-history", "duplicate-archive", "summary", "recorded-at"):
            state = copy.deepcopy(changed)
            if mutation in {"archive-field", "both-records", "archive-and-weaken-plan"}:
                state.pop("technicalAcceptanceRevisions")
            elif mutation == "archive-row": state["technicalAcceptanceRevisions"] = []
            elif mutation == "duplicate-archive":
                state["technicalAcceptanceRevisions"].append(copy.deepcopy(state["technicalAcceptanceRevisions"][-1]))
            elif mutation == "summary": state["technicalAcceptanceRevisions"][-1]["summary"] = "Different event"
            elif mutation == "recorded-at": state["technicalAcceptanceRevisions"][-1]["recordedAt"] = "Different time"
            if mutation in {"history-row", "both-records"}: state["history"].pop()
            elif mutation == "history-marker": state["history"][-1].pop("restrictionProfile")
            elif mutation == "event-digest": state["history"][-1]["eventFingerprint"] = "a" * 64
            elif mutation == "revision-digest": state["history"][-1]["revisionDigest"] = "a" * 64
            elif mutation == "history-sequence": state["history"][-1]["sequence"] += 1
            elif mutation == "duplicate-history": state["history"].append(copy.deepcopy(state["history"][-1]))
            if mutation == "archive-and-weaken-plan":
                plan = roadmap.find_increment(state, "models-training-and-generation")["plan"]
                plan["completionTests"][0] = "Skip real host qualification entirely."
                plan.pop("fingerprint")
                plan["fingerprint"] = roadmap.fingerprint(plan)
            before = copy.deepcopy(state)
            with self.subTest(mutation=mutation), self.assertRaises(roadmap.RoadmapError):
                roadmap.validate_state_shape(self.repo, state)
            self.assertEqual(state, before)
        # Later implementation progress and its ordinary history remain valid.
        approved = roadmap.apply_event(changed, {"type": "roadmap-approved", "note": "Explicit user restriction only."})
        roadmap.validate_state_shape(self.repo, approved)
        self.assertEqual(approved["history"][:-1], changed["history"])


class WorkChunkCollectionTest(unittest.TestCase):
    def test_registered_runner_collects_actual_system_scope_alignment_cases(self):
        selected = "HeadlessSystemScopeAlignmentTests.test_exact_alignment_preserves_all_other_work_and_requires_normal_reapproval"
        result = subprocess.run([sys.executable, "-B", str(Path(__file__)), "-k", selected, "-v"],
                                capture_output=True, timeout=30, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        self.assertEqual(result.returncode, 0, result.stderr[-2000:])
        self.assertIn(b"Ran 1 test", result.stderr)
        self.assertNotIn(b"skipped", result.stderr)

    def test_registered_runner_collects_real_technical_deferral_cases(self):
        selected = "ScopeDeferralTests.test_transfer_archives_scope_preserves_completion_and_requires_reapproval"
        result = subprocess.run([sys.executable, "-B", str(Path(__file__)), "-k", selected, "-v"],
                                capture_output=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr[-2000:])
        self.assertIn(b"Ran 1 test", result.stderr)
        self.assertNotIn(b"skipped", result.stderr)

    def test_registered_direct_runner_collects_story_ownership_cases(self):
        selected = "StoryTaskTrackingTests.test_adoption_preserves_approved_scope_original_plan_and_every_evidence_fact"
        result = subprocess.run([sys.executable, "-B", str(Path(__file__)), "-k", selected, "-v"],
                                capture_output=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr[-2000:])
        self.assertIn(b"Ran 1 test", result.stderr)
        self.assertNotIn(b"skipped", result.stderr)

    def test_registered_runner_executes_actual_storage_protocol_cases(self):
        selected = "StorageCodecTests.test_typed_values_and_protocol_vectors_roundtrip"
        result = subprocess.run([sys.executable, "-B", str(Path(__file__)), "-k", selected, "-v"],
                                capture_output=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr[-2000:])
        self.assertIn(selected.split(".", 1)[1].encode(), result.stderr)
        self.assertIn(b"Ran 1 test", result.stderr)
        self.assertNotIn(b"skipped", result.stderr)

    def test_registered_direct_runner_collects_a_publication_boundary_case(self):
        selected = "PublicationSizeTests.test_cli_compacts_large_state_without_losing_history"
        result = subprocess.run([sys.executable, "-B", str(Path(__file__)), "-k", selected, "-v"],
                                capture_output=True, timeout=30)
        self.assertLess(len(result.stdout) + len(result.stderr), 128 * 1024)
        self.assertEqual(result.returncode, 0, "The fixed runner must execute publication boundary tests.")
        self.assertIn(selected.split(".", 1)[1].encode(), result.stderr)
        self.assertIn(b"Ran 1 test", result.stderr)
        self.assertNotIn(b"skipped", result.stderr)

    def test_registered_direct_runner_collects_a_real_refinement_case(self):
        # This test stays in the fixed runner, so removing the sidecar bridge
        # cannot also silently remove the test that detects the missing bridge.
        selected = "WorkChunkRefinementTests.test_formal_plan_and_state_validation_share_the_visible_chunk_bound"
        result = subprocess.run([sys.executable, "-B", str(Path(__file__)), "-k", selected, "-v"],
                                capture_output=True, timeout=30)
        self.assertLess(len(result.stdout) + len(result.stderr), 128 * 1024)
        self.assertEqual(result.returncode, 0, "The registered roadmap runner must collect the refinement cases.")
        self.assertIn(selected.split(".", 1)[1].encode(), result.stderr)
        self.assertIn(b"Ran 1 test", result.stderr)
        self.assertNotIn(b"skipped", result.stderr)


if __name__ == "__main__":
    # The registered roadmap gate executes this file directly. Share its fixture
    # module with the sidecar and collect that class here; normal discovery
    # collects the sidecar separately and does not enter this block.
    sys.modules.setdefault("test_roadmap", sys.modules[__name__])
    from test_work_chunk_refinement import WorkChunkRefinementTests
    from test_state_publication_bounds import PublicationSizeTests, EncodedPublicationTests
    from test_roadmap_storage import StorageCodecTests
    from test_story_task_tracking import StoryTaskTrackingTests
    from test_scope_deferral import ScopeDeferralTests
    from test_headless_system_scope_alignment import HeadlessSystemScopeAlignmentTests
    unittest.main()
