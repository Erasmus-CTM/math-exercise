# Development notes

## Standalone Python worker

Mathematics checkers and custom checkers use the page's shared `CTMWorker`.
Logical operations are serialized with other Python consumers on that page;
the check's stop-after clock starts when it acquires the interpreter. Stop
cancels queued checks and interrupts active work, with a bounded worker restart
when isolation is unavailable or the interrupt is ignored. Cancelled work is
never replayed and does not overwrite a completed grade.
