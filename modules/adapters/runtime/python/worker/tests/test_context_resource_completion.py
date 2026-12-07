"""Fixed-purpose Context model/store facts, no model weights or provider calls."""
from contextlib import ExitStack
import json
from pathlib import Path
import subprocess
import threading
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from ..tasks import context_resource_completion as resources
from .test_model_device_completion import fixture
from ..tasks import context_generation as generation
from . import test_context_resource_completion as existing_resources


class ContextModelResourceTests(unittest.TestCase):
    def test_rich_document_constructor_failure_remains_unknown_before_normalization(self):
        for extension in ("pdf", "docx"):
            source = SimpleNamespace(localPath="synthetic." + extension, originalName="synthetic." + extension,
                artifactId="artifact.synthetic", mediaType="application/" + extension)
            with resources.context_resource_scope() as scope, patch.object(generation, "normalize_sources_to_markdown", side_effect=RuntimeError("synthetic parser")):
                with self.assertRaisesRegex(RuntimeError, "synthetic parser"):
                    generation._document_chunks(source, SimpleNamespace())
            self.assertFalse(scope.confirmed)

    def test_parquet_constructor_failure_remains_unknown_before_original_reader(self):
        source = SimpleNamespace(localPath="synthetic.parquet", originalName="synthetic.parquet", mediaType="application/x-parquet")
        payload = SimpleNamespace(sources=[source], chunking=SimpleNamespace(maximumChunks=10))
        with resources.context_resource_scope() as scope, patch.object(generation, "_validated_source_path"), patch.object(
                generation, "_read_structured_source_rows", side_effect=RuntimeError("synthetic reader")):
            with self.assertRaisesRegex(RuntimeError, "synthetic reader"):
                generation._collect_chunks(payload, lambda: None)
        self.assertFalse(scope.confirmed)

    def test_unbound_constructor_failure_is_not_empty_success(self):
        with resources.context_resource_scope() as scope:
            resources.context_model_resource()
        self.assertFalse(scope.confirmed)

    def test_known_model_and_input_completion_seals_after_all_finally(self):
        _generator, model, torch, calls = fixture("cuda:0")
        with patch.dict(sys.modules, {"torch": torch}), resources.context_resource_scope() as scope:
            operation = resources.context_model_resource()
            operation.bind_model(model, inputs=(torch.Tensor("cuda:1"),))
            self.assertFalse(scope.confirmed)
            self.assertTrue(operation.finish())
            self.assertEqual(len(scope._resources), 0)
        self.assertTrue(scope.confirmed)
        self.assertEqual(calls, [0, 1])

    def test_original_summary_generator_and_unknown_generator_are_distinct(self):
        generator, _model, torch, _calls = fixture()
        for selected, expected in ((generator, True), (SimpleNamespace(), False)):
            with patch.dict(sys.modules, {"torch": torch}), resources.context_resource_scope() as scope:
                invocation = resources.context_model_resource()
                invocation.bind_generator(selected)
                self.assertEqual(invocation.finish(), expected)
            self.assertEqual(scope.confirmed, expected)

    def test_early_seal_is_permanent_and_forbids_new_resources(self):
        with resources.context_resource_scope() as scope:
            operation = resources.context_model_resource()
            self.assertFalse(scope.seal())
            operation.finish()
            self.assertFalse(scope.seal())
            with self.assertRaises(resources.ContextResourceCompletionError):
                resources.context_model_resource()

    def test_nested_unknown_scope_cannot_be_hidden_by_outer_empty_scope(self):
        with resources.context_resource_scope() as outer:
            with resources.context_resource_scope() as inner:
                resources.context_model_resource()
        self.assertFalse(inner.confirmed)
        self.assertFalse(outer.confirmed)

    def test_completed_batch_facts_do_not_accumulate_strong_references(self):
        _generator, model, torch, _calls = fixture()
        with patch.dict(sys.modules, {"torch": torch}), resources.context_resource_scope() as scope:
            for _ in range(1000):
                operation = resources.context_model_resource()
                operation.bind_model(model)
                self.assertTrue(operation.finish())
            self.assertEqual(len(scope._resources), 0)
        self.assertTrue(scope.confirmed)


class ContextStoreResourceTests(unittest.TestCase):
    def setUp(self):
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        self.calls = []
        calls = self.calls
        class Native:
            def __init__(self, name): self.name, self.open = name, True
            def is_open(self): return self.open
            def close(self): calls.append(self.name); self.open = False
        class Connection(Native): pass
        class Table(Native): pass
        class AsyncConnection:
            def __init__(self): self._inner = Connection("connection")
        class AsyncTable:
            def __init__(self): self._inner = Table("table")
        class LanceDBConnection:
            def __init__(self): self._conn = AsyncConnection()
        class LanceTable:
            def __init__(self): self._table = AsyncTable()
        class Reader:
            def close(self): calls.append("reader")
        self.database, self.table, self.reader = LanceDBConnection(), LanceTable(), Reader()
        self.stack.enter_context(patch.dict(sys.modules, {
            "lancedb.db": SimpleNamespace(LanceDBConnection=LanceDBConnection, AsyncConnection=AsyncConnection),
            "lancedb.table": SimpleNamespace(LanceTable=LanceTable, AsyncTable=AsyncTable),
            "lancedb._lancedb": SimpleNamespace(Connection=Connection, Table=Table),
            "pyarrow": SimpleNamespace(RecordBatchReader=Reader),
        }))
        self.stack.enter_context(patch.object(resources, "version", return_value="0.34.0"))

    def opened(self):
        store = resources.ContextStoreResources()
        store.bind_connection(self.database)
        store.bind_table(self.table)
        return store

    def test_closes_original_reader_table_connection_in_order_then_caches(self):
        with resources.context_resource_scope() as scope:
            store = self.opened()
            with store.operation():
                store.bind_reader(self.reader)
                self.assertFalse(store.close())
                store.close_reader()
            self.assertTrue(store.close_for_result())
            self.assertTrue(store.close())
        self.assertEqual(self.calls, ["reader", "table", "connection"])
        self.assertTrue(scope.confirmed)

    def test_pending_original_call_prevents_cleanup_and_scope_credit(self):
        with resources.context_resource_scope() as scope:
            store = self.opened()
            with store.operation():
                self.assertFalse(store.close())
                self.assertEqual(self.calls, [])
            self.assertTrue(store.close())
        self.assertTrue(scope.confirmed)

    def test_constructor_or_reader_failure_remains_unknown_after_later_close(self):
        for phase in ("constructor", "reader"):
            with resources.context_resource_scope() as scope:
                store = self.opened()
                with self.assertRaises(RuntimeError), store.operation():
                    raise RuntimeError(phase)
                with self.assertRaises(resources.ContextResourceCompletionError):
                    store.close_for_result()
            self.assertFalse(scope.confirmed)

    def test_replaced_original_handle_is_not_adopted_or_closed(self):
        store = self.opened()
        foreign = type(self.table._table._inner)("foreign")
        self.table._table._inner = foreign
        self.assertFalse(store.close())
        self.assertNotIn("foreign", self.calls)
        self.assertTrue(foreign.open)

    def test_original_close_callback_cannot_reenter_operations_or_bind_new_handle(self):
        native = self.table._table._inner
        original_close = native.close
        def reenter():
            with self.assertRaises(resources.ContextResourceCompletionError), store.operation():
                self.fail("A closing original store admitted work.")
            with self.assertRaises(resources.ContextResourceCompletionError):
                store.bind_connection(self.database)
            original_close()
        native.close = reenter
        store = self.opened()
        self.assertTrue(store.close())
        self.assertEqual(self.calls, ["table", "connection"])

    def test_connection_callback_cannot_replace_a_previously_closed_table(self):
        native = self.database._conn._inner
        original_close = native.close
        def replace():
            self.table._table._inner = type(self.table._table._inner)("foreign")
            original_close()
        native.close = replace
        store = self.opened()
        self.assertFalse(store.close())
        self.assertEqual(self.calls, ["table", "connection"])

    def test_close_exception_false_flag_or_awaitable_never_confirms(self):
        for mode in ("error", "flag", "awaitable"):
            with self.subTest(mode=mode):
                self.setUp()
                native = self.table._table._inner
                if mode == "error":
                    native.close = lambda: (_ for _ in ()).throw(RuntimeError("synthetic"))
                elif mode == "flag":
                    native.close = lambda: None
                else:
                    async def unexpected(): pass
                    native.close = unexpected
                store = self.opened()
                self.assertFalse(store.close())

    def test_unsupported_supplier_keeps_legacy_behavior_without_credit(self):
        with resources.context_resource_scope() as scope:
            store = resources.ContextStoreResources()
            store.bind_connection(SimpleNamespace(is_open=lambda: False))
            store.bind_table(SimpleNamespace())
            self.assertFalse(store.close_for_result())
        self.assertFalse(scope.confirmed)


class InstalledContextStoreContractTests(unittest.TestCase):
    def test_small_real_pinned_local_store_cleanup_in_bounded_child(self):
        # The Windows SDK owns a background event loop. A bounded child avoids
        # leaking it into unrelated tests and times out an unavailable runtime.
        root = Path(__file__).resolve().parents[6]
        script = '''
import json,tempfile
from pathlib import Path
from importlib.metadata import version
import lancedb
from modules.adapters.runtime.python.worker.tasks.context_resource_completion import ContextStoreResources,context_resource_scope
assert version('lancedb') == '0.34.0'
root=Path('.local-codex/t').resolve(); root.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory(prefix='lc-',dir=root) as directory:
    path=Path(directory)
    with context_resource_scope() as scope:
        stores=ContextStoreResources()
        with stores.operation():
            db=lancedb.connect(path/'db'); stores.bind_connection(db)
            table=db.create_table('synthetic',data=[{'id':'safe','vector':[1.,0.]}]); stores.bind_table(table)
            reader=table.search().limit(2).to_batches(batch_size=2); stores.bind_reader(reader)
            try: assert sum(batch.num_rows for batch in reader)==1
            finally: stores.close_reader()
        assert stores.supported and stores.close_for_result()
        del reader,table,db
    assert scope.confirmed
    # Exercise actual generation/package/inspection/query wiring with synthetic
    # vectors. Injected embeddings preserve business behavior, never model proof.
    from modules.adapters.runtime.python.worker.tests.test_context_artifact_operation import ContextArtifactOperationTests
    from modules.adapters.runtime.python.worker.tasks.context_artifact_operation import operate_on_context_artifact,RAG_MEDIA_TYPE
    fixture=ContextArtifactOperationTests()
    with context_resource_scope() as build_scope:
        artifact,_result=fixture._generate(path,'rag-database')
    assert not build_scope.confirmed
    with context_resource_scope() as inspection_scope:
        operate_on_context_artifact(fixture._operation(path,artifact,RAG_MEDIA_TYPE,'inspect-artifact'))
    assert inspection_scope.confirmed
    with context_resource_scope() as query_scope:
        result=operate_on_context_artifact(fixture._operation(path,artifact,RAG_MEDIA_TYPE,'query',query='release',maximumResults=3),
            embedding_provider=lambda texts,_settings:[[1.,0.] for _ in texts])
    assert len(result['matches']) == 1 and not query_scope.confirmed
    assert not list(path.glob('.rag-lancedb-read-*')) and not list(path.glob('.rag-lancedb-build-*'))
assert not path.exists()
print(json.dumps({'pinned_version':version('lancedb'),'original_handles_closed':True,'owned_tree_removed':True,'models':False,'remote_calls':False}))
'''
        result = subprocess.run([sys.executable, "-B", "-c", script], cwd=root,
            capture_output=True, text=True, timeout=45,
            creationflags=0x08000000 if sys.platform == "win32" else 0)
        self.assertEqual(result.returncode, 0, result.stderr[-2000:])
        outcome = json.loads(result.stdout.strip().splitlines()[-1])
        self.assertTrue(outcome["original_handles_closed"])
        self.assertTrue(outcome["owned_tree_removed"])


class IndependentContextResourceReviewTests(unittest.TestCase):
    def test_tokenizer_constructor_failure_never_seals_empty_success(self):
        def fail(*args, **kwargs):
            raise RuntimeError("Synthetic constructor failure.")
        torch = SimpleNamespace(cuda=SimpleNamespace(is_available=lambda: False, OutOfMemoryError=MemoryError))
        transformers = SimpleNamespace(AutoTokenizer=SimpleNamespace(from_pretrained=fail),
            AutoModel=SimpleNamespace(from_pretrained=lambda *a, **k: self.fail("No model load.")))
        settings = SimpleNamespace(device="cpu", localModelReference="synthetic-owned-model", modelId="synthetic/model")
        with patch.dict(sys.modules, {"torch": torch, "transformers": transformers}):
            with resources.context_resource_scope() as scope:
                with self.assertRaisesRegex(RuntimeError, "Synthetic constructor failure"):
                    generation._embed_with_transformers([], settings)
        self.assertFalse(scope.confirmed, "Failed original loading was mistaken for an empty successful scope.")

    def test_failed_original_final_cleanup_cannot_keep_positive_scope(self):
        _generator, model, torch, calls = fixture("cuda:0")
        model.to = lambda device: model
        model.eval = lambda: None
        torch.cuda.is_available = lambda: True
        torch.cuda.OutOfMemoryError = type("SyntheticOOM", (RuntimeError,), {})
        def fail_cleanup():
            raise RuntimeError("Synthetic original cleanup failure.")
        torch.cuda.empty_cache = fail_cleanup
        transformers = SimpleNamespace(AutoTokenizer=SimpleNamespace(from_pretrained=lambda *a, **k: object()),
            AutoModel=SimpleNamespace(from_pretrained=lambda *a, **k: model))
        settings = SimpleNamespace(device="cuda", localModelReference="synthetic-owned-model", modelId="synthetic/model", batchSize=1)
        with patch.dict(sys.modules, {"torch": torch, "transformers": transformers}), patch.object(generation.gc, "collect", return_value=0):
            with resources.context_resource_scope() as scope:
                with self.assertRaisesRegex(RuntimeError, "Synthetic original cleanup failure"):
                    generation._embed_with_transformers([], settings)
        self.assertEqual(calls, [0], "This case must first establish genuine synthetic device closure.")
        self.assertFalse(scope.confirmed, "Original cleanup failed after model proof was already published.")

    def test_store_close_atomically_excludes_new_original_operations(self):
        existing = existing_resources.ContextStoreResourceTests()
        existing.setUp()
        self.addCleanup(existing.doCleanups)
        close_entered, release_close = threading.Event(), threading.Event()
        native = existing.table._table._inner
        original_close = native.close
        def held_original_close():
            close_entered.set()
            if not release_close.wait(3):
                raise RuntimeError("Synthetic close wait expired.")
            original_close()
        native.close = held_original_close
        with resources.context_resource_scope() as scope:
            store = existing.opened()
            results, failures = [], []
            def close():
                try: results.append(store.close())
                except BaseException as error: failures.append(type(error).__name__)
            thread = threading.Thread(target=close, daemon=True)
            thread.start()
            self.assertTrue(close_entered.wait(3), "Original close must reach its active callback.")
            operation, admitted = store.operation(), False
            try:
                try:
                    operation.__enter__()
                    admitted = True
                except resources.ContextResourceCompletionError:
                    pass  # Correct implementation may refuse entry during close.
                release_close.set()
                thread.join(3)
                self.assertFalse(thread.is_alive())
                self.assertEqual(failures, [])
                if admitted:
                    self.assertFalse(store.confirmed, "Close published proof with an admitted operation still pending.")
            finally:
                release_close.set()
                if admitted:
                    operation.__exit__(None, None, None)
                thread.join(3)


if __name__ == "__main__":
    unittest.main()
