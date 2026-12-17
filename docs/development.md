# Development notes

## Standalone Python worker

Ordinary math questions and drag-and-drop questions share one private page-local
`CTMWorker.start({publish: false, page: false, pagePackages: false})` session.
Neither the notebook globals nor the notebook restart event are consulted.
ctm-libs serializes checker calls on that interpreter. Custom checker calls,
including practice problem validation and variant fixtures, use a fresh private
worker and terminate it in a finally block. Its packages come from the named
exercise's build-time import group and explicit package list.

Stop terminates the relevant private worker without restarting notebook Python;
cancelled checks are never replayed. A failed worker is discarded and a later
explicit Check lazily starts a replacement. Package setup and the running check
have separate Stop timers.
