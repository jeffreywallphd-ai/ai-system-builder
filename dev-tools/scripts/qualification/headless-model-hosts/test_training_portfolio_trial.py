"""Local admission tests. No app, container, or model is started."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import training_portfolio_trial as trial
from windows_subprocess import background_process_options


def approval(campaign="9" * 32, first_id=1):
    return {"schema_version": "headless-training-portfolio-authorization-v2", "authority_ref": trial.AUTHORITY_REF,
        "source_digest": "a" * 64, "source_revision": "source." + "b" * 64, "package_digest": "c" * 64,
        "managed_browser_digest": "d" * 64, "preparation_receipt_digest": "e" * 64,
        "preparation_id": "f" * 32, "campaign_id": campaign, "guard_receipt_digest": "8" * 64,
        "guard_work_id": trial.GUARD_WORK + "-" + campaign, "preparation_work_id": trial.PREPARE_WORK + "-" + campaign,
        "limits": dict(trial.base.LIMITS),
        "attempts": [{"id": str(first_id + n - 1) * 32, "host": host, "focus_allowed": host == "desktop",
                      "work_id": f"headless-i13-training-portfolio-{host}-{(n - 1) % 2 + 1}-{campaign}"}
                     for n, host in enumerate(("desktop", "desktop", "managed", "managed"), start=1)]}


def success(grant, index):
    attempt = grant["attempts"][index]
    managed = True if attempt["host"] == "managed" else None
    return {"schema_version": "headless-training-portfolio-outcome-v1", "host": attempt["host"], "run_id": attempt["id"],
        "source_revision": grant["source_revision"], "status": "passed", "model_quality_tested": False,
        "candidate_read_withdrawn": True, "original_runtime_closed": True, "original_host_closed": True,
        "original_client_closed": True, "fresh_profile_removed": True, "managed_browser_closed": managed,
        "managed_database_stopped": managed, "peak_host_mib": 650, "training_progress_observations": 11,
        "preapproval_denials": 2, "observation": {"elapsedMs": 1000, "actionCalls": 80, "statusPolls": 12}}


class TrainingPortfolioTrialTests(unittest.TestCase):
    def test_node_package_receipt_matches_the_python_admission_guard(self):
        grant = approval()
        fields = ("source_digest", "source_revision", "preparation_id", "package_digest", "managed_browser_digest")
        record = {"schema_version": "headless-training-portfolio-preparation-v1", **{key: grant[key] for key in fields}}
        producer = Path(__file__).with_name("training-portfolio-prepare.mjs").resolve().as_uri()
        generated = subprocess.run(
            ["node", "--input-type=module", "--eval",
             f"import {{preparationReceiptLine}} from {json.dumps(producer)}; "
             "import {readFileSync} from 'node:fs'; "
             "process.stdout.write(preparationReceiptLine(JSON.parse(readFileSync(0, 'utf8'))));"],
            input=json.dumps(record).encode("ascii"), capture_output=True, check=True, timeout=15,
            **background_process_options(),
        ).stdout

        stdout = {"sha256": sha256(generated).hexdigest(), "bytes": len(generated), "truncated": False}
        receipt = {"attempts": [{"check_id": trial.PREPARE_CHECK, "status": "passed", "output": {"stdout": stdout}}]}
        manager = SimpleNamespace(current_receipt=lambda _: receipt)
        state = {"work_items": {grant["preparation_work_id"]: {}}}
        with patch.object(trial, "reviewed_work"), patch.object(trial.base, "read_record", return_value=record):
            trial.check_preparation(grant, manager, state, Path(trial.DIRECTORY))
            compact = json.dumps(record, sort_keys=True, separators=(",", ":")).encode("ascii")
            old_output = (sha256(compact).hexdigest() + "\n").encode("ascii")
            stdout["sha256"] = sha256(old_output).hexdigest()
            with self.assertRaisesRegex(ValueError, "package-build-output"):
                trial.check_preparation(grant, manager, state, Path(trial.DIRECTORY))

    def test_four_fixed_slots_use_separate_reviewed_host_authority(self):
        grant = approval()
        self.assertEqual(trial.read_grant(grant, trial.base.digest(grant)), grant)
        with self.assertRaisesRegex(ValueError, "approval-digest"):
            trial.read_grant(grant, "0" * 64)
        for key, value in (("host", "desktop"), ("id", grant["attempts"][0]["id"]),
                           ("focus_allowed", True), ("work_id", "headless-public-task79-retained")):
            with self.subTest(key=key):
                bad = deepcopy(grant)
                bad["attempts"][2][key] = value
                with self.assertRaisesRegex(ValueError, "approval-attempt"):
                    trial.read_grant(bad, trial.base.digest(bad))

    def test_fresh_work_roles_are_bound_to_the_reviewed_source_and_exact_receipt(self):
        grant = approval()
        identity, source, receipt_id = grant["guard_work_id"], grant["source_digest"], grant["guard_receipt_digest"]
        review = {"review_digest": None, "disposition": "accepted", "source_digest": source, "receipt_digest": receipt_id,
            "invocation_id": "independent-review", "reviewed_criteria": ["trial-guard"]}
        review["review_digest"] = trial.base.digest({key: value for key, value in review.items() if key != "review_digest"})
        work = {"status": "complete", "spec": {"work_id": identity, "authority_ref": trial.PREPARATION_AUTHORITY,
            "roadmap": {"state_path": ".implementation-roadmaps/headless-skills-ui-takeover/state.json",
                        "increment_id": "workspace-controls-and-product-qualification"},
            "acceptance": [{"id": "trial-guard"}], "task_targets": [{"task_id": trial.TASK_ID, "coverage": "partial-support"}]},
            "completion": {"receipt_digest": receipt_id, "review_digest": review["review_digest"]},
            "reviews": [review], "contributors": ["guard-author"]}
        receipt = {"receipt_digest": receipt_id, "source_digest": source, "qualification": "passed",
            "source_stable": True, "plan": {"selected": [{"id": name} for name in sorted(trial.GUARD_CHECKS)]}}
        trial.reviewed_work(work, receipt, source, identity, receipt_id, trial.GUARD_CHECKS)
        for new_source, new_receipt, new_work in (("0" * 64, receipt_id, identity), (source, "1" * 64, identity),
                                                (source, receipt_id, trial.GUARD_WORK + "-" + "3" * 32)):
            with self.assertRaisesRegex(ValueError, "guard-not-current"):
                trial.reviewed_work(work, receipt, new_source, new_work, new_receipt, trial.GUARD_CHECKS)
        approved = {**grant, "guard_work_id": trial.GUARD_WORK + "-" + "2" * 32}
        with self.assertRaisesRegex(ValueError, "approval-work-role"):
            trial.read_grant(approved, trial.base.digest(approved))

    def test_refuses_a_changed_limit_even_with_a_matching_digest(self):
        grant = approval()
        grant["limits"]["process_memory_bytes"] *= 2
        with self.assertRaisesRegex(ValueError, "approval-limits"):
            trial.read_grant(grant, trial.base.digest(grant))

    def test_rejects_missing_closure_wrong_source_and_over_budget_results(self):
        grant = approval()
        for position in (0, 2):
            attempt = grant["attempts"][position]
            valid = success(grant, position)
            self.assertEqual(trial.checked_outcome(valid, grant, attempt), valid)
            for key, value in (("original_runtime_closed", False), ("fresh_profile_removed", False),
                               ("source_revision", "source." + "d" * 64), ("model_quality_tested", True),
                               ("preapproval_denials", True), ("observation", {"elapsedMs": 691000, "actionCalls": 1, "statusPolls": 12})):
                with self.subTest(host=position, key=key), self.assertRaises(ValueError):
                    trial.checked_outcome({**valid, key: value}, grant, attempt)

    def test_process_receives_only_host_dependencies_and_offline_controls(self):
        source = {"PATH": "runtime search path", "APPDATA": "test host app data", "ASB_HEADLESS_TRAINING_TEST_PYTHON": "pinned",
                  "NODE_OPTIONS": "--debug", "OPENAI_API_KEY": "synthetic unused key", "HF_HUB_OFFLINE": "0", "HTTP_PROXY": "unused"}
        passed = trial.child_environment(source, "a" * 32, "b" * 64)
        self.assertEqual(passed["PATH"], source["PATH"])
        self.assertNotIn("NODE_OPTIONS", passed)
        self.assertNotIn("HTTP_PROXY", passed)
        self.assertNotIn("OPENAI_API_KEY", passed)
        self.assertEqual(passed["AISB_HEADLESS_TRAINING_PORTFOLIO_ATTEMPT"], "a" * 32)
        self.assertEqual(passed["HF_HUB_OFFLINE"], "1")

    def test_new_approval_waits_for_original_closure_from_the_previous_run(self):
        old = approval()
        current = approval("a" * 32, 5)
        first = old["attempts"][0]
        marker = trial.marker_for(old, first)
        with TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            approvals = root / "approvals"
            approvals.mkdir()
            path = root / first["id"]
            path.mkdir()
            trial.base.durable_new(root, trial.approval_file(root, trial.base.digest(old)), old)
            with patch.object(trial, "ROOT", root):
                trial.other_campaigns_closed(root, current, current["attempts"][0])
                trial.base.durable_new(root, path / "consumed.json", marker)
                with self.assertRaises(FileNotFoundError):
                    trial.other_campaigns_closed(root, current, current["attempts"][0])
                overlapping = deepcopy(current)
                overlapping["attempts"][3]["id"] = first["id"]
                with self.assertRaisesRegex(ValueError, "attempt-id-already-consumed"):
                    trial.other_campaigns_closed(root, overlapping, overlapping["attempts"][0])
                trial.base.durable_new(root, path / "terminal.json", {"status": "unconfirmed", "consumed_digest": trial.base.digest(marker),
                    "schema_version": "headless-training-portfolio-result-v1", "run_id": first["id"], "host": first["host"],
                    "source_digest": old["source_digest"], "source_stable": True, "attempt_status": "timed-out"})
                with self.assertRaisesRegex(ValueError, "prior-attempt"):
                    trial.other_campaigns_closed(root, current, current["attempts"][0])


if __name__ == "__main__":
    unittest.main()
