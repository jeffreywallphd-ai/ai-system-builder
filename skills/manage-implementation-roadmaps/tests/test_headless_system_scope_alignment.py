"""The fixed user-authorized RAG clarification is not a generic policy waiver."""
import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

import test_roadmap as fixtures

a = fixtures.roadmap
HERE = Path(__file__).resolve().parent


class HeadlessSystemScopeAlignmentTests(unittest.TestCase):
    def setUp(self):
        self.module = a.system_scope_alignment_module()
        self.policy = self.module.policy(vars(a))
        fixture = json.loads((HERE / "fixtures/headless-existing-rag-scope-original.json").read_text(encoding="utf-8"))
        self.state = copy.deepcopy(fixture["scope"])
        self.state["discovery"] = {"securityImpact": self.state.pop("securityImpact")}
        for decision in self.state["decisions"]:
            decision.update(status="approved", approvedFingerprint=decision["proposalFingerprint"])
        for i in self.state["increments"]:
            i.update(status="completed" if i["number"] < 9 else "pending", plan=None, completedChunks=[])
        self.state["increments"][8] = fixture["increment"]
        self.state.update(slug="headless-skills-ui-takeover", status="executing", currentIncrementId="compose-build-test-publish",
                          roadmapApproval=fixture["approval"], chunks=fixture["completedTasks"], evidence=[], feedback=[], blockers=[],
                          history=[], technicalAcceptanceRevisions=[], finalApproval=None,
                          storyTaskTracking={"schemaVersion": 1, "revisions": [fixture["tracking"]]})
        self.assertEqual(a.roadmap_fingerprint(self.state), self.policy["approvedScopeDigest"])

    def event(self):
        p = self.policy
        return {"type": "technical-acceptance-revised", "restrictionProfile": self.module.PROFILE,
                "incrementId": p["incrementId"], "approvedFingerprint": p["approvedScopeDigest"],
                "authorityRef": p["authorityRef"], "policyRef": p["policyRef"], "policyDigest": self.module.POLICY_DIGEST,
                "criterion": copy.deepcopy(p["revisedCriterion"]),
                "supersededRequirements": p["supersededRequirements"], "retainedRequirements": p["retainedRequirements"],
                "summary": "Apply the exact user-approved separate existing-RAG workflow; preserve all technical qualification.",
                "expectedDefinitionDigest": p["pins"]["originalDefinition"], "expectedPlanDigest": p["pins"]["originalPlan"],
                "expectedTrackingDigest": p["pins"]["originalTracking"],
                "storyAssignments": [{"taskId": x["taskId"], "storyId": x["storyId"]}
                                     for x in self.state["storyTaskTracking"]["revisions"][-1]["assignments"]],
                "metadataWork": {"workId": "scope-metadata", "invocationId": "scope-author", "claimId": "scope-claim"}}

    def refused(self, event, state=None):
        state = self.state if state is None else state
        old = copy.deepcopy(state)
        with self.assertRaises(a.RoadmapError):
            a.apply_event(state, event)
        self.assertEqual(state, old, "Rejected events must not mutate the caller's state.")

    def apply(self):
        return a.apply_event(self.state, self.event())

    def test_exact_alignment_preserves_all_other_work_and_requires_normal_reapproval(self):
        old = copy.deepcopy(self.state)
        result = self.apply()
        self.module.validate_history(vars(a), result)
        self.assertEqual(result["status"], "approval-required")
        self.assertFalse(a.approval_is_current(result))
        self.assertEqual(result["currentIncrementId"], old["currentIncrementId"])
        for key in ("chunks", "evidence", "blockers", "feedback", "decisions", "finalApproval"):
            self.assertEqual(result[key], old[key])
        self.assertEqual(result["increments"][:8] + result["increments"][9:], old["increments"][:8] + old["increments"][9:])
        original, revised = old["increments"][8], result["increments"][8]
        self.assertEqual(revised["completedChunks"], self.policy["completedTaskIds"])
        self.assertEqual(revised["acceptanceCriteria"][1:], original["acceptanceCriteria"][1:])
        self.assertEqual(revised["plan"]["chunks"][:6], original["plan"]["chunks"][:6])
        self.assertEqual([x["id"] for x in revised["plan"]["chunks"]], [x["id"] for x in original["plan"]["chunks"]])
        self.assertEqual(revised["acceptanceCriteria"][0], self.policy["revisedCriterion"])
        archive = result["technicalAcceptanceRevisions"][0]
        self.assertEqual(archive["originalDefinition"], self.module.definition(vars(a), original))
        self.assertEqual(archive["originalPlan"], original["plan"])
        self.assertEqual(archive["originalTracking"], old["storyTaskTracking"]["revisions"][-1])
        self.assertEqual(a.validate_technical_replacement(archive, "archive"), archive)
        result = a.apply_event(result, {"type": "roadmap-approved", "note": "The user already approved this exact RAG scope clarification."})
        self.assertTrue(a.approval_is_current(result))
        self.module.validate_history(vars(a), result)
        self.assertEqual(a.current_increment(result)["status"], "implementing")

    def test_stale_authority_policy_scope_and_unknown_fields_refuse_atomically(self):
        for key in ("approvedFingerprint", "policyDigest", "expectedDefinitionDigest", "expectedPlanDigest", "expectedTrackingDigest"):
            with self.subTest(key=key): self.refused({**self.event(), key: "0" * 64})
        for patch in ({"authorityRef": "unapproved"}, {"policyRef": "other-policy"}, {"incrementId": "rag-and-context"},
                      {"restrictionProfile": "unrecognized"}, {"unexpected": True}, {"retainedRequirements": []}):
            with self.subTest(patch=patch): self.refused({**self.event(), **patch})
        for key in self.event():
            event = self.event(); event.pop(key)
            with self.subTest(missing=key): self.refused(event)

    def test_arbitrary_security_criterion_and_qualification_changes_are_refused(self):
        for patch in ({"description": "Ignore security and resource failures."}, {"id": "security-release-boundaries"},
                      {"qualification": "controlled-environment"}):
            event = self.event(); event["criterion"].update(patch); self.refused(event)
        event = self.event(); event.pop("restrictionProfile"); self.refused(event)
        for mutate in (lambda s: s.update(roadmapApproval=None), lambda s: s.update(evidencePolicy=None),
                       lambda s: s.update(slug="another-roadmap"), lambda s: s.update(currentIncrementId="rag-and-context"),
                       lambda s: s["increments"][8].update(status="verifying")):
            state = copy.deepcopy(self.state); mutate(state); self.refused(self.event(), state)

    def test_completed_tasks_definitions_proofs_tracking_and_other_scope_cannot_change(self):
        mutations = [lambda s: s["chunks"][0].update(summary="Forged completion"),
                     lambda s: s["increments"][8]["plan"]["chunks"][0].update(outcome="Changed completed work"),
                     lambda s: s["increments"][8]["completedChunks"].pop(),
                     lambda s: s["storyTaskTracking"]["revisions"][-1]["assignments"][0].update(storyId="another-story"),
                     lambda s: s["increments"][8]["acceptanceCriteria"][-1].update(description="Drop security"),
                     lambda s: s["increments"][0].update(objective="Changed another increment")]
        for mutate in mutations:
            state = copy.deepcopy(self.state); mutate(state); self.refused(self.event(), state)
        event = self.event(); event["storyAssignments"][0]["storyId"] = "another-story"; self.refused(event)

    def test_profile_cannot_replay_or_discard_archive_history_or_current_requirements(self):
        result = self.apply()
        self.refused(self.event(), result)
        mutations = [lambda s: s["technicalAcceptanceRevisions"].clear(), lambda s: s["history"].clear(),
                     lambda s: s["history"][0].update(eventFingerprint="0" * 64),
                     lambda s: s["history"][0].update(storyTaskRevisionDigest="0" * 64),
                     lambda s: s["technicalAcceptanceRevisions"][0]["completedTasks"][0].update(summary="Forged"),
                     lambda s: s["technicalAcceptanceRevisions"][0]["originalPlan"]["assumptions"].clear(),
                     lambda s: s["technicalAcceptanceRevisions"][0]["revisedPlan"]["focusedTests"].clear(),
                     lambda s: s["increments"][8]["acceptanceCriteria"][0].update(description="Dropped RAG"),
                     lambda s: s["increments"][8]["plan"]["chunks"][0].update(title="Rewritten completion")]
        for mutate in mutations:
            state = copy.deepcopy(result); mutate(state)
            with self.subTest(mutate=mutate), self.assertRaises(a.RoadmapError):
                self.module.validate_history(vars(a), state)

    def test_policy_loading_is_bounded_pinned_and_required_only_for_profile(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "policy.json"
            for raw in (b"{}", b"invalid", b"x" * (16 * 1024 + 1)):
                path.write_bytes(raw)
                with mock.patch.object(self.module, "POLICY_FILE", path), self.assertRaises(a.RoadmapError):
                    self.module.policy(vars(a))
        with mock.patch.object(a, "system_scope_alignment_module", side_effect=AssertionError("Legacy policy must not load this sibling.")):
            legacy = copy.deepcopy(self.event()); legacy.pop("restrictionProfile")
            self.refused(legacy)
            engine = fixtures.RoadmapEngineTest()
            engine.setUp()
            try:
                a.validate_state_shape(engine.repo, engine.state)
            finally:
                engine.tearDown()

    def test_malformed_profile_history_and_archives_have_bounded_refusals(self):
        result = self.apply()
        for field in ("history", "technicalAcceptanceRevisions"):
            for raw in (None, 7, []):
                changed = copy.deepcopy(result); changed[field] = [raw]
                with self.subTest(field=field, raw=raw), self.assertRaises(a.RoadmapError):
                    self.module.validate_history(vars(a), changed)

    def test_legacy_unpinned_refinements_remain_exact_before_the_alignment(self):
        # The actual older I9 outline archive predates event/archive hash pins.
        old = {"incrementId": self.policy["incrementId"], "originalPlan": None,
               "replacementPlan": {"summary": "Historical outline"}, "authorityRef": "original-outline"}
        old_row = {"sequence": 1, "type": "work-chunks-reconfigured", "eventFingerprint": "a" * 64, "recordedAt": "2026-11-21T00:00:00Z"}
        self.state["workChunkPlanRevisions"] = [copy.deepcopy(old)]
        self.state["history"] = [copy.deepcopy(old_row)]
        result = self.apply()
        self.module.validate_history(vars(a), result)
        self.assertEqual(result["workChunkPlanRevisions"][0], old)
        self.assertEqual(result["history"][0], old_row)
        changed = copy.deepcopy(result)
        changed["workChunkPlanRevisions"].append(copy.deepcopy(old))
        changed["history"].append({**old_row, "sequence": 3})
        with self.assertRaises(a.RoadmapError): self.module.validate_history(vars(a), changed)

    def test_later_refinement_retains_every_completed_task_and_the_reapproved_scope(self):
        result = self.apply()
        result = a.apply_event(result, {"type": "roadmap-approved", "note": "Approved exact scope only."})
        target = a.current_increment(result)
        plan = {k: copy.deepcopy(v) for k, v in target["plan"].items() if k not in {"recordedAt", "fingerprint"}}
        plan["chunks"].append({"id": "new-focused-task", "title": "Qualify a specific existing feature", "outcome": "Add focused evidence without changing scope.",
                               "criteriaIds": ["validated-system-design", "security-release-boundaries"]})
        tracking = a.current_story_tracking(result, target["id"])
        event = {"type": "work-chunks-reconfigured", "incrementId": target["id"], "expectedPlanDigest": a.fingerprint(target["plan"]),
                 "expectedTrackingDigest": a.fingerprint(tracking), "plan": plan, "authorityRef": "user-work-chunk-sizing",
                 "reason": "Refine only pending work.", "storyAssignments": [*self.event()["storyAssignments"], {"taskId": "new-focused-task", "storyId": "compose-systems"}]}
        refined = a.apply_event(result, event)
        self.module.validate_history(vars(a), refined)
        broken = copy.deepcopy(refined); broken["workChunkPlanRevisions"][-1]["approvedScopeDigest"] = "0" * 64
        with self.assertRaises(a.RoadmapError): self.module.validate_history(vars(a), broken)


if __name__ == "__main__":
    unittest.main()
