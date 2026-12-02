"""One reviewed Headless scope correction; no execution or qualification authority.

The fixed policy preserves the existing RAG workflow while excluding a new
retrieval runtime. It does not generalize active/local acceptance amendments.
"""
from __future__ import annotations

import copy
import json
from pathlib import Path
import stat
from types import SimpleNamespace

PROFILE = "headless-i9-existing-rag-capability-scope"
POLICY_DIGEST = "e407d77710ef4b881231d4e7099a89856228122828eab56ce097e0c20856c5e6"
POLICY_FILE = Path(__file__).resolve().parents[1] / "references/headless-existing-rag-scope.json"
EVENT_FIELDS = {"type", "restrictionProfile", "incrementId", "approvedFingerprint", "authorityRef", "policyRef",
                "policyDigest", "criterion", "supersededRequirements", "retainedRequirements", "summary",
                "expectedDefinitionDigest", "expectedPlanDigest", "expectedTrackingDigest", "storyAssignments", "metadataWork"}
ARCHIVE_FIELDS = {"restrictionProfile", "incrementId", "event", "originalDefinition", "revisedDefinition",
                  "originalCriterion", "revisedCriterion", "originalPlan", "revisedPlan", "previousApproval",
                  "originalTracking", "completedTasks", "revisedScopeDigest", "recordedAt", "authorityRef", "policyRef",
                  "policyDigest", "summary", "supersededRequirements", "retainedRequirements", "status"}


def policy(api):
    a = SimpleNamespace(**api)
    try:
        info = POLICY_FILE.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_size > 16 * 1024:
            raise ValueError()
        value = json.loads(POLICY_FILE.read_text(encoding="utf-8"))
        if a.fingerprint(value) != POLICY_DIGEST or value["profile"] != PROFILE:
            raise ValueError()
    except (OSError, ValueError, KeyError, TypeError):
        raise a.RoadmapError("The exact reviewed existing-RAG scope policy is unavailable.") from None
    return value


def definition(api, value):
    return api["scope_deferral_module"]().definition(value)


def project(api, original, plan):
    """The caller cannot choose replacement semantics."""
    a = SimpleNamespace(**api)
    p = policy(api)
    revised, updated = copy.deepcopy((original, plan))
    revised["acceptanceCriteria"] = [copy.deepcopy(p["revisedCriterion"]) if c["id"] == p["revisedCriterion"]["id"] else c
                                     for c in revised["acceptanceCriteria"]]
    for change in p["taskOutcomeReplacements"]:
        task = next((c for c in updated["chunks"] if c["id"] == change["taskId"]), None)
        if task is None or task["outcome"] != change["original"] or updated["steps"].count(change["original"]) != 1:
            raise a.RoadmapError("The unfinished System task scope changed before alignment.")
        task["outcome"] = change["revised"]
        updated["steps"] = [change["revised"] if step == change["original"] else step for step in updated["steps"]]
    updated["assumptions"].append(p["assumption"])
    updated.pop("fingerprint")
    updated["fingerprint"] = a.fingerprint(updated)
    return revised, updated


def validate_event(api, event):
    a = SimpleNamespace(**api)
    p = policy(api)
    a.require_object(event, "System scope event")
    if set(event) != EVENT_FIELDS:
        raise a.RoadmapError("The fixed System scope event requires its exact bounded fields.")
    expected = {"type": "technical-acceptance-revised", "restrictionProfile": PROFILE,
                "incrementId": p["incrementId"], "approvedFingerprint": p["approvedScopeDigest"],
                "authorityRef": p["authorityRef"], "policyRef": p["policyRef"], "policyDigest": POLICY_DIGEST,
                "criterion": p["revisedCriterion"], "supersededRequirements": p["supersededRequirements"],
                "retainedRequirements": p["retainedRequirements"],
                "expectedDefinitionDigest": p["pins"]["originalDefinition"],
                "expectedPlanDigest": p["pins"]["originalPlan"], "expectedTrackingDigest": p["pins"]["originalTracking"]}
    if any(event[k] != value for k, value in expected.items()):
        raise a.RoadmapError("Only the exact user-approved existing-RAG scope correction is supported.")
    a.require_string(event["summary"], "System scope summary")
    a.metadata_work_reference(event["metadataWork"])
    return p


def validate_archive(api, value):
    a = SimpleNamespace(**api)
    a.require_object(value, "System scope archive")
    if set(value) != ARCHIVE_FIELDS:
        raise a.RoadmapError("The System scope archive requires every exact historical field.")
    p = validate_event(api, value["event"])
    original = a.require_object(value["originalDefinition"], "original System definition")
    a.require_object(value["previousApproval"], "original System approval")
    criterion = next((c for c in original.get("acceptanceCriteria", []) if c["id"] == p["revisedCriterion"]["id"]), None)
    pinned = {"originalDefinition": original, "originalCriterion": value["originalCriterion"],
              "originalPlan": value["originalPlan"], "originalTracking": value["originalTracking"],
              "completedTasks": value["completedTasks"]}
    if (value["restrictionProfile"] != PROFILE or value["incrementId"] != p["incrementId"]
            or any(a.fingerprint(v) != p["pins"][k] for k, v in pinned.items())
            or criterion != value["originalCriterion"] or value["revisedCriterion"] != p["revisedCriterion"]
            or value["previousApproval"].get("fingerprint") != p["approvedScopeDigest"]
            or value["revisedScopeDigest"] != p["revisedScopeDigest"]
            or value["status"] != "technical-policy-revised"
            or any(value[k] != value["event"][k] for k in ("authorityRef", "policyRef", "policyDigest", "summary",
                                                          "supersededRequirements", "retainedRequirements"))):
        raise a.RoadmapError("The System scope archive must preserve its exact original scope and six task proofs.")
    revised, plan = project(api, original, value["originalPlan"])
    if value["revisedDefinition"] != revised or value["revisedPlan"] != plan:
        raise a.RoadmapError("The System scope archive cannot change the fixed retained requirements.")
    a.require_string(value["recordedAt"], "System scope time", maximum=80)
    assignments = [{"taskId": x["taskId"], "storyId": x["storyId"]} for x in value["originalTracking"]["assignments"]]
    if value["event"]["storyAssignments"] != assignments:
        raise a.RoadmapError("System scope alignment preserves every existing task identity, order and owner.")
    return value


def handle(api, state, event):
    a = SimpleNamespace(**api)
    p = validate_event(api, event)
    if (state.get("slug") != p["roadmapId"] or state.get("evidencePolicy") != "control-plane-v1"
            or state.get("status") != "executing" or state.get("currentIncrementId") != p["incrementId"]
            or not a.approval_is_current(state) or a.roadmap_fingerprint(state) != p["approvedScopeDigest"]
            or a.execution_blocked(state)
            or any(v.get("restrictionProfile") == PROFILE for v in state.get("technicalAcceptanceRevisions", []))):
        raise a.RoadmapError("The System correction requires its exact active approved scope and no prior alignment.")
    target = a.current_increment(state)
    if target["status"] != "implementing" or not target.get("research") or target["completedChunks"] != p["completedTaskIds"]:
        raise a.RoadmapError("Align only the original active System increment after its six completed tasks.")
    original = definition(api, target)
    tracking = a.current_story_tracking(state, target["id"])
    completed = [next((v for v in state["chunks"] if v["incrementId"] == target["id"] and v["chunkId"] == k), None)
                 for k in target["completedChunks"]]
    revised, plan = project(api, original, target["plan"])
    archive = {"restrictionProfile": PROFILE, "incrementId": target["id"], "event": copy.deepcopy(event),
               "originalDefinition": original, "revisedDefinition": revised,
               "originalCriterion": next(c for c in original["acceptanceCriteria"] if c["id"] == p["revisedCriterion"]["id"]),
               "revisedCriterion": copy.deepcopy(p["revisedCriterion"]), "originalPlan": copy.deepcopy(target["plan"]),
               "revisedPlan": plan, "previousApproval": copy.deepcopy(state["roadmapApproval"]),
               "originalTracking": copy.deepcopy(tracking), "completedTasks": copy.deepcopy(completed),
               "revisedScopeDigest": p["revisedScopeDigest"], "recordedAt": a.now_utc(), "status": "technical-policy-revised",
               **{k: copy.deepcopy(event[k]) for k in ("authorityRef", "policyRef", "policyDigest", "summary",
                                                      "supersededRequirements", "retainedRequirements")}}
    validate_archive(api, archive)
    target.update(copy.deepcopy(revised), plan=copy.deepcopy(plan))
    if a.roadmap_fingerprint(state) != p["revisedScopeDigest"]:
        raise a.RoadmapError("System alignment cannot change any other approved scope.")
    state.setdefault("technicalAcceptanceRevisions", []).append(archive)
    tracking_event = {**event, "reason": event["summary"]}
    a.record_story_tracking(state, target, tracking_event, event["storyAssignments"])
    # record_story_tracking binds the actual persisted event, not an augmented copy.
    a.current_story_tracking(state, target["id"])["eventFingerprint"] = a.fingerprint(event)
    a.invalidate_roadmap_approval(state)
    state["status"] = "approval-required"


def validate_history(api, state):
    a = SimpleNamespace(**api)
    p = policy(api)
    revisions = [v for v in [a.require_object(v, "technical revision")
                            for v in a.require_list(state.get("technicalAcceptanceRevisions", []), "technical revisions")]
                 if v.get("restrictionProfile") == PROFILE]
    history = [a.require_object(row, "System history row") for row in a.require_list(state.get("history"), "System history")]
    markers = [(n, row) for n, row in enumerate(history) if "systemScopeRevisionDigest" in row]
    if len(revisions) != 1 or len(markers) != 1:
        raise a.RoadmapError("System alignment requires its unique complete archive and history event.")
    archive = validate_archive(api, revisions[0])
    index, row = markers[0]
    if (set(row) != {"sequence", "type", "eventFingerprint", "recordedAt", "systemScopeRevisionDigest", "storyTaskRevisionDigest"}
            or type(row["sequence"]) is not int or row["sequence"] != index + 1
            or row["type"] != "technical-acceptance-revised" or row["eventFingerprint"] != a.fingerprint(archive["event"])
            or row["systemScopeRevisionDigest"] != a.fingerprint(archive)):
        raise a.RoadmapError("System alignment history must join its exact event and archive.")
    tracking = [v for v in (state.get("storyTaskTracking") or {}).get("revisions", [])
                if v.get("eventFingerprint") == row["eventFingerprint"]]
    if (len(tracking) != 1 or a.fingerprint(tracking[0]) != row["storyTaskRevisionDigest"]
            or tracking[0]["priorDigest"] != a.fingerprint(archive["originalTracking"])
            or tracking[0]["planDigest"] != a.fingerprint(archive["revisedPlan"])
            or tracking[0]["approvedScopeDigest"] != p["approvedScopeDigest"]):
        raise a.RoadmapError("System alignment must retain its exact task ownership transition.")
    target = a.find_increment(state, p["incrementId"])
    if definition(api, target) != archive["revisedDefinition"] or target["completedChunks"][:6] != p["completedTaskIds"]:
        raise a.RoadmapError("Keep the aligned System definition and its six completed task identities.")
    completed = [next((v for v in state["chunks"] if v["incrementId"] == target["id"] and v["chunkId"] == k), None)
                 for k in p["completedTaskIds"]]
    if completed != archive["completedTasks"]:
        raise a.RoadmapError("System alignment cannot rewrite any completed task proof.")
    expected = archive["revisedPlan"]
    refinements = state.get("workChunkPlanRevisions", [])
    refinement_rows = [(n, item) for n, item in enumerate(history) if item.get("type") == "work-chunks-reconfigured"]
    if len(refinements) != len(refinement_rows):
        raise a.RoadmapError("System task refinements require their complete ordered history.")
    for revision, (position, item) in zip(refinements, refinement_rows):
        if revision["incrementId"] != target["id"]:
            continue
        # Older archives predate event/archive pins. Preserve them under their
        # original validators; the fixed policy pins the exact admission plan.
        if position <= index:
            continue
        if (not isinstance(revision.get("eventFingerprint"), str)
                or item.get("eventFingerprint") != revision["eventFingerprint"]
                or item.get("chunkPlanRevisionDigest") != a.fingerprint(revision)
                or revision["originalPlan"] != expected or revision["approvedScopeDigest"] != p["revisedScopeDigest"]):
            raise a.RoadmapError("Later System tasks require their connected narrowly reapproved scope.")
        expected = revision["replacementPlan"]
    if target["plan"] != expected:
        raise a.RoadmapError("Keep the aligned System plan and its audited unfinished-task refinements.")
