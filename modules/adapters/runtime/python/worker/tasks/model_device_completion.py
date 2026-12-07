"""Private original CPU/CUDA completion facts, independent of task status.

These facts do not unload models, stop workers, grant result access or permit a
retry. Model residency is allowed. Unknown hooks or placement remain unknown.
"""
from threading import Lock


class OriginalGeneratorSetup:
    """One trusted cache-selection control flow, never a key/model assertion.

    Only the initial exact resident return inside the generator cache lock can
    report no new source work. Resolver/source attempts remain unknown even if
    they later return an already resident object. No loader behavior changes.
    """
    def __init__(self):
        self._lock = Lock()
        self._state, self._original = "pending", None

    def source_attempted(self):
        with self._lock:
            self._state, self._original = "unconfirmed", None

    def resident_return(self, original):
        with self._lock:
            if self._state == "pending":
                self._state, self._original = "resident", original
            else:
                self._state, self._original = "unconfirmed", None

    def is_resident(self, original):
        with self._lock:
            return self._state == "resident" and self._original is original

    def release(self):
        with self._lock:
            self._state, self._original = "released", None


def model_device_footprint(model, placement=(), inputs=()):
    try:
        import torch
        if not isinstance(model, torch.nn.Module):
            return None
        graph, tensors = [], []
        for module in torch.nn.Module.modules(model):
            if (len(graph) >= 65536 or getattr(module, "_hf_hook", None) is not None or
                    getattr(module, "_forward_hooks", None) or getattr(module, "_forward_pre_hooks", None)):
                return None
            graph.append(id(module))
        mapping = getattr(model, "hf_device_map", None)
        if mapping is not None and type(mapping) is not dict:
            return None
        devices = [model.device, *placement] + (list(mapping.values()) if mapping else [])
        for kind, entries in (("parameter", torch.nn.Module.named_parameters(model)),
                              ("buffer", torch.nn.Module.named_buffers(model)),
                              ("input", enumerate(inputs))):
            for name, tensor in entries:
                if kind == "input":
                    name = str(name)
                if (len(tensors) >= 65536 or type(name) is not str or len(name) > 1024 or
                        not isinstance(tensor, torch.Tensor)):
                    return None
                devices.append(tensor.device)
                tensors.append((kind, name, id(tensor), str(tensor.device)))
        selected = set()
        for raw in devices:
            if type(raw) is int and raw >= 0:
                device = torch.device("cuda", raw)
            elif type(raw) is str or type(raw) is torch.device:
                device = torch.device(raw)
            else:
                return None
            if device.type == "cuda":
                if device.index is None:
                    return None
            elif device.type != "cpu":
                return None
            selected.add((device.type, device.index))
        return model, frozenset(selected), tuple(graph), tuple(tensors)
    except Exception:
        return None


class ModelDeviceCompletion:
    """One original invocation; finish once and then retain only a bool."""

    def __init__(self, model, *, placement=(), inputs=()):
        self._lock = Lock()
        self._model, self._placement, self._inputs = model, tuple(placement), tuple(inputs)
        self._before = model_device_footprint(model, self._placement, self._inputs)
        self._finished = self._confirmed = False

    def finish(self):
        with self._lock:
            if self._finished:
                return self._confirmed
            try:
                before = self._before
                after = model_device_footprint(self._model, self._placement, self._inputs)
                if before is None or after is None or before[0] is not after[0] or before[1:] != after[1:]:
                    return False
                import torch
                for kind, index in sorted(before[1], key=str):
                    if kind == "cuda":
                        torch.cuda.synchronize(index)
                final = model_device_footprint(self._model, self._placement, self._inputs)
                self._confirmed = final is not None and final[0] is before[0] and final[1:] == before[1:]
                return self._confirmed
            except Exception:
                return False
            finally:
                self._finished = True
                # A completion observer must not keep an ephemeral Context model
                # or input alive beyond normal application cleanup.
                self._before = self._model = None
                self._placement = self._inputs = ()
