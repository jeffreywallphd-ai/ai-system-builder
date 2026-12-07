"""Private Context resource facts. No payload can supply a proof or cleanup path.

The surrounding original job/channel must still be qualified separately. These
facts grant neither task adoption nor worker, file or result authority.
"""
from contextlib import contextmanager
from contextvars import ContextVar
from importlib.metadata import version
from threading import Lock

from .model_device_completion import ModelDeviceCompletion

_CURRENT = ContextVar("original_context_resources", default=None)


class ContextResourceCompletionError(RuntimeError):
    pass


class ContextResourceScope:
    def __init__(self):
        self._lock = Lock()
        self._resources = set()
        self._unknown = False
        self._sealed = self._confirmed = False

    def _add(self, resource):
        with self._lock:
            if self._sealed or len(self._resources) >= 65536:
                raise ContextResourceCompletionError("Context resource scope is closed.")
            self._resources.add(resource)

    def _settled(self, resource):
        with self._lock:
            if not self._sealed and resource in self._resources:
                self._unknown = self._unknown or resource.confirmed is not True
                self._resources.remove(resource)

    def seal(self):
        with self._lock:
            if not self._sealed:
                self._confirmed = not self._resources and not self._unknown
                self._resources.clear()
                self._sealed = True
            return self._confirmed

    @property
    def confirmed(self):
        return self._sealed and self._confirmed


@contextmanager
def context_resource_scope():
    scope = ContextResourceScope()
    parent = _CURRENT.get()
    if parent is not None:
        parent._add(scope)
    token = _CURRENT.set(scope)
    try:
        yield scope
    finally:
        scope.seal()
        _CURRENT.reset(token)
        if parent is not None:
            parent._settled(scope)


def _register(resource):
    scope = _CURRENT.get()
    resource._scope = scope
    if scope is not None:
        scope._add(resource)
    return resource


class _ContextModelResource:
    def __init__(self):
        self._observer = None
        self._finished = self.confirmed = False

    def bind_model(self, model, *, inputs=()):
        if self._observer is not None or self._finished:
            raise ContextResourceCompletionError("Context model resource is already bound.")
        self._observer = ModelDeviceCompletion(model, inputs=inputs)

    def bind_generator(self, generator):
        if self._observer is not None or self._finished:
            raise ContextResourceCompletionError("Context model resource is already bound.")
        from .local_text_generation import capture_standard_generation_completion
        self._observer = capture_standard_generation_completion(generator)

    def finish(self):
        if not self._finished:
            try:
                if type(self._observer) is ModelDeviceCompletion:
                    self.confirmed = self._observer.finish() is True
                elif self._observer is not None:
                    # This callback is made only by bind_generator above; callers
                    # cannot inject a completion function through this interface.
                    self.confirmed = self._observer() is True
            finally:
                self._observer = None
                self._finished = True
                if self._scope is not None:
                    self._scope._settled(self)
        return self.confirmed


def context_model_resource():
    # Reserve before a constructor or model effect. A failed constructor leaves
    # an unbound obligation, never a vacuous successful empty scope.
    return _register(_ContextModelResource())


class _ContextModelCleanup:
    def __init__(self):
        self.confirmed = False

    def finish(self):
        # Called only after the original embedding finally completes. This
        # separate obligation outlives the released model/input observers.
        self.confirmed = True
        if self._scope is not None:
            self._scope._settled(self)


def context_model_cleanup_resource():
    return _register(_ContextModelCleanup())


class _OriginalStoreHandle:
    def __init__(self, wrapper, field, wrapper_type, inner_type, native_type):
        if type(wrapper) is not wrapper_type:
            raise ContextResourceCompletionError("Context store handle is unsupported.")
        inner = vars(wrapper).get(field)
        if type(inner) is not inner_type:
            raise ContextResourceCompletionError("Context store handle is unsupported.")
        native = vars(inner).get("_inner")
        if type(native) is not native_type:
            raise ContextResourceCompletionError("Context store handle is unsupported.")
        self.wrapper, self.inner, self.native, self.field = wrapper, inner, native, field
        self.close_method, self.open_method = native.close, native.is_open
        self.close_descriptor, self.open_descriptor = type(native).close, type(native).is_open
        if self.open_method() is not True:
            raise ContextResourceCompletionError("Context store is not open.")

    def _same(self):
        return (vars(self.wrapper).get(self.field) is self.inner and
                vars(self.inner).get("_inner") is self.native and
                type(self.native).close is self.close_descriptor and
                type(self.native).is_open is self.open_descriptor)

    def close(self):
        try:
            if not self._same() or self.open_method() is not True:
                return False
            # Pinned 0.34 native handles were qualified as synchronous None/bool.
            # An unexpected awaitable/return never becomes an implicit success.
            result = self.close_method()
            if result is not None:
                if hasattr(result, "close"):
                    result.close()
                return False
            return self._same() and self.open_method() is False
        except Exception:
            return False

    def closed_original(self):
        try:
            return self._same() and self.open_method() is False
        except Exception:
            return False


class ContextStoreResources:
    """Exact newly opened local handles; close tables before their connection."""
    def __init__(self):
        self._lock = Lock()
        self._connection = self._table = self._reader = None
        self._pending = 0
        self._unknown = self._closing = self._closed = self.supported = self.confirmed = False
        _register(self)

    @contextmanager
    def operation(self):
        with self._lock:
            if self._closed or self._closing:
                raise ContextResourceCompletionError("Context store is closed.")
            self._pending += 1
        try:
            yield
        except BaseException:
            with self._lock:
                self._unknown = True
            raise
        finally:
            with self._lock:
                self._pending -= 1

    def bind_connection(self, database):
        with self.operation():
            try:
                from lancedb.db import LanceDBConnection, AsyncConnection
                from lancedb._lancedb import Connection
                if version("lancedb") != "0.34.0" or type(database) is not LanceDBConnection:
                    self._unknown = True
                    return
                self.supported = True
                if self._connection is not None:
                    raise ContextResourceCompletionError("Context store is already bound.")
                self._connection = _OriginalStoreHandle(database, "_conn", LanceDBConnection, AsyncConnection, Connection)
            except Exception:
                self._unknown = True

    def bind_table(self, table):
        with self.operation():
            try:
                from lancedb.table import LanceTable, AsyncTable
                from lancedb._lancedb import Table
                if self._table is not None or self._connection is None:
                    raise ContextResourceCompletionError("Context table cannot be bound.")
                self._table = _OriginalStoreHandle(table, "_table", LanceTable, AsyncTable, Table)
            except Exception:
                self._unknown = True

    def bind_reader(self, reader):
        with self.operation():
            import pyarrow as pa
            if self._reader is not None or type(reader) is not pa.RecordBatchReader:
                self._unknown = True
                return
            self._reader = (reader, reader.close)

    def close_reader(self):
        with self.operation():
            if self._reader is None:
                return
            reader, close = self._reader
            try:
                if close() is not None:
                    self._unknown = True
            except BaseException:
                self._unknown = True
                raise
            finally:
                self._reader = None

    def close(self):
        with self._lock:
            if self._closed:
                return self.confirmed
            if self._closing or self._pending or self._reader is not None:
                return False
            # Reserve closure atomically, without holding the admission lock
            # across original native callbacks (which may attempt reentry).
            self._closing = True
            original_table, original_connection = self._table, self._connection
        confirmed = False
        try:
            table_ok = original_table.close() if original_table is not None else False
            connection_ok = original_connection.close() if original_connection is not None else False
            with self._lock:
                confirmed = (not self._unknown and table_ok and connection_ok and self._pending == 0 and
                    self._reader is None and self._table is original_table and self._connection is original_connection)
            # Native callbacks run outside the admission lock. Recheck both
            # original identities after the connection callback has returned.
            confirmed = confirmed and original_table.closed_original() and original_connection.closed_original()
        finally:
            with self._lock:
                self.confirmed = confirmed
                self._closed = True
                self._closing = False
                self._table = self._connection = None
            if self._scope is not None:
                self._scope._settled(self)
        return self.confirmed

    def close_for_result(self):
        confirmed = self.close()
        if self.supported and not confirmed:
            raise ContextResourceCompletionError("Context database cleanup is not confirmed.")
        return confirmed
